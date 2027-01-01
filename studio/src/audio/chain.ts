import type { Mastering, Reglages, VoicePreset } from '../lib/presets.ts';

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

function courbe(k: number) {
  const c = new Float32Array(2048);
  const drive = 1 + k * 8;
  for (let i = 0; i < c.length; i++) {
    const x = (i / (c.length - 1)) * 2 - 1;
    c[i] = (1 - k) * x + (k * Math.tanh(drive * x)) / Math.tanh(drive);
  }
  return c;
}

function filtre(ctx: BaseAudioContext, type: BiquadFilterType, f: number, gain = 0, q = 0.707) {
  const n = ctx.createBiquadFilter();
  n.type = type;
  n.frequency.value = Math.min(f, ctx.sampleRate / 2 - 100);
  n.gain.value = gain;
  n.Q.value = q;
  return n;
}

export function chaineVoix(ctx: BaseAudioContext, p: VoicePreset, bpm: number, effets: number) {
  const nodes: AudioNode[] = [filtre(ctx, 'highpass', p.coupeBas)];
  if (p.coupeHaut) nodes.push(filtre(ctx, 'lowpass', p.coupeHaut));
  for (const [f, g, q] of p.eq) nodes.push(filtre(ctx, 'peaking', f, g, q));
  // Deux étages : le premier rattrape les pointes, le second tient la voix
  // devant l'instru. Un seul compresseur poussé fort s'entendrait pomper.
  const crete = ctx.createDynamicsCompressor();
  crete.threshold.value = Math.min(0, p.comp.seuil + 6);
  crete.ratio.value = p.comp.ratio < 2 ? p.comp.ratio : 4;
  crete.attack.value = 0.002;
  crete.release.value = 0.06;
  crete.knee.value = 6;
  nodes.push(crete);
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = p.comp.seuil;
  comp.ratio.value = p.comp.ratio;
  comp.attack.value = p.comp.attaque;
  comp.release.value = p.comp.relache;
  comp.knee.value = p.comp.genou ?? 8;
  nodes.push(comp);
  // L'air vient après la compression, sinon elle le mange.
  if (p.air) nodes.push(filtre(ctx, 'highshelf', p.airF ?? 9000, p.air));
  if (p.saturation) {
    const s = ctx.createWaveShaper();
    s.curve = courbe(p.saturation);
    s.oversample = '2x';
    nodes.push(s);
  }
  nodes.reduce((a, b) => (a.connect(b), b));
  const sec = nodes[nodes.length - 1];
  const sortie = ctx.createGain();
  sortie.gain.value = p.gain;
  sec.connect(sortie);

  const envoi = (niveau: number) => {
    const g = ctx.createGain();
    g.gain.value = niveau * effets;
    return g;
  };
  if (p.largeur) {
    for (const [pan, ms, hz] of [[-1, 13, 0.31], [1, 21, 0.23]]) {
      const d = ctx.createDelay(0.1);
      d.delayTime.value = ms / 1000;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = hz;
      const prof = ctx.createGain();
      prof.gain.value = 0.0015;
      lfo.connect(prof).connect(d.delayTime);
      lfo.start();
      const st = ctx.createStereoPanner();
      st.pan.value = pan;
      sec.connect(d).connect(envoi(p.largeur * 0.7)).connect(st).connect(sortie);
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
      lp.connect(envoi(p.delay.niveau)).connect(g).connect(sortie);
      lp.connect(r).connect(d2);
      d2.connect(envoi(p.delay.niveau)).connect(dr).connect(sortie);
      d2.connect(g2).connect(d);
    } else {
      lp.connect(r).connect(d);
      lp.connect(envoi(p.delay.niveau)).connect(sortie);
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
    bout.connect(c).connect(envoi(p.reverb.niveau * 2)).connect(sortie);
  }
  return { entree: nodes[0], sortie };
}

/** Instru : tonalité, et creux là où se comprennent les mots. */
export function chaineInstru(ctx: BaseAudioContext, place = 0, r: Reglages = {}) {
  const l: AudioNode[] = [];
  if (r.grave) l.push(filtre(ctx, 'lowshelf', 160, r.grave));
  if (r.medium) l.push(filtre(ctx, 'peaking', 1200, r.medium, 0.7));
  if (r.aigu) l.push(filtre(ctx, 'highshelf', 7000, r.aigu));
  if (place) l.push(filtre(ctx, 'peaking', 2800, -place, 0.7));
  for (let i = 1; i < l.length; i++) l[i - 1].connect(l[i]);
  return l.length ? { entree: l[0], sortie: l[l.length - 1] } : null;
}

export function chaineMaster(ctx: BaseAudioContext, m: Mastering) {
  const grave = filtre(ctx, 'lowshelf', 110, m.grave);
  const aigu = filtre(ctx, 'highshelf', 8000, m.aigu);
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = m.seuil;
  comp.ratio.value = m.ratio;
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
  grave.connect(aigu).connect(comp).connect(pousse).connect(lim).connect(volume);
  return { entree: grave as AudioNode, sortie: volume as AudioNode };
}
