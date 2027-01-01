// Nettoyage de la voix avant AutoPitch et effets : bruit de fond, sifflantes,
// volume irrégulier. RNNoise dit où est la voix ; le filtre spectral retire le
// bruit sans changer le timbre ; les silences sont fermés. Tout se passe sur le téléphone, la prise brute est gardée.

import type { Voix } from './rnnoise.ts';

export type Propre = { actif: boolean; bruit: number; sifflantes: number; niveau: boolean };
export const PROPRE: Propre = { actif: true, bruit: 0.7, sifflantes: 0.5, niveau: true };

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

/** `voix` exige du 48 kHz. Sans lui, le bruit est estimé sur les passages calmes. */
export function nettoyer(x: Float32Array, sr: number, o: Propre, voix?: Voix): Float32Array {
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
  const plancher = o.bruit > 0 ? 10 ** (-(6 + 22 * o.bruit) / 20) : 1;
  const bin = (f: number) => Math.min(M - 1, Math.round((f * N) / sr));
  const b500 = bin(500), b4k = bin(4000), b5k = bin(5000), b11k = bin(11000);
  let gs = 1;
  for (let t = 0; t < trames; t++) {
    charger(t); fft(re, im);
    let medium = 1e-9, haut = 0;
    for (let b = 0; b < M; b++) {
      const p = re[b] * re[b] + im[b] * im[b];
      if (plancher < 1) {
        const post = p / bruit[b];
        // Estimation amortie dans le temps : évite le « bruit musical » (gazouillis).
        const xi = 0.9 * avant[b] + 0.1 * Math.max(0, post - 1);
        const g = Math.max(plancher, Math.max(xi, (post - 4) * 0.5) / (1 + Math.max(xi, (post - 4) * 0.5)));
        avant[b] = g * g * post;
        gain[b] = g;
      } else gain[b] = 1;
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

  if (o.niveau) egaliser(out, sr, porte);
  if (porte) {
    const sol = (1 - o.bruit) ** 4;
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
