// DeepFilterNet3 (Hendrik Schröter, MIT ou Apache 2.0) : réseau de neurones qui
// retire le bruit d'une voix en 48 kHz. Le fichier contient le programme et le modèle.

type Exports = {
  memory: WebAssembly.Memory; __wbindgen_externrefs: WebAssembly.Table; __wbindgen_start(): void;
  __wbindgen_malloc_command_export(taille: number, align: number): number;
  df_create_default(limite: number): number; df_get_frame_length(etat: number): number;
  df_process_frame(etat: number, p: number, n: number): Float32Array; df_set_atten_lim(etat: number, db: number): void; df_free(etat: number): void;
};
const MARGE = 30; // trames de 10 ms gardées autour de la voix
/** Atténuation à demander, en dB. Une prise déjà propre perdrait à être trop filtrée. */
export function dosage(x: Float32Array, porte: Float32Array, bruit: number): number {
  let v = 0, nv = 0;
  const calmes: number[] = [];
  for (let t = 0; t < porte.length; t++) {
    let e = 0;
    for (let i = t * 480, f = Math.min(x.length, i + 480); i < f; i++) e += x[i] * x[i];
    if (porte[t] > 0.9) { v += e; nv++; } else if (porte[t] < 0.02 && e > 0) calmes.push(e);
  }
  if (!nv) return 0;
  // Sans pause pour mesurer le bruit, on prend un réglage moyen.
  const ecart = calmes.length > 15 ? 10 * Math.log10(v / nv / calmes.sort((a, b) => a - b)[calmes.length >> 1]) : 35;
  return (26 * bruit) * (1 - 0.65 * Math.max(0, Math.min(1, (ecart - 25) / 25)));
}

/** Ne fait passer dans le modèle que les passages chantés : deux à trois fois plus court sur un morceau entier. */
export function debruiter(modele: Profond, x: Float32Array, porte: Float32Array, limite: number, budget?: number): Float32Array | null {
  const zones: [number, number][] = [];
  for (let t = 0; t < porte.length; t++) if (porte[t] > 0.02) {
    const a = Math.max(0, t - MARGE) * 480, b = Math.min(x.length, (t + MARGE) * 480), z = zones.at(-1);
    if (z && a <= z[1]) z[1] = Math.max(z[1], b); else zones.push([a, b]);
  }
  const y = new Float32Array(x.length), sol = 10 ** (-limite / 20);
  for (let i = 0; i < x.length; i++) y[i] = x[i] * sol;
  if (!zones.length) return y;
  const suite = new Float32Array(zones.reduce((s, [a, b]) => s + b - a, 0));
  let p = 0;
  for (const [a, b] of zones) { suite.set(x.subarray(a, b), p); p += b - a; }
  const r = modele(suite, limite, budget);
  if (!r) return null;
  p = 0;
  for (const [a, b] of zones) { y.set(r.subarray(p, p + b - a), a); p += b - a; }
  return y;
}

/** Téléchargé une fois (12 Mo), puis gardé sur l'appareil. */
const FICHIER = '/voix-profonde.bin';
export async function fichierProfond(delai = 30000): Promise<Response> {
  const boite = await caches.open('cabine-modele').catch(() => null), la = await boite?.match(FICHIER);
  if (la) return la;
  const r = await fetch(FICHIER, { signal: AbortSignal.timeout(delai) });
  if (!r.ok) throw new Error(`modèle ${r.status}`);
  await boite?.put(FICHIER, r.clone()).catch(() => {});
  return r;
}
export const ouvrirProfond = async () => chargerProfond(await new Response((await fichierProfond()).body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());

// Retard propre au modèle : trois trames, rattrapées à la sortie.
const RETARD = 1440;
export type Profond = (x: Float32Array, limite: number, budget?: number) => Float32Array | null;

export async function chargerProfond(octets: BufferSource): Promise<Profond> {
  let w: Exports;
  const module = await WebAssembly.compile(octets);
  const tranche = (p: number, n: number) => new Float32Array(w.memory.buffer, p >>> 0, n);
  const roles: [string, (...a: number[]) => unknown][] = [
    ['throw', (p, n) => { throw new Error(new TextDecoder().decode(new Uint8Array(w.memory.buffer, p >>> 0, n))); }],
    ['getRandomValues', (p, n) => { crypto.getRandomValues(new Uint8Array(w.memory.buffer, p >>> 0, n)); }],
    ['new_from_slice', (p, n) => tranche(p, n).slice()],
    ['init_externref_table', () => {
      const t = w.__wbindgen_externrefs, d = t.grow(4);
      [[0, undefined], [d, undefined], [d + 1, null], [d + 2, true], [d + 3, false]].forEach(([i, v]) => t.set(i as number, v));
    }],
  ];
  const imports: WebAssembly.Imports = {};
  for (const i of WebAssembly.Module.imports(module)) {
    const f = roles.find(([n]) => i.name.includes(n))?.[1];
    if (!f) throw new Error(`Modèle de voix inattendu : ${i.name}`);
    (imports[i.module] ??= {})[i.name] = f;
  }
  w = (await WebAssembly.instantiate(module, imports)).exports as unknown as Exports;
  w.__wbindgen_start();
  /** `limite` : atténuation maximale en dB. Rend null si le calcul dépasserait `budget` ms. */
  return (x, limite, budget = Infinity) => {
    const etat = w.df_create_default(limite), L = w.df_get_frame_length(etat);
    try {
      const y = new Float32Array(x.length), trame = new Float32Array(L), debut = performance.now(), n = Math.ceil((x.length + RETARD) / L);
      for (let t = 0; t < n; t++) {
        const d = t * L;
        trame.fill(0);
        if (d < x.length) trame.set(x.subarray(d, d + L));
        const p = w.__wbindgen_malloc_command_export(L * 4, 4);
        tranche(p, L).set(trame);
        const r = w.df_process_frame(etat, p, L), vers = d - RETARD;
        if (vers >= 0) y.set(r.subarray(0, Math.max(0, Math.min(L, y.length - vers))), vers);
        // Téléphone lent : mieux vaut le nettoyage simple qu'une attente interminable.
        if (t === 200 && ((performance.now() - debut) / 200) * n > budget) return null;
      }
      return y;
    } finally { w.df_free(etat); }
  };
}
