// AutoPitch : détection YIN puis resynthèse TD-PSOLA. PSOLA déplace la hauteur
// sans toucher aux formants : la voix reste celle de l'artiste.
// Aucune dépendance au navigateur — tourne dans un worker et dans les tests.

export type Gamme = 'mineure' | 'majeure' | 'chromatique';
export type PitchOptions = { tonique: number; gamme: Gamme; force: number; vitesse: number; /** Demi-tons : hauteur, et timbre (formants) sans changer la note. */ transpose?: number; formant?: number };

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
    // Une note déjà tenue est gardée plus longtemps : sinon la correction
    // s'allume et s'éteint au milieu d'une syllabe.
    const tenue = t > 0 && f0[t - 1] > 0;
    const seuil = tenue ? 0.35 : 0.18;
    for (let lag = lagMin; lag <= lagMax; lag++) {
      if (cmnd[lag] >= seuil) continue;
      if (tenue && cmnd[lag] >= 0.18 && Math.abs(Math.log2(rate / lag / f0[t - 1])) > 0.25) continue;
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
  // Petits trous comblés, éclats trop courts pour être une note écartés.
  for (let i = 1; i < n; i++) {
    if (out[i] || !out[i - 1]) continue;
    let j = i;
    while (j < n && !out[j]) j++;
    if (j < n && j - i <= 3 && Math.abs(Math.log2(out[j] / out[i - 1])) < 0.25) for (let k = i; k < j; k++) out[k] = out[i - 1] + ((out[j] - out[i - 1]) * (k - i + 1)) / (j - i + 1);
  }
  for (let i = 0; i < n; ) {
    let j = i;
    while (j < n && out[j]) j++;
    if (j - i < 5) out.fill(0, i, j);
    i = j + 1;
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
    ratios[i] = 2 ** (((glisse - midi) * o.force + (o.transpose ?? 0)) / 12);
  }

  const trame = (ech: number) => Math.min(f0.length - 1, Math.max(0, Math.round(ech / (sr * PAS))));
  const out = x.slice(), timbre = 2 ** ((o.formant ?? 0) / 12);
  // Chaque passage voisé est resynthétisé à part, entre son début et sa fin.
  // Consonnes, souffles et silences restent l'enregistrement d'origine, intact.
  for (let t = 0; t < f0.length; ) {
    if (!f0[t]) { t++; continue; }
    let u = t;
    let utile = timbre !== 1;
    while (u < f0.length && f0[u]) { utile ||= Math.abs(ratios[u] - 1) > 1e-4; u++; }
    if (utile) voiser(x, out, Math.max(0, Math.round((t - 0.5) * PAS * sr)), Math.min(x.length, Math.round((u - 0.5) * PAS * sr)), sr, (e) => f0[trame(e)] || f0[t], (e) => ratios[trame(e)], timbre);
    t = u;
  }
  return out;
}

// Décalage fractionnaire : arrondir les grains à l'échantillon brouille les aigus.
const PHASES = 64, DEMI = 8;
const sinc = Array.from({ length: PHASES }, (_, p) => {
  const c = new Float32Array(2 * DEMI);
  let s = 0;
  for (let i = 0; i < 2 * DEMI; i++) {
    const d = i - DEMI + 1 - p / PHASES;
    c[i] = (d ? Math.sin(Math.PI * d) / (Math.PI * d) : 1) * (0.5 + 0.5 * Math.cos((Math.PI * d) / (DEMI + 1)));
    s += c[i];
  }
  return c.map((v) => v / s);
});

function voiser(x: Float32Array, out: Float32Array, a: number, b: number, sr: number, f: (e: number) => number, ratio: (e: number) => number, timbre: number) {
  // 1. Une marque par période. La période exacte vient de la ressemblance
  //    avec la période précédente, plus stable que le repérage des pics.
  const p0 = sr / f(a);
  let pos = a;
  for (let i = a; i < Math.min(b, a + p0); i++) if (Math.abs(x[i]) > Math.abs(x[pos])) pos = i;
  const marques = [pos];
  while (true) {
    const p = sr / f(pos), demi = Math.round(p / 2), jeu = Math.round(p * 0.12);
    let mieux = Math.round(p), score = -Infinity;
    for (let l = Math.round(p) - jeu; l <= Math.round(p) + jeu; l++) {
      if (pos - demi < 0 || pos + l + demi >= x.length) break;
      let xy = 0, yy = 1e-12;
      for (let i = -demi; i < demi; i += 2) { const v = x[pos + l + i]; xy += x[pos + i] * v; yy += v * v; }
      const c = xy / Math.sqrt(yy);
      if (c > score) { score = c; mieux = l; }
    }
    if (pos + mieux >= b) break;
    marques.push((pos += mieux));
  }
  if (marques.length < 4) return;

  // 2. Grains de deux périodes, reposés à l'écart voulu. La fenêtre suit les
  //    marques voisines : sans correction, la somme redonne exactement l'original.
  const n = marques.length, debut = marques[0], fin = marques[n - 1];
  const som = new Float32Array(fin - debut + 1), poids = new Float32Array(fin - debut + 1);
  let k = 0;
  for (let ts = debut; ts <= fin + 0.5; ) {
    while (k + 1 < n && Math.abs(marques[k + 1] - ts) <= Math.abs(marques[k] - ts)) k++;
    const g = marques[k] - (marques[k - 1] ?? marques[k] - (marques[1] - marques[0]));
    const d = (marques[k + 1] ?? marques[k] + (fin - marques[n - 2])) - marques[k];
    let ent = Math.floor(ts), ph = Math.round((ts - ent) * PHASES);
    if (ph === PHASES) { ent++; ph = 0; }
    const h = sinc[PHASES - ph] ?? null;
    for (let i = -g + 1; i < d; i++) {
      const dst = ent + i - debut;
      if (dst < 0 || dst >= som.length) continue;
      const e = i - ph / PHASES;
      const w = 0.5 + 0.5 * Math.cos((Math.PI * e) / (e < 0 ? g : d));
      const c = marques[k] + i;
      let v = 0;
      // Retarder de ph revient à lire à c - ph, soit (c - 1) + (1 - ph).
      if (timbre !== 1) {
        // Lire le grain plus vite ou plus lentement déplace les formants, pas la note.
        const p = marques[k] + e * timbre, q = Math.floor(p), s = sinc[Math.min(PHASES - 1, Math.round((p - q) * PHASES))];
        for (let j = 0; j < 2 * DEMI; j++) v += s[j] * (x[q + j - DEMI + 1] ?? 0);
      } else if (h) for (let j = 0; j < 2 * DEMI; j++) v += h[j] * (x[c - 1 + j - DEMI + 1] ?? 0);
      else v = x[c] ?? 0;
      som[dst] += v * w;
      poids[dst] += w;
    }
    ts += (k + 1 < n ? d : g) / ratio(ts);
  }
  // 3. Raccord de quelques ms avec l'original aux deux bouts.
  const fondu = Math.min(Math.round(sr * 0.004), som.length >> 2);
  for (let i = 0; i < som.length; i++) {
    const m = Math.min(1, i / fondu, (som.length - 1 - i) / fondu);
    const v = poids[i] > 1e-3 ? som[i] / Math.max(0.5, poids[i]) : x[debut + i];
    out[debut + i] = x[debut + i] * (1 - m) + v * m;
  }
}
