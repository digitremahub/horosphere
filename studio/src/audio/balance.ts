import { creerFFT } from './nettoyage.ts';

// Réglage automatique d'une prise : la voix est placée devant l'instru, et
// l'instru lui laisse de la place dans les fréquences qui portent les mots.

export type Mesure = { lufs: number; presence: number };
export type Balance = { voix: number; instru: number; place: number | null };

/** Énergie (dB) de 1,5 à 5 kHz, sur les passages les plus présents. */
export function presence(g: Float32Array, d: Float32Array, sr: number): number {
  const N = 2048, fft = creerFFT(N), re = new Float32Array(N), im = new Float32Array(N), e: number[] = [];
  const pas = Math.max(N, Math.floor((g.length - N) / 800)), a = Math.ceil((1500 * N) / sr), b = Math.floor((5000 * N) / sr);
  for (let p = 0; p + N <= g.length; p += pas) {
    for (let i = 0; i < N; i++) { re[i] = (g[p + i] + d[p + i]) * 0.5 * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)); im[i] = 0; }
    fft(re, im);
    let s = 0;
    for (let k = a; k <= b; k++) s += re[k] * re[k] + im[k] * im[k];
    e.push(s);
  }
  e.sort((x, y) => y - x);
  const n = Math.max(1, Math.floor(e.length * 0.3));
  return 10 * Math.log10(e.slice(0, n).reduce((x, y) => x + y, 0) / n + 1e-12);
}

const lin = (db: number) => 10 ** (db / 20);
const DEVANT = 3, DERRIERE = -3;

/** `voix` : volume de la piste. `instru` : facteur sur le volume des instrus.
 *  `place` : creux dans l'instru, en dB, ou null pour ne pas y toucher. Une doublure passe derrière la voix
 *  principale, et seule la première voix a le droit de toucher à l'instru. */
export function doser(v: Mesure, i: Mesure, o: { double: boolean; premiere: boolean }): Balance {
  const manque = (o.double ? DERRIERE : DEVANT) + i.lufs - v.lufs;
  const monte = Math.max(o.double ? -9 : -3, Math.min(manque, 20 * Math.log10(1.5)));
  const baisse = o.premiere ? Math.max(0, Math.min(9, manque - monte)) : 0;
  const marge = v.presence + monte - (i.presence - baisse);
  const place = o.premiere ? Math.round(Math.max(0, Math.min(4, (8 - marge) * 0.5)) * 2) / 2 : null;
  const r = (x: number) => Math.round(x * 100) / 100;
  return { voix: r(lin(monte)), instru: r(lin(-baisse)), place };
}
