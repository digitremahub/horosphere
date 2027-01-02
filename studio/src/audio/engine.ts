import { NEUTRE, getMastering, getPreset, regler } from '../lib/presets.ts';
import { PAS_EVO, pourEvoluer, suivre } from '../lib/evolution.ts';
import { finProjet, niveauClip, replier } from '../lib/edition.ts';
import type { Clip, Project, Track } from '../lib/project.ts';
import { garderVoix, lireVoix } from './cache.ts';
import { doser, presence, type Balance } from './balance.ts';
import { RETARD_MASTER, RETARD_PISTE, chaineMaster, chaineVoix, creux, type Evolue } from './chain.ts';
import { FORCES, lufs, type Bilan } from './mastering.ts';
import { PROPRE } from './nettoyage.ts';
import { bip, decrire, mesurerRetard, remplacant, type Casque, type Micro } from './micro.ts';
import { bandeEtroite, meilleurCanal } from './prise.ts';
import { noterSecours, muets, verrouiller, viderSecours, type Entete, type Morceau } from './secours.ts';
import { lireAudio, type AudioData } from './store.ts';

const toBuffer = (a: AudioData, canaux = a.canaux) => {
  const b = new AudioBuffer({ length: Math.max(1, canaux[0].length), numberOfChannels: canaux.length, sampleRate: a.sampleRate });
  canaux.forEach((c, i) => b.copyToChannel(c as Float32Array<ArrayBuffer>, i));
  return b;
};

function assembler(morceaux: Morceau[]) {
  const zero = morceaux[0].start, d = morceaux[morceaux.length - 1], canal = meilleurCanal(morceaux);
  const x = new Float32Array(d.start + d.data[0].length - zero);
  for (const m of morceaux) x.set(m.data[canal] ?? m.data[0], m.start - zero);
  return { x, zero };
}

/** Rend tout de suite la mémoire d'un son qui ne servira plus : sans ça, le
 *  navigateur attend, les sons s'empilent et le téléphone ferme la page. */
function liberer(...sons: (Float32Array | AudioBuffer | null | undefined)[]) {
  for (const s of sons) {
    const l = s instanceof Float32Array ? [s] : s ? Array.from({ length: s.numberOfChannels }, (_, i) => s.getChannelData(i)) : [];
    for (const x of l) { try { (x.buffer as ArrayBuffer & { transfer?: (n: number) => ArrayBuffer }).transfer?.(0); } catch { /* vieux navigateur : il la reprendra seul */ } }
  }
}

/** Morceaux captés → voix calée sur la tête de lecture. */
function prendre(morceaux: Morceau[], e: Entete): AudioData['canaux'] | null {
  if (!morceaux.length) return null;
  const { x, zero } = assembler(morceaux);
  const voix = x.slice(Math.max(0, Math.round((e.depart + e.retard + e.decalage / 1000) * e.sampleRate) - zero));
  return voix.length < e.sampleRate * 0.3 ? null : [voix];
}
export const reconstruire = prendre;

/** Le détecteur de voix n'accepte que du 48 kHz. */
async function en48k(b: AudioBuffer): Promise<Float32Array> {
  if (b.sampleRate === 48000) return b.getChannelData(0);
  const ctx = new OfflineAudioContext(1, Math.ceil(b.duration * 48000), 48000);
  const s = ctx.createBufferSource();
  s.buffer = b;
  s.connect(ctx.destination);
  s.start();
  return (await ctx.startRendering()).getChannelData(0);
}

/** Nombre de pistes jouées en direct pendant une prise. */
const DIRECT_MAX = 4;
const PAS_ESQUIVE = 0.02;
/** Courbe de volume de l'instru, de `de` à la fin : elle s'efface quand une voix parle. */
function esquive(p: Project, bufs: Map<string, AudioBuffer>[], db: number, de: number, niveau: (t: Track) => number): Float32Array | null {
  const n = Math.ceil((finProjet(p) - de) / PAS_ESQUIVE) + 1, e = new Float32Array(Math.max(2, n));
  let fort = 0;
  p.pistes.forEach((t, i) => {
    if (t.type !== 'voix' || !niveau(t)) return;
    for (const c of t.clips) {
      const b = bufs[i].get(c.audioId)!, x = b.getChannelData(0), l = Math.round(PAS_ESQUIVE * b.sampleRate);
      for (let k = Math.max(0, Math.ceil((c.debut - de) / PAS_ESQUIVE)); k < n && de + k * PAS_ESQUIVE < c.debut + c.duree; k++) {
        const a = Math.round((de + k * PAS_ESQUIVE - c.debut + c.de) * b.sampleRate);
        let s = 0;
        for (let j = a; j < a + l && j < x.length; j += 4) s += x[j] * x[j];
        e[k] = Math.max(e[k], Math.sqrt((4 * s) / l));
        fort = Math.max(fort, e[k]);
      }
    }
  });
  if (!fort) return null;
  const bas = 10 ** (-db / 20);
  let g = 1;
  // Parcours à rebours puis en avant : l'instru descend juste avant le mot, et remonte en douceur.
  for (let k = e.length - 2; k >= 0; k--) e[k] = Math.max(e[k], e[k + 1] * 0.3);
  for (let k = 0; k < e.length; k++) {
    const voulu = e[k] > fort * 0.08 ? bas : 1;
    g += (voulu - g) * (voulu < g ? 0.5 : 0.07);
    e[k] = g;
  }
  return e;
}

/** `etroit` : le micro n'a rien capté dans les aigus (Bluetooth, mode appel). */
export type Prise = { canaux: Float32Array[]; sampleRate: number; etroit: boolean; micro: Micro };

type Tour = { clic: GainNode; sources: AudioScheduledSourceNode[]; gains: Map<string, { gain: GainNode; pan: StereoPannerNode }>; master?: AudioNode; fin?: number };
const eteindre = (t: Tour) => {
  for (const s of t.sources) { try { s.stop(); } catch { /* jamais démarrée */ } }
  t.clic.disconnect();
  t.master?.disconnect();
};

export class Engine {
  private ctx?: AudioContext;
  private tours: Tour[] = [];
  private suite?: ReturnType<typeof setTimeout>;
  private tour: { de: number; a: number } | null = null;
  private niveaux?: Project;
  private metro = false;
  /** Passage à répéter, pris en compte au prochain départ. */
  boucle: { de: number; a: number } | null = null;
  private bruts = new Map<string, AudioBuffer>();
  private lectures = new Map<string, Promise<AudioBuffer>>();
  private corriges = new Map<string, Promise<AudioBuffer>>();
  private worker?: Worker;
  private repos?: ReturnType<typeof setTimeout>;
  private attente = new Map<number, { res: (r: { y: Float32Array; provisoire: boolean }) => void; rej: (e: Error) => void }>();
  private seq = 0;
  private lecture = 0;
  analyser?: AnalyserNode;
  entree?: AnalyserNode;
  /** Un casque Bluetooth était branché à la dernière ouverture du micro. */
  casqueSansFil = false;
  private prefere?: string;
  private mesure?: { cle: string; m: { lufs: number; presence: number } };
  private t0 = 0;
  private p0 = 0;
  joue = false;
  private rec?: { stream: MediaStream; node: AudioWorkletNode; src: MediaStreamAudioSourceNode; morceaux: Morceau[]; fin: Promise<void>; depart: number; retard: number; micro: Micro; casque: Casque; fond: AudioBuffer | null; fermer: () => Promise<unknown> };
  /** Une prise se prépare ou tourne : rien ne doit l'arrêter à part le bouton rouge. */
  enPrise = false;
  /** Ce qui a coupé le son pendant la dernière prise, pour l'expliquer. */
  incidents: string[] = [];
  /** Micro perdu pour de bon : l'écran doit terminer et garder la prise. */
  surPerte?: () => void;

  /** À appeler depuis un geste utilisateur (exigence iOS). */
  async contexte(): Promise<AudioContext> {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.analyser.connect(this.ctx.destination);
    }
    if (this.ctx.state !== 'running') await this.ctx.resume();
    return this.ctx;
  }

  /** Le moteur tourne à la fréquence du micro : sinon iOS convertit à la volée,
   *  avec des craquements. */
  private async accorder(sr?: number) {
    const vieux = this.ctx;
    if (!vieux || !sr || sr < 44100 || sr === vieux.sampleRate) return;
    const neuf = new AudioContext({ latencyHint: 'interactive', sampleRate: sr });
    await Promise.race([neuf.resume(), new Promise((res) => setTimeout(res, 800))]);
    if (neuf.state !== 'running') return void neuf.close();
    this.couper();
    this.ctx = neuf;
    this.analyser = neuf.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.connect(neuf.destination);
    vieux.close().catch(() => {});
  }

  /** `garder` : seulement ce qui se rejoue tel quel. Un téléphone ferme la page quand la mémoire déborde. */
  async brut(audioId: string, garder = false): Promise<AudioBuffer> {
    const deja = this.bruts.get(audioId) ?? this.lectures.get(audioId);
    const lu = deja ?? lireAudio(audioId).then((a) => {
      if (!a) throw new Error('Cette prise est introuvable sur le téléphone.');
      const b = toBuffer(a);
      liberer(...a.canaux);
      return b;
    }).finally(() => this.lectures.delete(audioId));
    if (!deja) this.lectures.set(audioId, lu as Promise<AudioBuffer>);
    const b = await lu;
    if (garder) this.bruts.set(audioId, b);
    return b;
  }

  /** Oublie les sons que le projet n'utilise plus (prises annulées, autre projet). */
  private menage(p: Project) {
    const utiles = new Set(p.pistes.flatMap((t) => t.clips.map((c) => c.audioId)));
    for (const k of this.bruts.keys()) if (!utiles.has(k)) this.bruts.delete(k);
    for (const k of this.corriges.keys()) if (!utiles.has(k.slice(0, k.indexOf('{')))) this.corriges.delete(k);
  }

  /** Allège la mémoire pendant la prise. L'instru reste : la relire ferait un pic bien plus haut. */
  private async vider(voix: boolean) {
    // Déjà dans le fond mixé : on ne garde que 60 Mo de voix nettoyées.
    let place = 15e6;
    if (voix) for (const [k, b] of this.corriges) if ((place -= (await b.catch(() => null))?.length ?? 0) < 0) this.corriges.delete(k);
    this.dernier = undefined;
    if (!this.attente.size) { this.worker?.terminate(); this.worker = undefined; }
  }

  private file: Promise<unknown> = Promise.resolve();
  private traiter(audioId: string, x: Float32Array, sr: number, o: object): Promise<{ y: Float32Array; provisoire: boolean }> {
    if (!this.worker) {
      this.worker = new Worker(new URL('./voix.worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e) => {
        const a = this.attente.get(e.data.id);
        if (e.data.erreur) a?.rej(new Error('Le traitement de la voix a échoué.'));
        else a?.res(e.data);
        this.attente.delete(e.data.id);
        // Au repos, le nettoyeur garde une grosse réserve de mémoire : on la rend.
        clearTimeout(this.repos);
        this.repos = setTimeout(() => { if (!this.attente.size) { this.worker?.terminate(); this.worker = undefined; } }, 4000);
      };
      this.worker.onerror = () => {
        for (const a of this.attente.values()) a.rej(new Error("Le traitement de la voix a échoué."));
        this.attente.clear();
        this.worker = undefined;
      };
    }
    const id = ++this.seq;
    return new Promise((res, rej) => {
      this.attente.set(id, { res, rej });
      const copie = x.slice();
      this.worker!.postMessage({ id, audioId, x: copie, sr, ...o }, [copie.buffer]);
    });
  }

  /** Les sons d'une piste, prêts à jouer, rangés par prise. */
  async buffers(t: Track, p: Project): Promise<Map<string, AudioBuffer>> {
    const ids = [...new Set(t.clips.map((c) => c.audioId))];
    return new Map(await Promise.all(ids.map(async (id) => [id, await this.buffer(id, t, p)] as const)));
  }

  /** Nettoyage et AutoPitch compris. Résultat gardé en cache. */
  private async buffer(audioId: string, t: Track, p: Project): Promise<AudioBuffer> {
    const propre = { ...PROPRE, ...t.propre };
    const transpose = t.reglages?.transpose ?? 0, formant = t.reglages?.formant ?? 0, hauteur = t.autopitch.actif || transpose !== 0 || formant !== 0;
    if (t.type === 'instru' || (!hauteur && !propre.actif)) return this.brut(audioId, true);
    const o = {
      propre: propre.actif ? propre : null,
      pitch: hauteur ? { tonique: p.tonique, gamme: p.gamme, force: t.autopitch.actif ? t.autopitch.force : 0, vitesse: t.autopitch.vitesse, transpose, formant } : null,
    };
    const cle = audioId + JSON.stringify(o);
    let r = this.corriges.get(cle);
    if (!r) {
      for (const k of this.corriges.keys()) if (k.startsWith(audioId)) this.corriges.delete(k);
      // Une prise à la fois : plusieurs copies en même temps font déborder la mémoire.
      r = (this.file = this.file.catch(() => {}).then(async () => {
        const pret = await lireVoix(audioId, cle);
        if (pret) return pret;
        const { y, provisoire } = await this.traiter(audioId, await en48k(await this.brut(audioId)), 48000, o);
        // Modèle pas encore téléchargé : on refera mieux à la prochaine ouverture.
        if (!provisoire) await garderVoix(audioId, cle, y);
        return y;
      }).then((y) => {
        const b = new AudioBuffer({ length: y.length, numberOfChannels: 1, sampleRate: 48000 });
        b.copyToChannel(y as Float32Array<ArrayBuffer>, 0);
        liberer(y);
        return b;
      })) as Promise<AudioBuffer>;
      this.corriges.set(cle, r);
      r.catch(() => this.corriges.delete(cle));
    }
    return r;
  }

  /** Charge et nettoie tout d'avance, pour que lecture et prise partent à l'appui. */
  async prechauffer(p: Project, encore: () => boolean) {
    for (const t of p.pistes) {
      if (this.enPrise || !encore()) return;
      await this.buffers(t, p);
    }
  }

  private niveau(t: Track, p: Project) {
    const solo = p.pistes.some((x) => x.solo);
    return t.muet || (solo && !t.solo) ? 0 : t.evolutions?.volume?.length ? 1 : t.volume;
  }

  /** 0 quand la balance évolue : un second réglage s'en charge. */
  private balance(t: Track) { return t.evolutions?.pan?.length ? 0 : t.pan; }

  private monter(ctx: BaseAudioContext, p: Project, bufs: Map<string, AudioBuffer>[], quand: number, de: number, nu = false, fin = Infinity) {
    const plat = nu ? ctx.createGain() : null;
    const master = plat ? { entree: plat as AudioNode, sortie: plat as AudioNode } : chaineMaster(ctx, getMastering(p.mastering), p.finition);
    const sources: AudioScheduledSourceNode[] = [];
    const gains = new Map<string, { gain: GainNode; pan: StereoPannerNode }>();
    p.pistes.forEach((t, i) => {
      const gain = ctx.createGain();
      gain.gain.value = this.niveau(t, p);
      const pan = ctx.createStereoPanner();
      pan.pan.value = this.balance(t);
      const instru = t.type === 'instru';
      const evolue: Evolue = (k, vers, conv) => {
        const pts = t.evolutions?.[k];
        if (!pts?.length) return false;
        const x = suivre(pts, k, de, finProjet(p), conv);
        vers.value = x[0];
        vers.setValueAtTime(x[0], 0);
        vers.setValueCurveAtTime(x, quand, (x.length - 1) * PAS_EVO);
        return true;
      };
      const { entree, sortie, lfos } = chaineVoix(ctx, regler(instru ? NEUTRE : getPreset(t.preset), pourEvoluer(t.reglages, t.evolutions)), p.bpm, t.effets, quand, de, evolue);
      sources.push(...lfos);
      let bout = sortie;
      if (instru && t.place) bout = bout.connect(creux(ctx, t.place));
      const suivi = instru && t.esquive ? esquive(p, bufs, t.esquive, de, (x) => this.niveau(x, p)) : null;
      if (suivi) {
        const g = ctx.createGain();
        g.gain.setValueAtTime(suivi[0], 0);
        g.gain.setValueCurveAtTime(suivi, quand + RETARD_PISTE, suivi.length * PAS_ESQUIVE);
        bout = bout.connect(g);
      }
      if (t.evolutions?.volume?.length) { const g = ctx.createGain(); evolue('volume', g.gain); bout = bout.connect(g); }
      if (t.evolutions?.pan?.length) { const s = ctx.createStereoPanner(); evolue('pan', s.pan); bout = bout.connect(s); }
      bout.connect(gain);
      gain.connect(pan).connect(master.entree);
      gains.set(t.id, { gain, pan });
      for (const c of t.clips) {
        const passe = Math.max(0, de - c.debut);
        const reste = Math.min(c.duree - passe, fin - Math.max(de, c.debut));
        if (reste <= 0.005) continue;
        const t0 = quand + Math.max(0, c.debut - de);
        const src = ctx.createBufferSource();
        src.buffer = bufs[i].get(c.audioId)!;
        // Fondu de 4 ms à chaque bord : une coupe franche ferait un clic.
        const bord = ctx.createGain();
        const f = Math.min(0.004, reste / 2), reduit = Math.min(1, c.duree / ((c.fi ?? 0) + (c.fo ?? 0) || 1));
        bord.gain.setValueAtTime(0, t0);
        for (const x of [passe + f, (c.fi ?? 0) * reduit, c.duree - (c.fo ?? 0) * reduit, passe + reste - f].filter((x) => x >= passe + f && x <= passe + reste - f).sort((a, b) => a - b))
          bord.gain.linearRampToValueAtTime(niveauClip(c, x), t0 + x - passe);
        bord.gain.linearRampToValueAtTime(0, t0 + reste);
        src.connect(bord).connect(entree);
        src.start(t0, c.de + passe, reste);
        sources.push(src);
      }
    });
    return { master, sources, gains };
  }

  get enBoucle() { return this.joue && !!this.tour; }
  get position() {
    if (!this.joue || !this.ctx) return this.p0;
    return replier(this.p0, Math.max(0, this.ctx.currentTime - this.t0), this.tour);
  }

  /** Clic à chaque temps, plus aigu sur le premier de la mesure. Jamais dans l'export. */
  private tic(ctx: AudioContext, bpm: number, quand: number, de: number, duree: number) {
    const mesure = 240 / bpm, sr = ctx.sampleRate, b = ctx.createBuffer(1, Math.round(mesure * sr), sr), x = b.getChannelData(0);
    for (let k = 0; k < 4; k++) {
      const a = Math.round((k * mesure * sr) / 4), n = Math.min(Math.round(0.06 * sr), x.length - a);
      for (let i = 0; i < n; i++) x[a + i] = 0.5 * Math.sin((2 * Math.PI * (k ? 1000 : 1500) * i) / sr) * Math.exp(-i / (0.011 * sr));
    }
    const s = ctx.createBufferSource(), clic = ctx.createGain();
    s.buffer = b;
    s.loop = true;
    clic.gain.value = this.metro ? 1 : 0;
    s.connect(clic).connect(ctx.destination);
    s.start(quand, de % mesure);
    if (duree < Infinity) s.stop(quand + duree);
    return { s, clic };
  }
  get metronome() { return this.metro; }
  set metronome(v: boolean) {
    this.metro = v;
    for (const t of this.tours) t.clic.gain.value = v ? 1 : 0;
  }

  async jouer(p: Project, de: number, decompte = 0, fond?: AudioBuffer | null, dansFond = 0): Promise<boolean> {
    const moi = ++this.lecture;
    this.menage(p);
    const ctx = await this.contexte();
    const bufs = fond === undefined ? await Promise.all(p.pistes.map((t) => this.buffers(t, p))) : [];
    if (moi !== this.lecture) return false; // arrêté ou relancé entre-temps
    this.couper();
    const noire = 60 / p.bpm;
    const debut = ctx.currentTime + 0.12;
    this.t0 = debut + decompte * noire;
    this.p0 = de;
    // Une prise n'est jamais en boucle : elle écraserait ce qu'on vient de chanter.
    const tour = (this.tour = this.boucle && !this.enPrise && de < this.boucle.a - 0.02 ? { ...this.boucle } : null);
    const retard = fond === undefined ? RETARD_PISTE + RETARD_MASTER : 0;
    this.niveaux = p;
    /** Un passage complet, qui commence à l'instant `quand`. */
    const passer = (quand: number, d: number) => {
      const { s, clic } = this.tic(ctx, p.bpm, quand + retard, d, tour ? tour.a - d : Infinity);
      const t: Tour = { clic, sources: [s], gains: new Map() };
      if (fond === undefined) {
        const m = this.monter(ctx, p, bufs, quand, d, false, tour?.a);
        m.master.sortie.connect(this.analyser!);
        t.master = m.master.sortie;
        t.gains = m.gains;
        t.sources.push(...m.sources);
        // Volumes touchés depuis le départ de la boucle.
        for (const x of this.niveaux!.pistes) { const n = t.gains.get(x.id); if (n) { n.gain.gain.value = this.niveau(x, this.niveaux!); n.pan.pan.value = this.balance(x); } }
      } else if (fond && !this.tours.length) {
        const f = ctx.createBufferSource();
        f.buffer = fond;
        if (tour) { f.loop = true; f.loopStart = dansFond - de + tour.de; f.loopEnd = dansFond - de + tour.a; }
        f.connect(this.analyser!);
        f.start(quand, dansFond);
        t.master = f;
        t.sources.push(f);
      }
      this.tours.push(t);
      if (!tour) return;
      // Le passage suivant est prêt un peu avant la fin de celui-ci : aucun trou, et les échos se finissent.
      const apres = quand + tour.a - d;
      this.suite = setTimeout(() => {
        if (moi !== this.lecture) return;
        passer(apres, tour.de);
        // Le fond mixé tourne tout seul : seul le premier passage le porte.
        const vieux = this.tours.filter((x) => x.fin !== undefined && x.fin < ctx.currentTime);
        vieux.forEach(eteindre);
        this.tours = this.tours.filter((x) => !vieux.includes(x));
      }, Math.max(0, (apres - ctx.currentTime - 1.2) * 1000));
      if (fond === undefined) t.fin = apres + 3;
    };
    passer(this.t0, de);
    for (let i = 0; i < decompte; i++) {
      const o = ctx.createOscillator(), g = ctx.createGain(), t = debut + i * noire + retard;
      o.frequency.value = i === 0 ? 1500 : 1000;
      g.gain.setValueAtTime(0.35, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(t + 0.07);
    }
    this.joue = true;
    return true;
  }

  private couper() {
    clearTimeout(this.suite);
    this.tours.forEach(eteindre);
    this.tours = [];
  }

  arreter() {
    this.lecture++;
    const pos = this.position;
    this.couper();
    this.joue = false;
    this.p0 = pos;
  }
  placer(pos: number) { this.p0 = pos; }

  /** Volume, pan, muet et solo s'appliquent sans relancer la lecture. */
  reglerNiveaux(p: Project) {
    if (!this.ctx) return;
    this.niveaux = p;
    for (const { gains } of this.tours) for (const t of p.pistes) {
      const n = gains.get(t.id);
      n?.gain.gain.setTargetAtTime(this.niveau(t, p), this.ctx.currentTime, 0.015);
      n?.pan.pan.setTargetAtTime(this.balance(t), this.ctx.currentTime, 0.015);
    }
  }

  private async ouvrirMicro(casque: Casque): Promise<{ stream: MediaStream; micro: Micro }> {
    if (!navigator.mediaDevices) throw new Error('Le micro demande une connexion sécurisée (https).');
    // iOS : sans ça, le micro peut rester en qualité dictée.
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session) session.type = 'play-and-record';
    // Les traitements « appel téléphonique » écrasent la voix : on les coupe,
    // sauf sans casque, où seul l'anti-écho retire l'instru du haut-parleur.
    const appel = casque === 'aucun';
    const ouvrir = (deviceId?: string) => navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: appel, noiseSuppression: appel, autoGainControl: false, sampleRate: 48000, ...{ voiceIsolation: appel }, ...(deviceId ? { deviceId: { exact: deviceId } } : {}) },
    });
    // Le bon micro trouvé la dernière fois s'ouvre directement, sans détour par celui du casque.
    let stream = casque === 'bluetooth' && this.prefere ? await ouvrir(this.prefere).catch(() => ouvrir()) : await ouvrir();
    const piste = () => stream.getAudioTracks()[0];
    const lire = () => decrire({ deviceId: piste().getSettings().deviceId ?? '', label: piste().label });
    let micro = lire();
    try {
      // Les noms des micros ne sont lisibles qu'une fois l'accès accordé.
      const tous = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput').map(decrire);
      const autre = remplacant(micro, tous);
      this.casqueSansFil = tous.some((m) => m.sansFil) || (autre !== null && !micro.telephone);
      if (autre && autre.id !== micro.id) {
        // Fermer d'abord : tant que le micro du casque est ouvert, tout reste en qualité appel.
        stream.getTracks().forEach((t) => t.stop());
        try { stream = await ouvrir(autre.id); } catch { stream = await ouvrir(); }
        micro = lire();
        if (micro.id === autre.id) this.prefere = autre.id;
        await new Promise((res) => setTimeout(res, 400)); // le casque repasse en qualité musique
      }
    } catch (e) { stream.getTracks().forEach((t) => t.stop()); throw e; }
    return { stream, micro };
  }

  private async capter(stream: MediaStream) {
    await this.accorder(stream.getAudioTracks()[0].getSettings().sampleRate);
    const ctx = await this.contexte();
    await ctx.audioWorklet.addModule('/recorder-worklet.js');
    const src = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, 'recorder', { numberOfOutputs: 0 });
    const morceaux: Morceau[] = [];
    const fin = new Promise<void>((res) => {
      node.port.onmessage = (e) => (e.data.fin ? res() : morceaux.push(e.data));
    });
    src.connect(node);
    return { ctx, src, node, morceaux, fin };
  }

  /** `retard` (s) : trajet mesuré casque → micro ; à défaut, celui qu'annonce le téléphone. */
  async enregistrer(p: Project, de: number, casque: Casque = 'filaire', decalage = 0, retard?: number): Promise<void> {
    this.enPrise = true;
    this.incidents = [];
    try { await this.demarrer(p, de, casque, decalage, retard); } catch (e) { this.enPrise = false; throw e; }
  }

  private async demarrer(p: Project, de: number, casque: Casque, decalage: number, retard?: number) {
    await this.contexte();
    // Peu de pistes : on joue en direct, la prise part tout de suite. Au-delà,
    // le téléphone ne joue qu'un fichier déjà mixé, pour éviter les micro-coupures.
    const vide = !p.pistes.length || finProjet(p) <= de, direct = !vide && p.pistes.filter((t) => t.clips.length).length <= DIRECT_MAX;
    const mixer = vide || direct ? Promise.resolve(null) : this.rendre(p, de);
    mixer.catch(() => {});
    const { stream, micro } = await this.ouvrirMicro(casque);
    try {
      const fond = await mixer;
      await this.vider(!direct);
      const { ctx, src, node, morceaux, fin } = await this.capter(stream);
      this.entree = ctx.createAnalyser();
      this.entree.fftSize = 512;
      src.connect(this.entree);
      // Le fond mixé contient le retard des effets : on le saute, pour chanter pile sur le temps.
      const ok = await this.jouer(p, de, 4, direct ? undefined : fond, fond ? RETARD_PISTE + RETARD_MASTER : 0);
      if (!ok) throw new Error('Enregistrement annulé.');
      const annonce = ctx.outputLatency || ctx.baseLatency || 0;
      // Beaucoup de téléphones n'annoncent pas le retard du Bluetooth.
      const r = { stream, node, src, morceaux, fin, depart: this.t0, micro, casque, fond, retard: retard ?? (casque === 'bluetooth' && annonce < 0.1 ? 0.2 : annonce), fermer: () => Promise.resolve() as Promise<unknown> };
      if (direct) r.retard += RETARD_PISTE + RETARD_MASTER; // les effets en direct retardent l'instru d'autant
      this.rec = r;
      r.fermer = this.proteger(ctx, { de, depart: r.depart, retard: r.retard, decalage, sampleRate: ctx.sampleRate }, morceaux);
      this.surveiller(stream);
    } catch (e) {
      stream.getTracks().forEach((t) => t.stop());
      this.entree = undefined;
      throw e;
    }
  }

  private incident(quoi: string) {
    const s = Math.max(0, Math.floor(this.position));
    this.incidents.push(`${quoi} à ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);
  }

  /** Copie de secours toutes les 2 s, et relance du son si le téléphone le suspend. */
  private proteger(ctx: AudioContext, entete: Entete, morceaux: Morceau[]): () => Promise<unknown> {
    const lacher = verrouiller();
    let ecrits = 0, suite: Promise<unknown> = viderSecours().then(() => noterSecours({ entete }));
    // Micro décroché sans prévenir (fréquent en Bluetooth) : on le rouvre, deux fois au plus.
    let vus = 0, silences = 0, essais = 0;
    const ecouter = () => {
      const r = this.rec, neufs = morceaux.slice(vus);
      vus = morceaux.length;
      // Sans casque, l'anti-bruit du téléphone peut rendre un vrai silence : on ne conclut rien.
      silences = r && r.casque !== 'aucun' && ctx.state === 'running' && !document.hidden && muets(neufs) ? silences + 1 : 0;
      if (silences < 2 || essais >= 2 || !r) return;
      silences = 0;
      essais++;
      this.incident('micro muet');
      void this.reprendreMicro(r.stream);
    };
    const ecrire = () => {
      const l = morceaux.slice(ecrits);
      ecrits = morceaux.length;
      // Téléphone plein : la prise continue en mémoire, sans filet.
      if (l.length) suite = suite.then(() => noterSecours({ morceaux: l })).catch(() => {});
    };
    const iv = setInterval(() => { ecouter(); ecrire(); }, 2000);
    const reveiller = () => { if (ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume().catch(() => {}); };
    const change = () => { if (ctx.state !== 'running') { this.incident('son suspendu par le téléphone'); reveiller(); } };
    const visible = () => { if (document.hidden) { this.incident('app en arrière-plan'); ecrire(); } else reveiller(); };
    ctx.addEventListener('statechange', change);
    document.addEventListener('visibilitychange', visible);
    return () => {
      clearInterval(iv);
      ecrire();
      ctx.removeEventListener('statechange', change);
      document.removeEventListener('visibilitychange', visible);
      lacher();
      return suite.catch(() => {});
    };
  }

  private surveiller(stream: MediaStream) {
    const t = stream.getAudioTracks()[0];
    t.onmute = () => {
      this.incident('micro pris par une autre app');
      // S'il ne revient pas tout seul, on le rouvre.
      setTimeout(() => { if (t.muted) void this.reprendreMicro(stream); }, 2500);
    };
    t.onended = () => { void this.reprendreMicro(stream); };
    if (t.readyState === 'ended') void this.reprendreMicro(stream);
  }

  /** Micro coupé (appel, casque débranché…) : on le rouvre et la prise continue, calée. */
  private reprise?: MediaStream;
  private async reprendreMicro(perdu: MediaStream) {
    const r = this.rec;
    if (!r || !this.ctx || r.stream !== perdu || this.reprise === perdu) return;
    this.reprise = perdu;
    this.incident('micro coupé');
    // L'ancien micro se ferme d'abord : encore ouvert, il peut bloquer le nouveau.
    perdu.getTracks().forEach((x) => x.stop());
    for (let i = 0; i < 8; i++) {
      try {
        const { stream } = await this.ouvrirMicro(r.casque);
        if (this.rec !== r) return stream.getTracks().forEach((t) => t.stop());
        r.src.disconnect();
        r.stream = stream;
        r.src = this.ctx.createMediaStreamSource(stream);
        r.src.connect(r.node);
        if (this.entree) r.src.connect(this.entree);
        return this.surveiller(stream);
      } catch { await new Promise((res) => setTimeout(res, 700)); }
      if (this.rec !== r) return;
    }
    this.surPerte?.();
  }

  /** Joue des bips dans le casque collé au micro et mesure leur retard (s). */
  async calibrer(): Promise<number | null> {
    this.arreter();
    await this.contexte();
    const { stream } = await this.ouvrirMicro('bluetooth');
    try {
      const { ctx, src, node, morceaux, fin } = await this.capter(stream);
      const sr = ctx.sampleRate;
      const b = new AudioBuffer({ length: bip(sr).length, sampleRate: sr });
      b.copyToChannel(bip(sr), 0);
      const t0 = ctx.currentTime + 0.8; // le Bluetooth coupe souvent le tout début
      const instants = [0, 0.9, 1.9, 2.8, 3.9, 4.8].map((t) => t0 + t);
      for (const t of instants) {
        const s = ctx.createBufferSource();
        s.buffer = b;
        s.connect(ctx.destination);
        s.start(t);
      }
      await new Promise((res) => setTimeout(res, 6600));
      node.port.postMessage('stop');
      await Promise.race([fin, new Promise((res) => setTimeout(res, 500))]);
      src.disconnect();
      if (!morceaux.length) return null;
      const { x, zero } = assembler(morceaux);
      return mesurerRetard(x, sr, instants.map((t) => t - zero / sr));
    } finally { stream.getTracks().forEach((t) => t.stop()); }
  }

  /** Rend la prise calée : l'échantillon 0 correspond à la tête de lecture. */
  async finir(decalageMs: number): Promise<Prise | null> {
    const r = this.rec;
    this.enPrise = false;
    if (!r || !this.ctx) return null;
    this.rec = undefined;
    this.arreter();
    // La voix arrive en retard (surtout en Bluetooth) : ce qui vient d'être chanté
    // est encore en route. On capte un peu après l'appui, sinon la fin est coupée.
    await new Promise((res) => setTimeout(res, (r.retard + Math.max(0, decalageMs) / 1000) * 1000 + 350));
    r.node.port.postMessage('stop');
    await Promise.race([r.fin, new Promise((res) => setTimeout(res, 500))]);
    await r.fermer();
    r.src.disconnect();
    r.stream.getTracks().forEach((t) => t.stop());
    this.entree = undefined;
    const sr = this.ctx.sampleRate;
    const canaux = prendre(r.morceaux, { de: 0, depart: r.depart, retard: r.retard, decalage: decalageMs, sampleRate: sr });
    for (const m of r.morceaux) liberer(...m.data);
    r.morceaux.length = 0;
    liberer(r.fond);
    return canaux && { canaux, sampleRate: sr, etroit: bandeEtroite(canaux[0], sr), micro: r.micro };
  }

  private async rendre(p: Project, de: number, nu = false, max = Infinity): Promise<AudioBuffer> {
    this.menage(p);
    const bufs = await Promise.all(p.pistes.map((t) => this.buffers(t, p)));
    const queue = p.pistes.some((t) => t.type === 'voix') ? 2 : 0.3;
    const ctx = new OfflineAudioContext(2, Math.ceil(Math.min(max, finProjet(p) - de + queue) * 44100), 44100);
    const { master } = this.monter(ctx, p, bufs, 0, de, nu);
    master.sortie.connect(ctx.destination);
    return ctx.startRendering();
  }

  /** Rejoue un morceau à l'envers ou à une autre vitesse, dans un nouvel enregistrement. */
  async refaire(c: Clip, o: { envers?: boolean; vitesse?: number }): Promise<AudioBuffer> {
    const b = await this.brut(c.audioId), v = o.vitesse ?? 1, a = Math.round(c.de * b.sampleRate), n = Math.min(b.length - a, Math.round(c.duree * b.sampleRate));
    const court = new AudioBuffer({ length: n, numberOfChannels: b.numberOfChannels, sampleRate: b.sampleRate });
    for (let k = 0; k < b.numberOfChannels; k++) {
      const x = b.getChannelData(k).slice(a, a + n);
      court.copyToChannel(o.envers ? x.reverse() : x, k);
    }
    if (v === 1) return court;
    const ctx = new OfflineAudioContext(b.numberOfChannels, Math.ceil(n / v), b.sampleRate), s = ctx.createBufferSource();
    s.buffer = court;
    s.playbackRate.value = v;
    s.connect(ctx.destination);
    s.start();
    return ctx.startRendering();
  }

  /** Écoute la prise et l'instru au même endroit, et rend le dosage qui met la voix devant. */
  async equilibrer(p: Project, id: string): Promise<Balance | null> {
    const voix = p.pistes.find((t) => t.id === id);
    if (!voix?.clips.length) return null;
    const de = Math.min(...voix.clips.map((c) => c.debut)), fin = Math.max(...voix.clips.map((c) => c.debut + c.duree));
    const sous = (t: Track) => t.clips.reduce((n, c) => n + Math.max(0, Math.min(fin, c.debut + c.duree) - Math.max(de, c.debut)), 0);
    const instrus = p.pistes.filter((t) => t.type === 'instru' && !t.muet && sous(t) > 0.5);
    if (!instrus.length) return null;
    const autres = p.pistes.filter((t) => t.type === 'voix' && t.id !== id && t.clips.length);
    // L'instru se mesure sur tout le morceau : une intro calme tromperait le dosage.
    const mesurer = async (pistes: Track[], a: number, duree: number) => {
      const b = await this.rendre({ ...p, pistes }, a, true, Math.min(90, duree));
      const g = b.getChannelData(0), d = b.getChannelData(1);
      const m = { lufs: lufs(g, d, b.sampleRate), presence: presence(g, d, b.sampleRate) };
      liberer(b);
      return m;
    };
    const v = await mesurer([{ ...voix, evolutions: undefined, volume: 1, muet: false, solo: false }], de, fin - de);
    const fonds = instrus.map((t) => ({ ...t, solo: false, place: autres.length ? t.place : 0 }));
    // L'instru change rarement : la remesurer à chaque prise coûtait du temps et de la mémoire.
    const cle = JSON.stringify([p.bpm, fonds.map(({ nom: _, ...t }) => t)]);
    if (this.mesure?.cle !== cle) this.mesure = { cle, m: await mesurer(fonds, 0, Infinity) };
    const i = this.mesure.m;
    if (v.lufs < -60 || i.lufs < -60) return null;
    const double = ['adlibs', 'doubles'].includes(voix.preset) || autres.some((t) => !t.muet && sous(t) > (fin - de) * 0.5);
    return doser(v, i, { double, premiere: !autres.length });
  }

  private dernier?: { cle: string; son: AudioBuffer; bilan: Bilan };
  /** Tout ce qui change le son du morceau : sert à savoir si un master est encore à jour. */
  cleMaster(p: Project) { return JSON.stringify([p.mastering, p.finition, p.bpm, p.tonique, p.gamme, p.pistes.map(({ nom: _, ...t }) => t)]); }

  /** Mastering automatique. Gardé en mémoire tant que le morceau ne change pas. */
  async masteriser(p: Project): Promise<{ son: AudioBuffer; bilan: Bilan }> {
    const cle = this.cleMaster(p);
    if (this.dernier?.cle === cle) return this.dernier;
    const b = await this.rendre(p, 0, true);
    const w = new Worker(new URL('./master.worker.ts', import.meta.url), { type: 'module' });
    try {
      const g = b.getChannelData(0), d = b.getChannelData(1);
      const r = await new Promise<{ g: Float32Array<ArrayBuffer>; d: Float32Array<ArrayBuffer>; bilan: Bilan }>((res, rej) => {
        const rate = (txt: string) => rej(new Error(/silence/.test(txt) ? 'Le morceau est silencieux : vérifie les volumes et les pistes muettes.' : 'Le mastering a échoué. Réessaie.'));
        w.onmessage = (e) => (e.data.erreur ? rate(e.data.erreur) : res(e.data));
        w.onerror = (e) => rate(e.message ?? '');
        w.postMessage({ g, d, sr: b.sampleRate, cible: p.finition?.lufs ?? FORCES[p.mastering].lufs, finition: p.finition });
        liberer(b); // le worker a sa copie
      });
      const son = new AudioBuffer({ length: r.g.length, numberOfChannels: 2, sampleRate: b.sampleRate });
      son.copyToChannel(r.g, 0);
      son.copyToChannel(r.d, 1);
      liberer(r.g, r.d);
      this.dernier = { cle, son, bilan: r.bilan };
      return this.dernier;
    } finally { w.terminate(); }
  }

  async mixer(p: Project): Promise<AudioBuffer> {
    if (!finProjet(p)) throw new Error('Ajoute une instru ou une prise avant de mixer.');
    if (FORCES[p.mastering]) return (await this.masteriser(p)).son;
    const b = await this.rendre(p, 0);
    let pic = 0;
    for (let c = 0; c < 2; c++) for (const v of b.getChannelData(c)) pic = Math.max(pic, Math.abs(v));
    if (pic > 0) {
      const g = 0.89 / pic; // -1 dB : évite l'écrêtage après compression des plateformes
      for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] *= g; }
    }
    return b;
  }
}

export const engine = new Engine();
