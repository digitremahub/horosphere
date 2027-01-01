import { getMastering, getPreset, regler } from '../lib/presets.ts';
import { finProjet } from '../lib/edition.ts';
import type { Project, Track } from '../lib/project.ts';
import { chaineMaster, chaineVoix } from './chain.ts';
import { PROPRE } from './nettoyage.ts';
import { bandeEtroite, meilleurCanal } from './prise.ts';
import { lireAudio, type AudioData } from './store.ts';

const toBuffer = (a: AudioData, canaux = a.canaux) => {
  const b = new AudioBuffer({ length: Math.max(1, canaux[0].length), numberOfChannels: canaux.length, sampleRate: a.sampleRate });
  canaux.forEach((c, i) => b.copyToChannel(c as Float32Array<ArrayBuffer>, i));
  return b;
};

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

/** `etroit` : le micro n'a rien capté dans les aigus (Bluetooth, mode appel). */
export type Prise = { canaux: Float32Array[]; sampleRate: number; etroit: boolean };
type Morceau = { data: Float32Array[]; start: number };

export class Engine {
  private ctx?: AudioContext;
  private master?: AudioNode;
  private gains = new Map<string, { gain: GainNode; pan: StereoPannerNode }>();
  private sources: AudioScheduledSourceNode[] = [];
  private bruts = new Map<string, AudioBuffer>();
  private corriges = new Map<string, Promise<AudioBuffer>>();
  private worker?: Worker;
  private attente = new Map<number, { res: (y: Float32Array) => void; rej: (e: Error) => void }>();
  private seq = 0;
  private lecture = 0;
  analyser?: AnalyserNode;
  entree?: AnalyserNode;
  private t0 = 0;
  private p0 = 0;
  joue = false;
  private rec?: { stream: MediaStream; node: AudioWorkletNode; src: MediaStreamAudioSourceNode; morceaux: Morceau[]; fin: Promise<void>; depart: number };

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

  async brut(audioId: string): Promise<AudioBuffer> {
    const deja = this.bruts.get(audioId);
    if (deja) return deja;
    const a = await lireAudio(audioId);
    if (!a) throw new Error('Cette prise est introuvable sur le téléphone.');
    const b = toBuffer(a);
    this.bruts.set(audioId, b);
    return b;
  }

  private traiter(audioId: string, x: Float32Array, sr: number, o: object): Promise<Float32Array> {
    if (!this.worker) {
      this.worker = new Worker(new URL('./voix.worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e) => {
        const a = this.attente.get(e.data.id);
        if (e.data.erreur) a?.rej(new Error('Le traitement de la voix a échoué.'));
        else a?.res(e.data.y);
        this.attente.delete(e.data.id);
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
    const brut = await this.brut(audioId);
    const propre = t.propre ?? PROPRE;
    if (t.type === 'instru' || (!t.autopitch.actif && !propre.actif)) return brut;
    const o = {
      propre: propre.actif ? propre : null,
      pitch: t.autopitch.actif ? { tonique: p.tonique, gamme: p.gamme, force: t.autopitch.force, vitesse: t.autopitch.vitesse } : null,
    };
    const cle = audioId + JSON.stringify(o);
    let r = this.corriges.get(cle);
    if (!r) {
      for (const k of this.corriges.keys()) if (k.startsWith(audioId)) this.corriges.delete(k);
      r = en48k(brut).then((x) => this.traiter(audioId, x, 48000, o)).then((y) => {
        const b = new AudioBuffer({ length: y.length, numberOfChannels: 1, sampleRate: 48000 });
        b.copyToChannel(y as Float32Array<ArrayBuffer>, 0);
        return b;
      });
      this.corriges.set(cle, r);
      r.catch(() => this.corriges.delete(cle));
    }
    return r;
  }

  private niveau(t: Track, p: Project) {
    const solo = p.pistes.some((x) => x.solo);
    return t.muet || (solo && !t.solo) ? 0 : t.volume;
  }

  private monter(ctx: BaseAudioContext, p: Project, bufs: Map<string, AudioBuffer>[], quand: number, de: number) {
    const master = chaineMaster(ctx, getMastering(p.mastering));
    const sources: AudioScheduledSourceNode[] = [];
    const gains = new Map<string, { gain: GainNode; pan: StereoPannerNode }>();
    p.pistes.forEach((t, i) => {
      const gain = ctx.createGain();
      gain.gain.value = this.niveau(t, p);
      const pan = ctx.createStereoPanner();
      pan.pan.value = t.pan;
      let entree: AudioNode = gain;
      if (t.type === 'voix') {
        const c = chaineVoix(ctx, regler(getPreset(t.preset), t.reglages), p.bpm, t.effets);
        entree = c.entree;
        c.sortie.connect(gain);
      }
      gain.connect(pan).connect(master.entree);
      gains.set(t.id, { gain, pan });
      for (const c of t.clips) {
        const passe = Math.max(0, de - c.debut);
        const reste = c.duree - passe;
        if (reste <= 0.005) continue;
        const t0 = quand + Math.max(0, c.debut - de);
        const src = ctx.createBufferSource();
        src.buffer = bufs[i].get(c.audioId)!;
        // Fondu de 4 ms à chaque bord : une coupe franche ferait un clic.
        const bord = ctx.createGain();
        const f = Math.min(0.004, reste / 2);
        bord.gain.setValueAtTime(0, t0);
        bord.gain.linearRampToValueAtTime(1, t0 + f);
        bord.gain.setValueAtTime(1, t0 + reste - f);
        bord.gain.linearRampToValueAtTime(0, t0 + reste);
        src.connect(bord).connect(entree);
        src.start(t0, c.de + passe, reste);
        sources.push(src);
      }
    });
    return { master, sources, gains };
  }

  get position() {
    if (!this.joue || !this.ctx) return this.p0;
    return Math.max(this.p0, this.p0 + this.ctx.currentTime - this.t0);
  }

  async jouer(p: Project, de: number, decompte = 0): Promise<boolean> {
    const moi = ++this.lecture;
    const ctx = await this.contexte();
    const bufs = await Promise.all(p.pistes.map((t) => this.buffers(t, p)));
    if (moi !== this.lecture) return false; // arrêté ou relancé entre-temps
    this.couper();
    const noire = 60 / p.bpm;
    const debut = ctx.currentTime + 0.12;
    this.t0 = debut + decompte * noire;
    this.p0 = de;
    const m = this.monter(ctx, p, bufs, this.t0, de);
    m.master.sortie.connect(this.analyser!);
    this.master = m.master.sortie;
    this.gains = m.gains;
    this.sources = m.sources;
    for (let i = 0; i < decompte; i++) {
      const o = ctx.createOscillator(), g = ctx.createGain(), t = debut + i * noire;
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
    for (const s of this.sources) { try { s.stop(); } catch { /* jamais démarrée */ } }
    this.sources = [];
    this.master?.disconnect();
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
    for (const t of p.pistes) {
      const n = this.gains.get(t.id);
      n?.gain.gain.setTargetAtTime(this.niveau(t, p), this.ctx.currentTime, 0.015);
      n?.pan.pan.setTargetAtTime(t.pan, this.ctx.currentTime, 0.015);
    }
  }

  async enregistrer(p: Project, de: number, sansCasque = false): Promise<void> {
    // iOS : sans ça, le micro peut rester en qualité dictée.
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session) session.type = 'play-and-record';
    const ctx = await this.contexte();
    if (!navigator.mediaDevices) throw new Error('Le micro demande une connexion sécurisée (https).');
    // Les traitements « appel téléphonique » écrasent la voix : on les coupe,
    // sauf sans casque, où seul l'anti-écho retire l'instru du haut-parleur.
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: sansCasque, noiseSuppression: sansCasque, autoGainControl: false, sampleRate: 48000, ...{ voiceIsolation: sansCasque } },
    });
    try {
      await ctx.audioWorklet.addModule('/recorder-worklet.js');
      const src = ctx.createMediaStreamSource(stream);
      const node = new AudioWorkletNode(ctx, 'recorder', { numberOfOutputs: 0 });
      const morceaux: Morceau[] = [];
      const fin = new Promise<void>((res) => {
        node.port.onmessage = (e) => (e.data.fin ? res() : morceaux.push(e.data));
      });
      this.entree = ctx.createAnalyser();
      this.entree.fftSize = 512;
      src.connect(node);
      src.connect(this.entree);
      const ok = await this.jouer(p, de, 4);
      if (!ok) throw new Error('Enregistrement annulé.');
      this.rec = { stream, node, src, morceaux, fin, depart: this.t0 };
    } catch (e) {
      stream.getTracks().forEach((t) => t.stop());
      this.entree = undefined;
      throw e;
    }
  }

  /** Rend la prise calée : l'échantillon 0 correspond à la tête de lecture. */
  async finir(decalageMs: number): Promise<Prise | null> {
    const r = this.rec;
    if (!r || !this.ctx) return null;
    this.rec = undefined;
    r.node.port.postMessage('stop');
    await Promise.race([r.fin, new Promise((res) => setTimeout(res, 500))]);
    this.arreter();
    r.src.disconnect();
    r.stream.getTracks().forEach((t) => t.stop());
    this.entree = undefined;
    const sr = this.ctx.sampleRate;
    if (!r.morceaux.length) return null;
    const latence = (this.ctx.outputLatency || this.ctx.baseLatency || 0) + decalageMs / 1000;
    const zero = r.morceaux[0].start;
    const dernier = r.morceaux[r.morceaux.length - 1];
    const tout = new Float32Array(dernier.start + dernier.data[0].length - zero);
    const canal = meilleurCanal(r.morceaux);
    for (const m of r.morceaux) tout.set(m.data[canal] ?? m.data[0], m.start - zero);
    const saut = Math.max(0, Math.round((r.depart + latence) * sr) - zero);
    const voix = tout.slice(saut);
    return voix.length < sr * 0.3 ? null : { canaux: [voix], sampleRate: sr, etroit: bandeEtroite(voix, sr) };
  }

  async mixer(p: Project): Promise<AudioBuffer> {
    if (!p.pistes.length) throw new Error('Ajoute une instru ou une prise avant de mixer.');
    const bufs = await Promise.all(p.pistes.map((t) => this.buffers(t, p)));
    const queue = p.pistes.some((t) => t.type === 'voix') ? 2 : 0.3;
    const ctx = new OfflineAudioContext(2, Math.ceil((finProjet(p) + queue) * 44100), 44100);
    const { master } = this.monter(ctx, p, bufs, 0, 0);
    master.sortie.connect(ctx.destination);
    const b = await ctx.startRendering();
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
