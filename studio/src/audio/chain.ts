import type { CleEvo } from '../lib/evolution.ts';
import { ECHO_MAX, FINITION, REVERB_MAX, type Finition, type Mastering, type VoicePreset } from '../lib/presets.ts';

// Chaîne d'effets construite à l'identique pour l'écoute (AudioContext) et
// l'export (OfflineAudioContext) : ce qu'on entend est ce qu'on exporte.

const ris = new WeakMap<BaseAudioContext, Map<number, AudioBuffer>>();
function impulsion(ctx: BaseAudioContext, duree: number): AudioBuffer {
  let m = ris.get(ctx);
  if (!m) ris.set(ctx, (m = new Map()));
  const deja = m.get(duree);
  if (deja) return deja;
  const n = Math.ceil(ctx.sampleRate * duree);
  const b = ctx.createBuffer(2, n, ctx.sampleRate);
  let g = 1234567;
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    let lp = 0;
    for (let i = 0; i < n; i++) {
      g = (Math.imul(g, 1103515245) + 12345) & 0x7fffffff;
      const t = i / n;
      const k = 0.75 - 0.6 * t; // l'aigu s'éteint avant le grave
      lp += k * ((g / 0x3fffffff - 1) - lp);
      d[i] = lp * (1 - t) ** 3.2;
    }
  }
  // Tourner la molette « Durée » ne doit pas remplir la mémoire.
  if (m.size > 5) m.delete(m.keys().next().value!);
  m.set(duree, b);
  return b;
}

function courbe(k: number, type = 0) {
  const c = new Float32Array(2048), drive = 1 + k * 8, pas = 2 ** (7 - 5.5 * k);
  for (let i = 0; i < c.length; i++) {
    const x = (i / (c.length - 1)) * 2 - 1;
    const sale = type === 1 ? Math.max(-0.8, Math.min(0.8, x * drive))
      : type === 2 ? Math.sign(x) * (1 - Math.exp(-Math.abs(x) * drive * (x > 0 ? 2 : 1.2))) * 0.8
      : type === 3 ? Math.round(x * pas) / pas
      : Math.tanh(drive * x) / Math.tanh(drive);
    c[i] = type === 3 ? sale : (1 - k) * x + k * sale;
  }
  return c;
}

/** Retard propre à chaque compresseur du navigateur (il anticipe les pointes). */
export const LATENCE = 0.006;
/** Retard d'une piste, puis du master : le même pour toutes, sinon la voix traîne. */
export const RETARD_PISTE = 2 * LATENCE, RETARD_MASTER = 2 * LATENCE;

const retarder = (ctx: BaseAudioContext, s: number) => {
  const d = ctx.createDelay(0.1);
  d.delayTime.value = s;
  return d;
};

function filtre(ctx: BaseAudioContext, type: BiquadFilterType, f: number, gain = 0, q = 0.707) {
  const n = ctx.createBiquadFilter();
  n.type = type;
  n.frequency.value = Math.min(f, ctx.sampleRate / 2 - 100);
  n.gain.value = gain;
  n.Q.value = q;
  return n;
}

/** Branche l'évolution d'un réglage sur un paramètre ; false s'il n'évolue pas. */
export type Evolue = (k: CleEvo, vers: AudioParam, conv?: (v: number) => number) => boolean;

/** `quand` et `de` calent les effets rythmés sur le morceau. `lfos` est à arrêter avec la lecture. */
export function chaineVoix(ctx: BaseAudioContext, p: VoicePreset, bpm: number, effets: number, quand = 0, de = 0, evolue?: Evolue) {
  const lfos: AudioScheduledSourceNode[] = [], m = p.plus;
  const lfo = (hz: number, prof: number, vers: AudioParam) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = hz;
    g.gain.value = prof;
    o.connect(g).connect(vers);
    o.start();
    lfos.push(o);
  };
  /** Une onde par `temps` noires, toujours au même endroit de la mesure. */
  const rythme = (temps: number, prof: number, vers: AudioParam) => {
    const periode = (temps * 60) / bpm, n = Math.round(periode * ctx.sampleRate), b = ctx.createBuffer(1, n, ctx.sampleRate), x = b.getChannelData(0);
    for (let i = 0; i < n; i++) x[i] = Math.cos((2 * Math.PI * i) / n);
    const s = ctx.createBufferSource(), g = ctx.createGain();
    s.buffer = b;
    s.loop = true;
    g.gain.value = prof;
    s.connect(g).connect(vers);
    s.start(quand, de % periode);
    lfos.push(s);
  };
  const entree = ctx.createGain();
  let bout: AudioNode = entree;
  const suite = <T extends AudioNode>(n: T): T => { bout.connect(n); bout = n; return n; };
  const limite = (v: number) => Math.min(v, ctx.sampleRate / 2 - 100);
  if (p.coupeBas > 20) evolue?.('coupeBas', suite(filtre(ctx, 'highpass', p.coupeBas)).frequency, limite);
  if (p.coupeHaut) evolue?.('coupeHaut', suite(filtre(ctx, 'lowpass', p.coupeHaut)).frequency, limite);
  for (const [f, g, q, k] of p.eq) { const n = suite(filtre(ctx, 'peaking', f, g, q)); if (k) evolue?.(k, n.gain); }
  if (p.neutre && p.comp.ratio <= 1) suite(retarder(ctx, RETARD_PISTE));
  else {
    const avant = bout;
    // Deux étages : le premier rattrape les pointes, le second tient la voix
    // devant l'instru. Un seul compresseur poussé fort s'entendrait pomper.
    const crete = ctx.createDynamicsCompressor();
    crete.threshold.value = Math.min(0, p.comp.seuil + 6);
    crete.ratio.value = p.comp.ratio < 2 ? p.comp.ratio : 4;
    crete.attack.value = 0.002;
    crete.release.value = 0.06;
    crete.knee.value = 6;
    suite(crete);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = p.comp.seuil;
    comp.ratio.value = p.comp.ratio;
    comp.attack.value = p.comp.attaque;
    comp.release.value = p.comp.relache;
    comp.knee.value = p.comp.genou ?? 8;
    suite(comp);
    if (m && m.melange < 1) {
      // Compression parallèle : le son d'origine, remis en phase, reste dessous.
      const som = ctx.createGain(), sec = ctx.createGain(), mouille = ctx.createGain();
      sec.gain.value = 1 - m.melange;
      mouille.gain.value = m.melange;
      avant.connect(retarder(ctx, RETARD_PISTE)).connect(sec).connect(som);
      bout.connect(mouille).connect(som);
      bout = som;
    }
  }
  // L'air vient après la compression, sinon elle le mange.
  const air = filtre(ctx, 'highshelf', p.airF ?? 9000, p.air);
  // `pourEvoluer` a mis +1 dB d'aigus : le reste vient du preset.
  if (evolue?.('aigu', air.gain, (v) => p.air - 1 + v) || p.air) suite(air);
  if (p.saturation) {
    const s = ctx.createWaveShaper(), avant = bout, mouille = ctx.createGain();
    const varie = evolue?.('satu', mouille.gain, (v) => v / p.saturation);
    s.curve = courbe(p.saturation, m?.distType);
    // Mélangée au son net, la version suréchantillonnée serait déphasée.
    s.oversample = varie || m?.distType === 3 ? 'none' : '2x';
    suite(s);
    if (m && m.distTon < 20000) suite(filtre(ctx, 'lowpass', m.distTon));
    if (varie) {
      const som = ctx.createGain(), net = ctx.createGain();
      evolue!('satu', net.gain, (v) => 1 - v / p.saturation);
      avant.connect(net).connect(som);
      bout.connect(mouille).connect(som);
      bout = som;
    }
  }
  if (m?.phaser) {
    const som = ctx.createGain(), g = ctx.createGain(), avant = bout;
    som.gain.value = 1 / (1 + m.phaser * 0.6);
    g.gain.value = m.phaser;
    for (const f of [350, 800, 1600, 3200]) {
      const ap = filtre(ctx, 'allpass', f, 0, 0.6);
      lfo(m.phaserVitesse, f * 0.6, ap.frequency);
      suite(ap);
    }
    bout.connect(g).connect(som);
    avant.connect(som);
    bout = som;
  }
  const sec = bout;
  const sortie = ctx.createGain();
  sortie.gain.value = p.gain;
  sec.connect(sortie);

  const envoi = (niveau: number, k: CleEvo, plein: number) => {
    const g = ctx.createGain();
    if (!evolue?.(k, g.gain, (v) => v * plein * effets)) g.gain.value = niveau * effets;
    return g;
  };
  if (p.largeur) {
    for (const [pan, ms, hz] of [[-1, 13, 0.31], [1, 21, 0.23]]) {
      const d = ctx.createDelay(0.1);
      d.delayTime.value = ms / 1000;
      lfo(hz, 0.0015, d.delayTime);
      const st = ctx.createStereoPanner();
      st.pan.value = pan;
      sec.connect(d).connect(envoi(p.largeur * 0.7, 'largeur', 0.7)).connect(st).connect(sortie);
    }
  }
  if (p.delay) {
    const d = ctx.createDelay(4);
    d.delayTime.value = Math.min(3.9, (60 / bpm) * p.delay.temps);
    const r = ctx.createGain();
    r.gain.value = p.delay.retour;
    const lp = filtre(ctx, 'lowpass', p.delay.haut ?? 3500);
    const hp = filtre(ctx, 'highpass', p.delay.bas ?? 350);
    sec.connect(d);
    d.connect(hp).connect(lp);
    if (p.delay.pingpong) {
      // Une répétition à gauche, la suivante à droite.
      const d2 = ctx.createDelay(4), g = ctx.createStereoPanner(), dr = ctx.createStereoPanner(), g2 = ctx.createGain();
      d2.delayTime.value = d.delayTime.value;
      g.pan.value = -0.85;
      dr.pan.value = 0.85;
      g2.gain.value = p.delay.retour;
      lp.connect(envoi(p.delay.niveau, 'echo', ECHO_MAX)).connect(g).connect(sortie);
      lp.connect(r).connect(d2);
      d2.connect(envoi(p.delay.niveau, 'echo', ECHO_MAX)).connect(dr).connect(sortie);
      d2.connect(g2).connect(d);
    } else {
      lp.connect(r).connect(d);
      lp.connect(envoi(p.delay.niveau, 'echo', ECHO_MAX)).connect(sortie);
    }
  }
  if (p.reverb) {
    const c = ctx.createConvolver();
    c.buffer = impulsion(ctx, p.reverb.duree);
    const hp = filtre(ctx, 'highpass', p.reverb.bas ?? 300);
    let bout: AudioNode = hp;
    if (p.reverb.haut) bout = bout.connect(filtre(ctx, 'lowpass', p.reverb.haut));
    if (p.reverb.pre) {
      const pre = ctx.createDelay(0.5);
      pre.delayTime.value = p.reverb.pre;
      bout = bout.connect(pre);
    }
    sec.connect(hp);
    bout.connect(c).connect(envoi(p.reverb.niveau * 2, 'reverb', REVERB_MAX * 2)).connect(sortie);
  }
  if (m?.chorus) {
    for (const [pan, sens] of [[-0.8, 1], [0.8, -1]]) {
      const d = retarder(ctx, m.chorusDelai / 1000), st = ctx.createStereoPanner(), r = ctx.createGain();
      lfo(m.chorusVitesse, (sens * m.chorusProf * Math.min(6, m.chorusDelai * 0.7)) / 1000, d.delayTime);
      st.pan.value = pan;
      r.gain.value = m.chorusRetour;
      sec.connect(d);
      if (m.chorusRetour) d.connect(r).connect(d);
      d.connect(envoi(m.chorus * 0.8, 'chorus', 0.8)).connect(st).connect(sortie);
    }
  }
  let fin: AudioNode = sortie;
  if (m?.trem) {
    const g = ctx.createGain();
    g.gain.value = 1 - m.trem / 2;
    rythme(m.tremTemps, m.trem / 2, g.gain);
    fin = fin.connect(g);
  }
  if (m?.pano) {
    const st = ctx.createStereoPanner();
    rythme(m.panoTemps, m.pano, st.pan);
    fin = fin.connect(st);
  }
  return { entree: entree as AudioNode, sortie: fin, lfos };
}

/** Instru : creux là où se comprennent les mots. */
export const creux = (ctx: BaseAudioContext, db: number) => filtre(ctx, 'peaking', 2800, -db, 0.7);

export function chaineMaster(ctx: BaseAudioContext, m: Mastering, f: Finition = FINITION) {
  const grave = filtre(ctx, 'lowshelf', 110, m.grave + f.grave);
  const aigu = filtre(ctx, 'highshelf', 8000, m.aigu + f.aigu);
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = m.seuil;
  comp.ratio.value = 1 + (m.ratio - 1) * 2 * f.comp;
  comp.attack.value = 0.02;
  comp.release.value = 0.2;
  const pousse = ctx.createGain();
  pousse.gain.value = m.pousse;
  const lim = ctx.createDynamicsCompressor();
  lim.threshold.value = -3;
  lim.ratio.value = 20;
  lim.attack.value = 0.001;
  lim.release.value = 0.08;
  lim.knee.value = 0;
  const volume = ctx.createGain();
  // Le compresseur Web Audio remonte tout seul le niveau : on redescend un peu.
  volume.gain.value = 0.8;
  let eq: AudioNode = grave.connect(aigu);
  if (f.medium) eq = eq.connect(filtre(ctx, 'peaking', 1200, f.medium, 0.7));
  if (f.largeur !== 1) {
    // Gauche = milieu + côté × largeur, et l'inverse à droite.
    const sep = ctx.createChannelSplitter(2), join = ctx.createChannelMerger(2), a = (1 + f.largeur) / 2, b = (1 - f.largeur) / 2;
    const stereo = ctx.createGain();
    stereo.channelCount = 2;
    stereo.channelCountMode = 'explicit';
    eq.connect(stereo).connect(sep);
    for (const de of [0, 1]) for (const vers of [0, 1]) { const g = ctx.createGain(); g.gain.value = de === vers ? a : b; sep.connect(g, de); g.connect(join, 0, vers); }
    eq = join;
  }
  eq.connect(comp).connect(pousse).connect(lim).connect(volume);
  return { entree: grave as AudioNode, sortie: volume as AudioNode };
}
