import type { Gamme } from './pitch.ts';

// Instrus maison, synthétisées sur le téléphone : aucun sample tiers, donc
// aucune licence à payer et aucun risque de réclamation sur les plateformes.

export type Beat = {
  slug: string; nom: string; style: string; bpm: number; tonique: number; gamme: Gamme;
  /** Une fondamentale MIDI grave par mesure. */
  basse: number[];
  kick: string; caisse: string; hats: string; sub: string;
  /** Mélodie sur 2 mesures : [pas de 16e, demi-tons au-dessus de la tonique]. */
  melodie: [number, number][];
  timbre: 'cloche' | 'rhodes' | 'nappe';
  swing: number;
};

// x = frappe, r = roulement de triples. 32 pas = 2 mesures.
export const BEATS: Beat[] = [
  {
    slug: 'minuit', nom: 'Minuit dix', style: 'Trap', bpm: 140, tonique: 9, gamme: 'mineure',
    basse: [33, 33, 29, 31],
    kick: 'x.....x...x.....x..x......x.....', caisse: '........x...............x.......',
    hats: 'x.x.x.x.x.x.r.x.x.x.x.x.x.x.x.r.', sub: 'x.....x...x.....x..x......x.....',
    melodie: [[0, 0], [3, 7], [6, 3], [10, 2], [16, 0], [19, 8], [22, 7], [26, 3]], timbre: 'cloche', swing: 0,
  },
  {
    slug: 'parpaing', nom: 'Parpaing', style: 'Drill', bpm: 142, tonique: 5, gamme: 'mineure',
    basse: [29, 29, 25, 27],
    kick: 'x.....x.........x.....x...x.....', caisse: '......x.......x.......x.....x...',
    hats: 'x..x..x.x..x..r.x..x..x.x..x.x.r', sub: 'x.....x...x.....x.....x...x..x..',
    melodie: [[0, 7], [4, 8], [8, 7], [14, 3], [16, 5], [20, 3], [24, 2], [30, -1]], timbre: 'nappe', swing: 0,
  },
  {
    slug: 'banc', nom: 'Le banc', style: 'Boom bap', bpm: 90, tonique: 2, gamme: 'mineure',
    basse: [38, 34, 36, 33],
    kick: 'x......x..x.....x.x....x..x.....', caisse: '....x.......x.......x.......x...',
    hats: 'x.x.x.x.x.x.x.x.x.x.x.x.x.x.x.xx', sub: 'x.......x.x.....x.......x.x.....',
    melodie: [[0, 3], [2, 7], [6, 10], [12, 7], [16, 3], [18, 5], [22, 2], [27, 0]], timbre: 'rhodes', swing: 0.16,
  },
  {
    slug: 'vapeur', nom: 'Vapeur', style: 'Mélo', bpm: 128, tonique: 0, gamme: 'mineure',
    basse: [36, 32, 34, 31],
    kick: 'x.........x.....x......x..x.....', caisse: '........x...............x.......',
    hats: 'x.x.x.xxx.x.x.x.x.x.x.xxx.x.r.x.', sub: 'x.........x.....x......x..x.....',
    melodie: [[0, 12], [4, 10], [8, 7], [12, 3], [16, 8], [20, 7], [24, 3], [28, 2]], timbre: 'rhodes', swing: 0,
  },
];

const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);

type Bloc = 'intro' | 'plein' | 'pause';
const STRUCTURE: Bloc[] = ['intro', 'plein', 'plein', 'pause', 'plein', 'plein', 'pause', 'plein', 'plein'];
const QUEUE = 1.5;

/** Seuls trois blocs de 4 mesures sont synthétisés, puis assemblés : un
 *  téléphone n'a pas à calculer le morceau entier. */
export async function rendreBeat(b: Beat): Promise<AudioBuffer> {
  const [intro, plein, pause] = await Promise.all((['intro', 'plein', 'pause'] as const).map((x) => rendreBloc(b, x)));
  const blocs = { intro, plein, pause };
  const long = Math.round((240 / b.bpm) * 4 * 44100);
  const out = new AudioBuffer({ length: long * STRUCTURE.length + Math.ceil(QUEUE * 44100), numberOfChannels: 2, sampleRate: 44100 });
  for (let c = 0; c < 2; c++) {
    const d = out.getChannelData(c);
    STRUCTURE.forEach((x, k) => {
      const s = blocs[x].getChannelData(c);
      for (let i = 0; i < s.length && k * long + i < d.length; i++) d[k * long + i] += s[i];
    });
  }
  return out;
}

async function rendreBloc(b: Beat, bloc: Bloc): Promise<AudioBuffer> {
  const mesures = 4;
  const pas = 60 / b.bpm / 4;
  const ctx = new OfflineAudioContext(2, Math.ceil((mesures * 16 * pas + QUEUE) * 44100), 44100);
  const bruit = ctx.createBuffer(1, 44100, 44100);
  const bd = bruit.getChannelData(0);
  for (let i = 0; i < bd.length; i++) bd[i] = Math.random() * 2 - 1;

  const bus = ctx.createDynamicsCompressor();
  bus.threshold.value = -12; bus.ratio.value = 3;
  const sortie = ctx.createGain();
  sortie.gain.value = 0.6;
  bus.connect(sortie).connect(ctx.destination);
  const env = (t: number, pic: number, d: number, dest: AudioNode = bus, a = 0.002) => {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(pic, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    g.connect(dest);
    return g;
  };
  const osc = (type: OscillatorType, f: number, t: number, d: number, dest: AudioNode) => {
    const o = ctx.createOscillator();
    o.type = type; o.frequency.value = f; o.connect(dest); o.start(t); o.stop(t + d);
    return o;
  };
  const souffle = (t: number, type: BiquadFilterType, f: number, pic: number, d: number) => {
    const s = ctx.createBufferSource(), fl = ctx.createBiquadFilter();
    s.buffer = bruit; fl.type = type; fl.frequency.value = f;
    s.connect(fl).connect(env(t, pic, d));
    s.start(t, Math.random() * 0.5, d + 0.05);
  };
  const chaud = ctx.createWaveShaper();
  chaud.curve = Float32Array.from({ length: 1024 }, (_, i) => Math.tanh(((i / 1023) * 2 - 1) * 2.2));
  chaud.connect(bus);
  // Écho court sur la mélodie pour lui donner de la place.
  const mel = ctx.createGain();
  const echo = ctx.createDelay(2), ret = ctx.createGain();
  echo.delayTime.value = pas * 3; ret.gain.value = 0.35;
  mel.connect(bus); mel.connect(echo); echo.connect(ret).connect(echo); ret.connect(bus);

  const note = (t: number, m: number) => {
    const f = hz(m);
    if (b.timbre === 'cloche') {
      const g = env(t, 0.16, 1.1, mel);
      const c = osc('sine', f, t, 1.2, g);
      const mg = ctx.createGain();
      mg.gain.setValueAtTime(f * 2.5, t);
      mg.gain.exponentialRampToValueAtTime(1, t + 0.5);
      osc('sine', f * 3.5, t, 1.2, mg);
      mg.connect(c.frequency);
    } else if (b.timbre === 'rhodes') {
      const g = env(t, 0.18, 1.3, mel, 0.006);
      osc('sine', f, t, 1.4, g);
      osc('sine', f * 2, t, 1.4, env(t, 0.05, 0.5, mel));
      osc('triangle', f * 1.004, t, 1.4, env(t, 0.06, 0.9, mel));
    } else {
      const lp = ctx.createBiquadFilter();
      lp.frequency.value = 1100;
      lp.connect(env(t, 0.1, 1.1, mel, 0.05));
      osc('sawtooth', f, t, 1.3, lp);
      osc('sawtooth', f * 1.007, t, 1.3, lp);
    }
  };

  for (let mes = 0; mes < mesures; mes++) {
    const intro = bloc === 'intro';
    const pause = bloc === 'pause' && mes === 3; // respiration avant le refrain
    for (let s = 0; s < 16; s++) {
      const i = (mes % 2) * 16 + s;
      const t = (mes * 16 + s + (s % 2 ? b.swing : 0)) * pas;
      for (const [q, demi] of b.melodie) if (q === i) note(t, 60 + b.tonique - (b.tonique > 6 ? 12 : 0) + demi);
      if (intro) continue;
      if (b.hats[i] === 'x') souffle(t, 'highpass', 8000, s % 4 ? 0.13 : 0.2, 0.05);
      if (b.hats[i] === 'r') for (let k = 0; k < 4; k++) souffle(t + (k * pas) / 2, 'highpass', 8000, 0.08 + k * 0.03, 0.035);
      if (b.caisse[i] === 'x') {
        souffle(t, 'bandpass', 1900, 0.75, 0.17);
        osc('triangle', 190, t, 0.12, env(t, 0.35, 0.09));
      }
      if (pause) continue;
      if (b.kick[i] === 'x') {
        const o = osc('sine', 150, t, 0.25, env(t, 0.9, 0.2));
        o.frequency.exponentialRampToValueAtTime(45, t + 0.09);
      }
      if (b.sub[i] === 'x') {
        let long = 1;
        while (long < 8 && i + long < 32 && b.sub[i + long] !== 'x') long++;
        const d = long * pas;
        osc('sine', hz(b.basse[mes % 4]), t, d + 0.05, env(t, 0.5, d, chaud, 0.008));
      }
    }
  }
  return ctx.startRendering();
}
