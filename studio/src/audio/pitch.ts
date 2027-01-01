// AutoPitch : détection YIN puis resynthèse TD-PSOLA. PSOLA déplace la hauteur
// sans toucher aux formants : la voix reste celle de l'artiste.
// Aucune dépendance au navigateur — tourne dans un worker et dans les tests.

export type Gamme = 'mineure' | 'majeure' | 'chromatique';
export type PitchOptions = { tonique: number; gamme: Gamme; force: number; vitesse: number };

const DEGRES: Record<Gamme, number[]> = {
  mineure: [0, 2, 3, 5, 7, 8, 10],
  majeure: [0, 2, 4, 5, 7, 9, 11],
  chromatique: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
};

const F_MIN = 70;
const F_MAX = 800;
const PAS = 0.01;

export function noteCible(midi: number, tonique: number, gamme: Gamme): number {
  let best = Math.round(midi);
  let ecart = Infinity;
  for (let n = Math.floor(midi) - 2; n <= Math.ceil(midi) + 2; n++) {
    if (!DEGRES[gamme].includes((((n - tonique) % 12) + 12) % 12)) continue;
    const d = Math.abs(n - midi);
    if (d < ecart) { ecart = d; best = n; }
  }
  return best;
}

/** Fréquence fondamentale toutes les 10 ms ; 0 quand le son n'est pas voisé. */
export function detecter(x: Float32Array, sr: number): Float32Array {
  const dec = Math.max(1, Math.round(sr / 12000));
  const rate = sr / dec;
  const d = new Float32Array(Math.floor(x.length / dec));
  for (let i = 0; i < d.length; i++) {
    let s = 0;
    for (let j = 0; j < dec; j++) s += x[i * dec + j];
    d[i] = s / dec;
  }
  const lagMax = Math.floor(rate / F_MIN);
  const lagMin = Math.floor(rate / F_MAX);
  const W = Math.floor(rate * 0.025);
  const pas = rate * PAS;
  const n = Math.ceil(d.length / pas);
  const f0 = new Float32Array(n);
  const cmnd = new Float32Array(lagMax + 2);

  for (let t = 0; t < n; t++) {
    const debut = Math.round(t * pas - (W + lagMax) / 2);
    if (debut < 0 || debut + W + lagMax + 1 >= d.length) continue;
    let e = 0;
    for (let i = 0; i < W; i++) e += d[debut + i] ** 2;
    if (Math.sqrt(e / W) < 0.004) continue;
    let cumul = 0;
    cmnd[0] = 1;
    for (let lag = 1; lag <= lagMax + 1; lag++) {
      let diff = 0;
      for (let i = 0; i < W; i++) {
        const v = d[debut + i] - d[debut + i + lag];
        diff += v * v;
      }
      cumul += diff;
      cmnd[lag] = cumul > 0 ? (diff * lag) / cumul : 1;
    }
    for (let lag = lagMin; lag <= lagMax; lag++) {
      if (cmnd[lag] >= 0.15) continue;
      while (lag < lagMax && cmnd[lag + 1] < cmnd[lag]) lag++;
      const a = cmnd[lag - 1], b = cmnd[lag], c = cmnd[lag + 1];
      const den = a - 2 * b + c;
      f0[t] = rate / (lag + (den ? (0.5 * (a - c)) / den : 0));
      break;
    }
  }
  // Médiane sur 3 trames : supprime les sauts d'octave isolés.
  const out = f0.slice();
  for (let i = 1; i < n - 1; i++) {
    const a = f0[i - 1], b = f0[i], c = f0[i + 1];
    out[i] = Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));
  }
  return out;
}

export function corriger(x: Float32Array, sr: number, o: PitchOptions): Float32Array {
  const f0 = detecter(x, sr);
  const ratios = new Float32Array(f0.length).fill(1);
  const lissage = o.vitesse > 0 ? Math.exp((-PAS * 1000) / o.vitesse) : 0;
  let cible = 0;
  let glisse = 0;
  for (let i = 0; i < f0.length; i++) {
    if (!f0[i]) { cible = 0; continue; }
    const midi = 69 + 12 * Math.log2(f0[i] / 440);
    const proche = noteCible(midi, o.tonique, o.gamme);
    if (!cible) {
      cible = proche;
      // Départ depuis la note chantée : l'attaque reste naturelle si vitesse > 0.
      glisse = o.vitesse > 0 ? midi : proche;
    } else if (proche !== cible && Math.abs(midi - proche) + 0.2 < Math.abs(midi - cible)) {
      cible = proche; // hystérésis : évite de trembler entre deux notes
    }
    glisse = cible + (glisse - cible) * lissage;
    ratios[i] = 2 ** (((glisse - midi) * o.force) / 12);
  }

  const trame = (ech: number) => Math.min(f0.length - 1, Math.max(0, Math.round(ech / (sr * PAS))));
  const repos = Math.round(sr * PAS);

  // 1. Marques d'analyse, une par période, calées sur les pics.
  const marques: number[] = [];
  const periodes: number[] = [];
  let m = 0;
  while (m < x.length) {
    const f = f0[trame(m)];
    const p = f ? sr / f : repos;
    let pos = Math.round(m);
    if (f) {
      const r = Math.floor(p * (marques.length && periodes[periodes.length - 1] !== repos ? 0.15 : 0.5));
      let max = -Infinity;
      for (let i = Math.max(0, pos - r); i <= Math.min(x.length - 1, pos + r); i++) {
        if (x[i] > max) { max = x[i]; pos = i; }
      }
    }
    if (marques.length && pos <= marques[marques.length - 1]) pos = marques[marques.length - 1] + Math.ceil(p / 2);
    if (pos >= x.length) break;
    marques.push(pos);
    periodes.push(p);
    m = pos + p;
  }
  if (!marques.length) return x.slice();

  // 2. Resynthèse : mêmes grains, espacés selon la hauteur voulue.
  const out = new Float32Array(x.length);
  const poids = new Float32Array(x.length);
  let k = 0;
  let ts = marques[0];
  while (ts < x.length) {
    while (k + 1 < marques.length && Math.abs(marques[k + 1] - ts) <= Math.abs(marques[k] - ts)) k++;
    const centre = marques[k];
    const P = Math.max(2, Math.round(periodes[k]));
    const c = Math.round(ts);
    for (let i = -P + 1; i < P; i++) {
      const src = centre + i, dst = c + i;
      if (src < 0 || src >= x.length || dst < 0 || dst >= x.length) continue;
      const w = 0.5 + 0.5 * Math.cos((Math.PI * i) / P);
      out[dst] += x[src] * w;
      poids[dst] += w;
    }
    ts += periodes[k] / (f0[trame(ts)] ? ratios[trame(ts)] : 1);
  }
  for (let i = 0; i < out.length; i++) out[i] = poids[i] > 1e-3 ? out[i] / Math.max(0.5, poids[i]) : x[i];
  return out;
}
