// Nettoyage de la voix avant AutoPitch et effets : bruit de fond, sifflantes,
// volume irrégulier. RNNoise dit où est la voix ; le filtre spectral retire le
// bruit sans changer le timbre ; les silences sont fermés. Tout se passe sur le téléphone, la prise brute est gardée.

import type { Voix } from './rnnoise.ts';

export type Propre = { actif: boolean; bruit: number; sifflantes: number; niveau: boolean; /** Écho de la pièce. */ piece?: number; /** Timbre ramené vers une voix de studio. */ timbre?: number; /** Voix nette : moins de flou dans les bas-médiums, mots et aigus devant. */ nettete?: number };
export const PROPRE: Propre = { actif: true, bruit: 0.7, sifflantes: 0.5, niveau: true, piece: 0.5, timbre: 0.6, nettete: 0.5 };

export function creerFFT(n: number) {
  const cos = new Float32Array(n / 2), sin = new Float32Array(n / 2), rev = new Uint16Array(n);
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos((2 * Math.PI * i) / n); sin[i] = Math.sin((2 * Math.PI * i) / n); }
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; rev[i] = j; }
  /** Sens direct ; l'inverse s'obtient en échangeant re et im. */
  return (re: Float32Array, im: Float32Array) => {
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let l = 2; l <= n; l <<= 1) {
      const h = l >> 1, s = n / l;
      for (let i = 0; i < n; i += l) for (let k = 0; k < h; k++) {
        const a = i + k, b = a + h, c = cos[k * s], d = -sin[k * s];
        const tr = re[b] * c - im[b] * d, ti = re[b] * d + im[b] * c;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
      }
    }
  };
}

const quantile = (v: number[], q: number) => v[Math.min(v.length - 1, Math.floor(v.length * q))];

const PAS_V = 480;
/** Gain 0-1 par trame de 10 ms : ouvert sur la voix, fermé ailleurs. */
export function presence({ y, vad }: Voix): Float32Array {
  const n = vad.length, e = new Float32Array(n);
  for (let t = 0; t < n; t++) for (let i = t * PAS_V, f = Math.min(y.length, i + PAS_V); i < f; i++) e[t] += y[i] * y[i];
  const fort = quantile([...e].sort((a, b) => a - b), 0.95);
  const ouvert = new Uint8Array(n);
  // Marges : 50 ms avant pour l'attaque des consonnes, 150 ms après pour les fins de mots.
  for (let t = 0; t < n; t++) if (e[t] > fort * 1e-3 && vad[t] > 0.35) ouvert.fill(1, Math.max(0, t - 5), t + 16);
  const g = new Float32Array(n);
  let v = 0;
  for (let t = 0; t < n; t++) { v += (ouvert[t] - v) * (ouvert[t] ? 0.6 : 0.15); g[t] = v; }
  return g;
}

/** `voix` exige du 48 kHz. Sans lui, le bruit est estimé sur les passages calmes.
 *  `debruite` : le réseau de neurones est déjà passé, le filtre spectral ne ferait qu'abîmer la voix. */
export function nettoyer(x: Float32Array, sr: number, o: Propre, voix?: Voix | null, debruite = false): Float32Array {
  const porte = voix && o.bruit > 0 ? presence(voix) : null;
  const N = sr > 30000 ? 1024 : 512, pas = N / 2, M = N / 2 + 1;
  if (x.length < N * 4) return x.slice();
  const fft = creerFFT(N);
  const fen = Float32Array.from({ length: N }, (_, i) => Math.sin((Math.PI * i) / N));
  const re = new Float32Array(N), im = new Float32Array(N);
  const trames = Math.ceil(x.length / pas) + 1;
  const charger = (t: number) => {
    const d = (t - 1) * pas;
    for (let i = 0; i < N; i++) re[i] = d + i >= 0 && d + i < x.length ? x[d + i] * fen[i] : 0;
    im.fill(0);
  };

  // 1. Empreinte du bruit, prise dans les passages les plus calmes (souffles, silences).
  let energies: [number, number][] = [];
  for (let t = 1; t < trames - 2; t++) {
    let e = 0;
    for (let i = (t - 1) * pas, f = Math.min(x.length, i + N); i < f; i += 2) e += x[i] * x[i];
    energies.push([e, t]);
  }
  energies.sort((a, b) => a[0] - b[0]);
  // Quelques zéros parfaits = micro qui démarre : ignorés. Beaucoup = prise
  // déjà sans bruit : ils servent d'empreinte, et rien n'est retiré.
  const nuls = energies.findIndex((e) => e[0] > 1e-9);
  if (nuls < 0) return x.slice();
  if (nuls < energies.length * 0.05) energies = energies.slice(nuls);
  let calmes = energies.slice(0, Math.max(1, Math.floor(energies.length * 0.1)));
  // Avec le détecteur, l'empreinte vient de tous les passages sans voix.
  const sansVoix = porte ? energies.filter(([, t]) => (porte[Math.min(porte.length - 1, Math.floor((t * pas) / PAS_V))] ?? 1) < 0.02) : [];
  const sur = sansVoix.length > 20;
  if (sur) calmes = sansVoix;
  const bruit = new Float32Array(M);
  const saut = Math.max(1, Math.floor(calmes.length / 300));
  let n = 0;
  for (let k = 0; k < calmes.length; k += saut, n++) {
    charger(calmes[k][1]); fft(re, im);
    for (let b = 0; b < M; b++) bruit[b] += re[b] * re[b] + im[b] * im[b];
  }
  // Prise sans aucune pause : ce « calme » contient de la voix, on se méfie.
  const fort = quantile(energies.map((e) => e[0]), 0.9);
  const ecart = calmes[calmes.length >> 1][0] / fort;
  const confiance = sur ? 1 : Math.min(1, (0.03 / ecart) ** 2);
  for (let b = 0; b < M; b++) bruit[b] = (bruit[b] / n) * confiance * (1.2 + 1.8 * o.bruit) + 1e-12;

  // 2. Filtre spectral : bruit puis sifflantes.
  const out = new Float32Array(x.length);
  const gain = new Float32Array(M), lisse = new Float32Array(M), avant = new Float32Array(M);
  const plancher = o.bruit > 0 && !debruite ? 10 ** (-(6 + 22 * o.bruit) / 20) : 1;
  // Pendant les mots, la voix masque déjà le bruit : filtrer moins garde les
  // consonnes et les aigus. Le silence, lui, est vidé à fond.
  const plancherVoix = o.bruit > 0 ? 10 ** (-(4 + 11 * o.bruit) / 20) : 1;
  const douceur = (1.2 + 1.8 * o.bruit) / (1 + 0.6 * o.bruit);
  const bin = (f: number) => Math.min(M - 1, Math.round((f * N) / sr));
  const b500 = bin(500), b4k = bin(4000), b5k = bin(5000), b11k = bin(11000);
  let gs = 1;
  const rt = o.piece ? dureeEcho(x, sr, porte) : 0;
  const RETARD = Math.max(1, Math.round((0.045 * sr) / pas));
  const chute = rt ? 10 ** ((-6 * RETARD * pas) / sr / rt) * (o.piece ?? 0) * 1.6 : 0;
  const passe = Array.from({ length: RETARD }, () => new Float32Array(M));
  for (let t = 0; t < trames; t++) {
    charger(t); fft(re, im);
    let medium = 1e-9, haut = 0;
    const parle = porte ? porte[Math.min(porte.length - 1, Math.max(0, Math.floor((t * pas) / PAS_V)))] ?? 0 : 0;
    const sol = plancher + (plancherVoix - plancher) * parle, sens = 1 + (douceur - 1) * parle;
    for (let b = 0; b < M; b++) {
      const p = re[b] * re[b] + im[b] * im[b];
      if (plancher < 1) {
        const post = (p / bruit[b]) * sens;
        // Estimation amortie dans le temps : évite le « bruit musical » (gazouillis).
        const xi = 0.9 * avant[b] + 0.1 * Math.max(0, post - 1);
        const g = Math.max(sol, Math.max(xi, (post - 4) * 0.5) / (1 + Math.max(xi, (post - 4) * 0.5)));
        avant[b] = g * g * post;
        gain[b] = g;
      } else gain[b] = 1;
      if (chute) {
        // L'écho tardif est l'énergie d'il y a 45 ms, affaiblie par la pièce.
        const q = passe[t % RETARD];
        const tard = q[b] * chute;
        q[b] = Math.max(p, q[b] * 0.5);
        gain[b] *= Math.sqrt(Math.max(0.06, 1 - tard / (p + 1e-12)));
      }
      if (b >= b500 && b < b4k) medium += p * gain[b] ** 2;
      else if (b >= b5k && b < b11k) haut += p * gain[b] ** 2;
    }
    const exces = haut / medium / 0.35;
    const but = exces > 1 ? Math.max(0.25, exces ** (-0.5 * o.sifflantes)) : 1;
    gs += (but - gs) * (but < gs ? 0.9 : 0.4);
    for (let b = 0; b < M; b++) {
      lisse[b] = (gain[Math.max(0, b - 1)] + 2 * gain[b] + gain[Math.min(M - 1, b + 1)]) / 4;
      if (b >= b5k - 4) lisse[b] *= b < b5k ? 1 + ((gs - 1) * (b - b5k + 4)) / 4 : gs;
    }
    for (let b = 0; b < N; b++) { const g = lisse[b < M ? b : N - b]; re[b] *= g; im[b] *= g; }
    fft(im, re);
    const d = (t - 1) * pas;
    for (let i = Math.max(0, -d); i < N && d + i < out.length; i++) out[d + i] += (re[i] * fen[i]) / N;
  }

  if (o.timbre || o.nettete) equilibrer(out, sr, o.timbre ?? 0, porte, o.nettete);
  if (o.nettete) { aviver(out, sr, o.nettete, porte); adoucir(out, sr, porte); }
  if (o.niveau) egaliser(out, sr, porte);
  if (porte) {
    // Le modèle a déjà baissé le bruit : on ferme moins fort, pour ne pas manger les débuts de mots.
    const sol = debruite ? 1 - 0.9 * o.bruit : (1 - o.bruit) ** 4;
    for (let i = 0; i < out.length; i++) {
      const p = i / PAS_V, a = Math.min(porte.length - 1, Math.floor(p)), b = Math.min(porte.length - 1, a + 1);
      out[i] *= sol + (1 - sol) * (porte[a] + (porte[b] - porte[a]) * (p - a));
    }
  }
  let pic = 0;
  for (const v of out) pic = Math.max(pic, Math.abs(v));
  if (pic > 0.97) for (let i = 0; i < out.length; i++) out[i] *= 0.97 / pic;
  return out;
}

/** Remonte les phrases faibles et calme les fortes, sans toucher aux silences. */
function egaliser(x: Float32Array, sr: number, porte: Float32Array | null) {
  const pas = Math.round(sr * 0.01), n = Math.ceil(x.length / pas);
  const e = new Float32Array(n);
  for (let t = 0; t < n; t++) {
    let s = 0;
    for (let i = t * pas; i < Math.min(x.length, (t + 1) * pas); i++) s += x[i] * x[i];
    e[t] = s / pas;
  }
  const seuil = Math.max(1e-6, quantile([...e].sort((a, b) => a - b), 0.9) * 0.001);
  // Le détecteur et l'enveloppe ont tous deux un pas de 10 ms en 48 kHz.
  if (porte) for (let t = 0; t < n; t++) if ((porte[t] ?? 0) < 0.5) e[t] = 0;
  const gains = new Float32Array(n).fill(NaN);
  for (let t = 0; t < n; t++) {
    if (e[t] < seuil) continue;
    let s = 0, k = 0;
    for (let j = Math.max(0, t - 30); j <= Math.min(n - 1, t + 30); j++) if (e[j] >= seuil) { s += e[j]; k++; }
    gains[t] = Math.max(0.3, Math.min(8, 0.11 / Math.sqrt(s / k)));
  }
  // Dans les silences, on garde le gain voisin pour ne pas remonter le souffle.
  let g = gains.find((v) => !Number.isNaN(v)) ?? 1;
  for (let t = 0; t < n; t++) { const but = Number.isNaN(gains[t]) ? g : gains[t]; g += (but - g) * 0.12; gains[t] = g; }
  for (let i = 0; i < x.length; i++) {
    const p = i / pas, a = Math.min(n - 1, Math.floor(p)), b = Math.min(n - 1, a + 1);
    x[i] *= gains[a] + (gains[b] - gains[a]) * (p - a);
  }
}

/** Durée de l'écho (RT60) lue sur les fins de mots ; 0 si la pièce est mate. */
export function dureeEcho(x: Float32Array, sr: number, porte: Float32Array | null): number {
  const pas = Math.round(sr * 0.01), n = Math.floor(x.length / pas);
  const db = new Float32Array(n);
  for (let t = 0; t < n; t++) { let s = 1e-12; for (let i = t * pas; i < (t + 1) * pas; i++) s += x[i] * x[i]; db[t] = 10 * Math.log10(s / pas); }
  const tri = [...db].sort((a, b) => a - b);
  const sol = quantile(tri, 0.05), fort = quantile(tri, 0.95);
  const pentes: number[] = [];
  for (let t = 1; t < n - 1; t++) {
    if (db[t] < fort - 15 || db[t] < db[t - 1]) continue;
    // Descente libre : de -5 à -20 dB sous le sommet, sans remontée, loin du souffle.
    let a = -1, u = t + 1, min = db[t];
    for (; u < n && db[u] < min + 1.5; u++) {
      min = Math.min(min, db[u]);
      if (a < 0 && db[u] < db[t] - 5) a = u;
      if (db[u] < db[t] - 20 || db[u] < sol + 6) break;
    }
    if (a > 0 && u < n && u - a >= 3 && db[a] - db[u] > 7) pentes.push((db[a] - db[u]) / ((u - a) * 0.01));
  }
  if (pentes.length < 4) return 0;
  pentes.sort((a, b) => a - b);
  const rt = 60 / quantile(pentes, 0.5);
  return rt < 0.28 || (porte && !porte.some((v) => v > 0.5)) ? 0 : Math.min(1.2, rt);
}

// Spectre moyen d'une voix captée de près, en tiers d'octave (Byrne et al., 1994).
const TIERS = [100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000];
const VOIX = [54.4, 57.7, 56.8, 60.2, 60.3, 59, 62.1, 62.1, 60.5, 56.8, 53.7, 53, 52, 48.7, 48.1, 46.8, 45.6, 44.5, 44.3, 43.7, 43.4, 41.3, 40.7];

// Ce qu'un mix de rap ajoute à une voix naturelle : bas-médiums allégés,
// attaque des mots et brillance. En dB, à netteté maximale.
const NET = [0, 0, 0, -3, -5, -5, -4, -3, -2, -1, 0, 1, 2, 3.5, 5, 6, 6, 6, 6, 7, 8, 8, 8];

/** Corrections en dB par tiers d'octave, bornées et lissées. */
export function courbeTimbre(x: Float32Array, sr: number, force: number, porte: Float32Array | null, nettete = 0): Float32Array {
  const N = 2048, fft = creerFFT(N), re = new Float32Array(N), im = new Float32Array(N), P = new Float64Array(N / 2);
  const cadres: number[] = [], e: number[] = [];
  for (let d = 0; d + N < x.length; d += N) { let s = 0; for (let i = d; i < d + N; i += 2) s += x[i] * x[i]; cadres.push(d); e.push(s); }
  const seuil = Math.max(1e-6, ...e) * 0.01;
  let nb = 0;
  cadres.forEach((d, k) => {
    if (e[k] < seuil || (porte && (porte[Math.floor((d + N / 2) / PAS_V)] ?? 0) < 0.5)) return;
    for (let i = 0; i < N; i++) { re[i] = x[d + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)); im[i] = 0; }
    fft(re, im);
    for (let b = 0; b < N / 2; b++) P[b] += re[b] ** 2 + im[b] ** 2;
    nb++;
  });
  const c = new Float32Array(TIERS.length);
  if (nb < 15) return c; // trop court pour juger un timbre
  const niv = TIERS.map((f) => {
    const a = Math.max(1, Math.floor((f * 0.89 * N) / sr)), b = Math.min(N / 2 - 1, Math.max(a + 1, Math.ceil((f * 1.12 * N) / sr)));
    let s = 0;
    for (let i = a; i < b; i++) s += P[i];
    return 10 * Math.log10((s / (b - a)) * f * 0.23 + 1e-12);
  });
  const moy = (v: number[]) => v.slice(3, 18).reduce((a, b) => a + b, 0) / 15;
  const m1 = moy(niv), m2 = moy(VOIX);
  const brut = niv.map((v, i) => VOIX[i] - m2 - (v - m1));
  for (let i = 0; i < c.length; i++) {
    // Un tiers d'octave isolé, c'est une note chantée ; on ne corrige que la tendance.
    let s = 0, p = 0;
    for (let j = Math.max(0, i - 3); j <= Math.min(c.length - 1, i + 3); j++) { const w = 4 - Math.abs(i - j); s += brut[j] * w; p += w; }
    // Plus de 25 dB de manque : le micro ne capte rien là, monter n'amènerait que du souffle.
    c[i] = brut[i] > 25 ? 0 : Math.max(-6, Math.min(TIERS[i] < 200 ? 3 : 6, (s / p) * force)) + NET[i] * nettete;
  }
  return c;
}

function passeHaut(x: Float32Array, sr: number, f: number, fois = 1) {
  const w = (2 * Math.PI * f) / sr, c = Math.cos(w), al = Math.sin(w) / 1.414, a0 = 1 + al;
  const b0 = (1 + c) / 2 / a0, a1 = (-2 * c) / a0, a2 = (1 - al) / a0, y = x.slice();
  for (let k = 0; k < fois; k++) {
    let z1 = 0, z2 = 0;
    for (let i = 0; i < y.length; i++) { const v = y[i], o = b0 * v + z1; z1 = -2 * b0 * v - a1 * o + z2; z2 = b0 * v - a2 * o; y[i] = o; }
  }
  return y;
}
const parleA = (porte: Float32Array | null, i: number) => (porte ? porte[Math.min(porte.length - 1, Math.floor(i / PAS_V))] ?? 0 : 1);
function efficace(x: Float32Array, porte: Float32Array | null) {
  let s = 1e-12, n = 1;
  for (let i = 0; i < x.length; i += 2) if (parleA(porte, i) > 0.5) { s += x[i] * x[i]; n++; }
  return Math.sqrt(s / n);
}

/** Recrée des aigus à partir des médiums quand le micro n'en a pas capté
 *  (Bluetooth, mode appel, micro bouché). Ne fait rien sur une voix déjà claire. */
function aviver(x: Float32Array, sr: number, force: number, porte: Float32Array | null) {
  const tout = efficace(x, porte), haut = efficace(passeHaut(x, sr, 5000, 2), porte);
  const manque = tout * 0.16 * force - haut; // aigus d'une voix claire : environ -16 dB
  if (manque <= 0 || tout < 1e-5) return;
  const src = passeHaut(x, sr, 1800, 2), ref = efficace(src, porte) * 2;
  for (let i = 0; i < src.length; i++) { const v = src[i] / ref; src[i] = Math.abs(v) + 0.6 * Math.tanh(2 * v); }
  const cree = passeHaut(src, sr, 4500, 3), k = (manque * (haut < tout * 0.01 ? 0.6 : 1)) / efficace(cree, porte); // rien capté : on reste discret
  for (let i = 0; i < x.length; i++) x[i] += cree[i] * k;
}

/** Dernier garde-fou : les « s » que la brillance a réveillés sont retenus. */
function adoucir(x: Float32Array, sr: number, porte: Float32Array | null) {
  const h = passeHaut(x, sr, 5500), seuil = efficace(h, porte) * 1.8, ka = Math.exp(-1 / (0.001 * sr)), kr = Math.exp(-1 / (0.04 * sr));
  let e = 0;
  for (let i = 0; i < x.length; i++) {
    const a = Math.abs(h[i]) * 1.4;
    e = a + (e - a) * (a > e ? ka : kr);
    if (e > seuil) x[i] += h[i] * ((seuil / e) ** 0.6 - 1);
  }
}

function equilibrer(x: Float32Array, sr: number, force: number, porte: Float32Array | null, nettete = 0) {
  const c = courbeTimbre(x, sr, force, porte, nettete);
  if (!c.some((v) => Math.abs(v) > 0.3)) return;
  // Filtre à phase linéaire, appliqué par blocs.
  const N = 2048, L = 1024, fft = creerFFT(N);
  const g = (f: number) => {
    if (f <= TIERS[0]) return c[0];
    for (let i = 1; i < TIERS.length; i++) if (f < TIERS[i]) return c[i - 1] + ((c[i] - c[i - 1]) * Math.log(f / TIERS[i - 1])) / Math.log(TIERS[i] / TIERS[i - 1]);
    return c[c.length - 1];
  };
  const hr = new Float32Array(N), hi = new Float32Array(N);
  for (let b = 0; b <= N / 2; b++) hr[b] = hr[(N - b) % N] = 10 ** (g((b * sr) / N) / 20);
  fft(hi, hr);
  const H = new Float32Array(N), Hi = new Float32Array(N);
  for (let i = 0; i < L; i++) H[i] = (hr[(i - L / 2 + N) % N] / N) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / L));
  fft(H, Hi);
  const src = x.slice(), re = new Float32Array(N), im = new Float32Array(N);
  x.fill(0);
  for (let d = 0; d < src.length; d += L) {
    re.fill(0); im.fill(0);
    re.set(src.subarray(d, d + L));
    fft(re, im);
    for (let b = 0; b < N; b++) { const r = re[b] * H[b] - im[b] * Hi[b]; im[b] = re[b] * Hi[b] + im[b] * H[b]; re[b] = r; }
    fft(im, re);
    for (let i = 0; i < N; i++) { const k = d + i - L / 2; if (k >= 0 && k < x.length) x[k] += re[i] / N; }
  }
}
