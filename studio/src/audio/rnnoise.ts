// RNNoise (Xiph, compilé par Jitsi) : petit réseau de neurones qui sépare la
// voix du reste. Travaille en 48 kHz, par trames de 10 ms.

const F = 480;
export type Voix = { y: Float32Array; vad: Float32Array };
type Exports = { c: WebAssembly.Memory; d(): void; f(m: number): number; g(n: number): number; h(s: number): void; i(p: number): void; j(s: number, out: number, inp: number): number };

export async function chargerRnnoise(octets: BufferSource): Promise<(x: Float32Array) => Voix> {
  let mem: WebAssembly.Memory;
  const { instance } = await WebAssembly.instantiate(octets, {
    a: {
      a: (taille: number) => { try { mem.grow(Math.ceil((taille - mem.buffer.byteLength) / 65536)); return 1; } catch { return 0; } },
      b: (d: number, s: number, n: number) => { new Uint8Array(mem.buffer).copyWithin(d, s, s + n); },
    },
  });
  const w = instance.exports as unknown as Exports;
  mem = w.c;
  w.d();
  return (x) => {
    const etat = w.f(0), p = w.g(F * 4);
    const n = Math.ceil(x.length / F);
    const y = new Float32Array(x.length), vad = new Float32Array(n);
    // Le modèle rend chaque trame avec une trame de retard : on la recale.
    for (let t = 0; t <= n; t++) {
      const h = new Float32Array(mem.buffer, p, F);
      for (let i = 0; i < F; i++) h[i] = (x[t * F + i] ?? 0) * 32768;
      const v = w.j(etat, p, p);
      if (!t) continue;
      const r = new Float32Array(mem.buffer, p, F), d = (t - 1) * F;
      vad[t - 1] = v;
      for (let i = 0; i < F && d + i < y.length; i++) y[d + i] = r[i] / 32768;
    }
    w.i(p);
    w.h(etat);
    return { y, vad };
  };
}
