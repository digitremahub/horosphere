import { FINITION, type Finition } from '../lib/presets.ts';
import { creerFFT } from './nettoyage.ts';

// Mastering automatique : mesure le mix, décide des réglages, puis applique
// égalisation, compression et limiteur. Tout se passe sur le téléphone.

export type Bilan = {
  /** Volume perçu (LUFS) avant et après. */
  avant: number; apres: number;
  /** Corrections appliquées, en dB. */
  eq: { nom: string; db: number }[];
  /** Dépassement des pics absorbé, en dB. */
  retenue: number;
};
export const FORCES: Record<string, { nom: string; lufs: number; gratuit: boolean }> = {
  'auto-doux': { nom: 'Doux', lufs: -14, gratuit: false },
  auto: { nom: 'Équilibré', lufs: -11, gratuit: true },
  'auto-fort': { nom: 'Fort', lufs: -9, gratuit: false },
};

type Coefs = [number, number, number, number, number];
type Forme = 'bas' | 'haut' | 'cloche' | 'passeHaut';
function biquad(forme: Forme, f: number, db: number, q: number, sr: number): Coefs {
  const A = 10 ** (db / 40), w = (2 * Math.PI * Math.min(f, sr * 0.45)) / sr, c = Math.cos(w), al = Math.sin(w) / (2 * q), r = 2 * Math.sqrt(A) * al;
  const n = (b0: number, b1: number, b2: number, a0: number, a1: number, a2: number): Coefs => [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
  if (forme === 'passeHaut') return n((1 + c) / 2, -1 - c, (1 + c) / 2, 1 + al, -2 * c, 1 - al);
  if (forme === 'cloche') return n(1 + al * A, -2 * c, 1 - al * A, 1 + al / A, -2 * c, 1 - al / A);
  const s = forme === 'bas' ? 1 : -1;
  return n(A * (A + 1 - s * (A - 1) * c + r), s * 2 * A * (A - 1 - s * (A + 1) * c), A * (A + 1 - s * (A - 1) * c - r),
    A + 1 + s * (A - 1) * c + r, -s * 2 * (A - 1 + s * (A + 1) * c), A + 1 + s * (A - 1) * c - r);
}
function filtrer(x: Float32Array, [b0, b1, b2, a1, a2]: Coefs, y = x) {
  let z1 = 0, z2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i], o = b0 * v + z1;
    z1 = b1 * v - a1 * o + z2;
    z2 = b2 * v - a2 * o;
    y[i] = o;
  }
  return y;
}

/** Pondération K de la norme, valable à toute fréquence d'échantillonnage. */
function ponderation(sr: number): [Coefs, Coefs] {
  const k = Math.tan((Math.PI * 1681.974450955533) / sr), q = 0.7071752369554196, vh = 10 ** (3.999843853973347 / 20), vb = vh ** 0.4996667741545416;
  const a = 1 + k / q + k * k, h = Math.tan((Math.PI * 38.13547087602444) / sr), p = 0.5003270373238773, c = 1 + h / p + h * h;
  return [
    [(vh + (vb * k) / q + k * k) / a, (2 * (k * k - vh)) / a, (vh - (vb * k) / q + k * k) / a, (2 * (k * k - 1)) / a, (1 - k / q + k * k) / a],
    [1, -2, 1, (2 * (h * h - 1)) / c, (1 - h / p + h * h) / c],
  ];
}

/** Volume perçu intégré, norme ITU-R BS.1770 (blocs de 400 ms, double seuil). */
export function lufs(g: Float32Array, d: Float32Array, sr: number): number {
  const pas = Math.round(sr * 0.1), n = Math.floor(g.length / pas), e = new Float64Array(n);
  const [plateau, coupe] = ponderation(sr);
  for (const x of [g, d]) {
    const y = filtrer(x, plateau, new Float32Array(x.length));
    filtrer(y, coupe);
    for (let k = 0; k < n; k++) { let s = 0; for (let i = k * pas, f = i + pas; i < f; i++) s += y[i] * y[i]; e[k] += s / pas; }
  }
  const blocs: number[] = [];
  for (let k = 0; k + 4 <= n; k++) blocs.push((e[k] + e[k + 1] + e[k + 2] + e[k + 3]) / 4);
  const moy = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  const db = (v: number) => -0.691 + 10 * Math.log10(v);
  const forts = blocs.filter((v) => v > 0 && db(v) > -70);
  if (!forts.length) return -70;
  const seuil = db(moy(forts)) - 10;
  return db(moy(forts.filter((v) => db(v) > seuil)));
}

const BANDES: { nom: string; de: number; a: number; f: number; forme: Forme; q: number }[] = [
  { nom: 'Sub', de: 30, a: 60, f: 50, forme: 'bas', q: 0.707 },
  { nom: 'Graves', de: 60, a: 150, f: 95, forme: 'cloche', q: 0.9 },
  { nom: 'Bas-médiums', de: 150, a: 400, f: 245, forme: 'cloche', q: 0.9 },
  { nom: 'Médiums', de: 400, a: 1200, f: 700, forme: 'cloche', q: 0.8 },
  { nom: 'Présence', de: 1200, a: 4500, f: 2400, forme: 'cloche', q: 0.7 },
  { nom: 'Aigus', de: 4500, a: 9000, f: 6400, forme: 'cloche', q: 0.9 },
  { nom: 'Air', de: 9000, a: 15000, f: 10000, forme: 'haut', q: 0.707 },
];
/** Équilibre visé (dB par Hz) : graves pleins, puis pente douce vers l'aigu,
 *  comme la moyenne des disques du commerce, avec le bas du rap en plus. */
function visee(f: number) {
  const o = Math.log2(f / 100);
  if (f < 45) return 2 - 12 * Math.log2(45 / f);
  if (f < 100) return 2;
  return f < 4000 ? 2 - 5 * o : 2 - 5 * Math.log2(40) - 7 * Math.log2(f / 4000);
}

/** Corrections en dB, une par bande, bornées à ±3 dB. */
export function equilibre(g: Float32Array, d: Float32Array, sr: number): number[] {
  const N = 4096, fft = creerFFT(N), re = new Float32Array(N), im = new Float32Array(N), P = new Float64Array(N / 2);
  const pas = Math.max(N, Math.floor((g.length - N) / 700));
  for (let p = 0; p + N <= g.length; p += pas) {
    for (let i = 0; i < N; i++) { re[i] = (g[p + i] + d[p + i]) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)); im[i] = 0; }
    fft(re, im);
    for (let k = 1; k < N / 2; k++) P[k] += re[k] * re[k] + im[k] * im[k];
  }
  const ecarts = BANDES.map((b) => {
    let reel = 1e-12, voulu = 1e-12;
    for (let k = Math.ceil((b.de * N) / sr); k < (b.a * N) / sr; k++) { reel += P[k]; voulu += 10 ** (visee((k * sr) / N) / 10); }
    return 10 * Math.log10(reel / voulu);
  });
  // Référence : la médiane, pour qu'une seule bande anormale ne décale pas tout.
  const ref = [...ecarts].sort((a, b) => a - b)[ecarts.length >> 1];
  return ecarts.map((e) => {
    const x = ref - e;
    if (x > 15) return 0; // rien à cet endroit : monter ne ferait que du bruit
    const c = Math.sign(x) * Math.max(0, Math.abs(x) - 1.5) * 0.5;
    return Math.round(Math.max(-3, Math.min(3, c)) * 10) / 10;
  });
}

function compresser(g: Float32Array, d: Float32Array, sr: number, seuil: number, ratio: number) {
  const kd = Math.exp(-1 / (0.01 * sr)), ka = Math.exp(-1 / (0.03 * sr)), kr = Math.exp(-1 / (0.2 * sr)), P = 16;
  let e = 0, r = 0, k = 1;
  for (let i = 0; i < g.length; i++) {
    e = kd * e + (1 - kd) * (g[i] * g[i] + d[i] * d[i]) * 0.5;
    if (i % P === 0) {
      const trop = 10 * Math.log10(e + 1e-12) - seuil, voulu = trop > 0 ? trop * (1 - 1 / ratio) : 0;
      r = voulu + (r - voulu) * (voulu > r ? ka : kr) ** P;
    }
    k += (10 ** (-r / 20) - k) * 0.06;
    g[i] *= k; d[i] *= k;
  }
}

/** Crête entre échantillons comprise : c'est elle qui grésille une fois en MP3. */
function cretes(g: Float32Array, d: Float32Array) {
  const c = new Float32Array(g.length);
  for (const x of [g, d]) for (let i = 0; i < x.length; i++) {
    const m = Math.abs(0.6366 * ((x[i] ?? 0) + (x[i + 1] ?? 0)) - 0.2122 * ((x[i - 1] ?? 0) + (x[i + 2] ?? 0)) + 0.0756 * ((x[i - 2] ?? 0) + (x[i + 3] ?? 0)));
    const v = Math.max(Math.abs(x[i]), m);
    if (v > c[i]) c[i] = v;
    if (i + 1 < c.length && m > c[i + 1]) c[i + 1] = m;
  }
  return c;
}

/** Limiteur à anticipation : la retenue arrive 4 ms avant la crête. */
function limiter(g: Float32Array, d: Float32Array, pic: Float32Array, sr: number, gain: number, plafond: number) {
  const n = g.length, w = Math.round(sr * 0.004), kr = 1 - Math.exp(-1 / (0.09 * sr));
  const og = new Float32Array(n), od = new Float32Array(n), file = new Int32Array(n), mini = new Float32Array(w + 1).fill(1);
  const voulu = (i: number) => Math.min(1, plafond / (pic[i] * gain + 1e-9));
  let t = 0, q = 0, r = 1, somme = w + 1, bas = 1;
  for (let i = -w; i < n; i++) {
    const j = i + w;
    if (j < n) { const v = voulu(j); while (q > t && voulu(file[q - 1]) >= v) q--; file[q++] = j; }
    while (q > t && file[t] < i) t++;
    r = Math.min(q > t ? voulu(file[t]) : 1, r + (1 - r) * kr);
    const c = (i + w) % (w + 1);
    somme += r - mini[c]; mini[c] = r;
    if (i < 0) continue;
    const k = Math.min(1, somme / (w + 1));
    if (k < bas) bas = k;
    og[i] = g[i] * gain * k; od[i] = d[i] * gain * k;
  }
  return { g: og, d: od, retenue: -20 * Math.log10(bas) };
}

/** Monte le son et arrondit en douceur la moitié du dépassement (6 dB au plus). */
function arrondir(x: Float32Array, gain: number, exces: number, plafond: number) {
  const y = new Float32Array(x.length), m = plafond * 10 ** ((exces - Math.min(6, exces / 2)) / 20), t = m * 0.6;
  for (let i = 0; i < x.length; i++) {
    const v = x[i] * gain, a = Math.abs(v);
    y[i] = exces < 0.5 || a <= t ? v : Math.sign(v) * (t + (m - t) * Math.tanh((a - t) / (m - t)));
  }
  return y;
}

/** Retenue permise, en dB : plus la force est haute, plus on accepte d'écraser. */
export const marge = (cible: number) => (cible <= -14 ? 8 : cible <= -11 ? 12 : 15);

export function masteriser(g0: Float32Array, d0: Float32Array, sr: number, cible: number, f: Finition = FINITION): { g: Float32Array; d: Float32Array; bilan: Bilan } {
  const avant = lufs(g0, d0, sr);
  if (avant <= -69) throw new Error('silence');
  const g = g0.slice(), d = d0.slice(), eq = equilibre(g, d, sr);
  for (const x of [g, d]) {
    filtrer(x, biquad('passeHaut', 25, 0, 0.707, sr));
    BANDES.forEach((b, i) => { if (eq[i]) filtrer(x, biquad(b.forme, b.f, eq[i], b.q, sr)); });
    if (f.grave) filtrer(x, biquad('bas', 110, f.grave, 0.707, sr));
    if (f.medium) filtrer(x, biquad('cloche', 1200, f.medium, 0.7, sr));
    if (f.aigu) filtrer(x, biquad('haut', 8000, f.aigu, 0.707, sr));
  }
  // Basses au centre : elles tiennent mieux sur une enceinte de téléphone ou en club.
  const cote = new Float32Array(g.length);
  for (let i = 0; i < g.length; i++) cote[i] = (g[i] - d[i]) / 2;
  const net = filtrer(cote, biquad('passeHaut', 110, 0, 0.707, sr), new Float32Array(g.length));
  for (let i = 0; i < g.length; i++) { const m = (g[i] + d[i]) / 2; g[i] = m + net[i] * f.largeur; d[i] = m - net[i] * f.largeur; }
  // Plus le morceau a de gros écarts, plus on resserre.
  let pic = 0;
  for (let i = 0; i < g.length; i++) pic = Math.max(pic, Math.abs(g[i]), Math.abs(d[i]));
  const ecart = 20 * Math.log10(pic) - avant;
  compresser(g, d, sr, lufs(g, d, sr) + 1, 1 + (ecart > 16 ? 1.4 : ecart > 12 ? 0.9 : 0.4) * 2 * f.comp);

  const plafond = 10 ** (-1.2 / 20);
  let haut = 0;
  for (const v of cretes(g, d)) haut = Math.max(haut, v);
  // Trop retenir écrase les percussions : passé cette marge, on préfère un master moins fort.
  const maxi = (plafond / haut) * 10 ** (marge(cible) / 20);
  const finir = (gain: number) => {
    // Les pics brefs du kick sont arrondis, le limiteur ne tient que le reste :
    // à lui seul, il ferait pomper tout le morceau.
    const exces = Math.max(0, 20 * Math.log10((haut * gain) / plafond));
    const a = arrondir(g, gain, exces, plafond), b = arrondir(d, gain, exces, plafond);
    const l = limiter(a, b, cretes(a, b), sr, 1, plafond);
    return { ...l, retenue: exces, volume: lufs(l.g, l.d, sr) };
  };
  let gain = Math.min(maxi, 10 ** ((cible - lufs(g, d, sr)) / 20));
  let r = finir(gain);
  for (let k = 0; k < 3 && Math.abs(cible - r.volume) > 0.3 && (gain < maxi || r.volume > cible); k++) {
    gain = Math.min(maxi, gain * 10 ** ((cible - r.volume) / 20));
    r = finir(gain);
  }
  const apres = r.volume;
  return { g: r.g, d: r.d, bilan: { avant, apres, retenue: r.retenue, eq: BANDES.map((b, i) => ({ nom: b.nom, db: eq[i] })).filter((b) => b.db) } };
}
