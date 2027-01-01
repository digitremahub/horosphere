import { lufs } from './mastering.ts';
import { creerFFT, dureeEcho } from './nettoyage.ts';

// Portrait chiffré d'une voix, en quelques lignes de texte : permet de comparer
// deux enregistrements sans s'envoyer de fichier.

const BORNES = [80, 160, 315, 630, 1250, 2500, 5000, 8000, 12000, 16000, 20000];

export function diagnostic(x: Float32Array, sr: number) {
  const N = 4096, M = N / 2, fft = creerFFT(N), fen = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  const cadres: { d: number; e: number }[] = [];
  let pic = 0, satures = 0;
  for (const v of x) { const a = Math.abs(v); if (a > pic) pic = a; if (a > 0.985) satures++; }
  for (let d = 0; d + N <= x.length; d += M) { let e = 0; for (let i = d; i < d + N; i++) e += x[i] * x[i]; if (e > 1e-10) cadres.push({ d, e: e / N }); }
  if (cadres.length < 10) return null;
  cadres.sort((a, b) => b.e - a.e);
  const spectre = (l: typeof cadres) => {
    const P = new Float64Array(M), re = new Float32Array(N), im = new Float32Array(N), s = Math.max(1, Math.floor(l.length / 400));
    let n = 0;
    for (let k = 0; k < l.length; k += s, n++) {
      for (let i = 0; i < N; i++) { re[i] = x[l[k].d + i] * fen[i]; im[i] = 0; }
      fft(re, im);
      for (let b = 0; b < M; b++) P[b] += re[b] ** 2 + im[b] ** 2;
    }
    return P.map((v) => v / n);
  };
  const voix = spectre(cadres.slice(0, Math.ceil(cadres.length * 0.4))), fond = spectre(cadres.slice(-Math.ceil(cadres.length * 0.1)));
  const bande = (P: Float64Array, a: number, b: number) => { let s = 1e-14; for (let k = Math.ceil((a * N) / sr); k < Math.min(M, (b * N) / sr); k++) s += P[k]; return 10 * Math.log10(s); };
  const total = bande(voix, 80, 20000);
  // Dernière tranche de 500 Hz encore à moins de 65 dB sous la voix.
  let coupure = 0;
  for (let f = 500; f + 500 <= sr / 2; f += 500) if (bande(voix, f, f + 500) > total - 65) coupure = f + 500;
  const fort = cadres[Math.floor(cadres.length * 0.2)].e, calme = cadres[Math.floor(cadres.length * 0.95)].e;
  return {
    duree: x.length / sr, sr, pic: 20 * Math.log10(pic + 1e-9), satures, volume: lufs(x, x, sr) - 3,
    bruit: 10 * Math.log10(calme / fort), coupure, echo: dureeEcho(x, sr, null),
    bandes: BORNES.slice(1).map((b, i) => ({ de: BORNES[i], a: b, voix: bande(voix, BORNES[i], b) - total, fond: bande(fond, BORNES[i], b) - total })),
  };
}

export function enTexte(nom: string, d: NonNullable<ReturnType<typeof diagnostic>>, plus: string[]) {
  const r = (v: number) => String(Math.round(v)), k = (f: number) => (f >= 1000 ? `${f / 1000}k` : String(f));
  return [
    `CABINE ${nom}`, ...plus,
    `${r(d.duree)} s, ${d.sr} Hz, aigus jusqu'à ${r(d.coupure)} Hz`,
    `volume ${d.volume.toFixed(1)} LUFS, pic ${d.pic.toFixed(1)} dB, saturés ${d.satures}`,
    `bruit ${r(d.bruit)} dB, écho ${d.echo.toFixed(2)} s`,
    `voix ${d.bandes.map((b) => `${k(b.a)}:${r(b.voix)}`).join(' ')}`,
    `fond ${d.bandes.map((b) => `${k(b.a)}:${r(b.fond)}`).join(' ')}`,
  ].join('\n');
}
