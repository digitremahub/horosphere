import { creerFFT } from './nettoyage.ts';

/** Micro principal, sauf si l'autre est nettement plus fort (interface audio). */
export function meilleurCanal(morceaux: { data: Float32Array[] }[]): number {
  const e = [0, 0];
  for (const m of morceaux) m.data.forEach((d, c) => { for (let i = 0; i < d.length; i += 4) e[c] += d[i] * d[i]; });
  return e[1] > e[0] * 4 ? 1 : 0;
}

/** Vrai si rien ne dépasse 9 kHz alors que la voix est bien là. */
export function bandeEtroite(x: Float32Array, sr: number): boolean {
  if (sr < 22000) return true;
  const N = 1024, fft = creerFFT(N), re = new Float32Array(N), im = new Float32Array(N);
  const b = Math.ceil((9000 * N) / sr);
  let fort = 0, aigu = 0;
  for (let t = 0; t + N < x.length; t += N) {
    for (let i = 0; i < N; i++) { re[i] = x[t + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)); im[i] = 0; }
    fft(re, im);
    let p = 0, q = 0;
    for (let k = 1; k < N / 2; k++) { const e = re[k] ** 2 + im[k] ** 2; p += e; if (k >= b) q += e; }
    fort = Math.max(fort, p);
    aigu = Math.max(aigu, q);
  }
  return fort > 1 && aigu < fort * 10 ** -6.5;
}
