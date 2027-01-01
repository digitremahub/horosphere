import test from 'node:test';
import assert from 'node:assert/strict';
import { FINITION } from '../src/lib/presets.ts';
import { equilibre, lufs, marge, masteriser } from '../src/audio/mastering.ts';

const sr = 44100;
const sinus = (f: number, a: number, s = 4) => Float32Array.from({ length: sr * s }, (_, i) => a * Math.sin((2 * Math.PI * f * i) / sr));
/** Faux mix : basse, kick, bruit d'aigu, « voix ». */
function mix(s = 8, aigu = 0.02, niveau = 0.4) {
  let g = 7;
  return Float32Array.from({ length: sr * s }, (_, i) => {
    const t = i / sr, b = t % 0.5;
    g = (Math.imul(g, 1103515245) + 12345) & 0x7fffffff;
    return niveau * (0.3 * Math.sin(2 * Math.PI * 55 * t) + 0.9 * Math.exp(-b * 18) * Math.sin(2 * Math.PI * (60 * b + 4 * (1 - Math.exp(-b * 40))))
      + 0.12 * Math.sin(2 * Math.PI * 300 * t) + 0.08 * Math.sin(2 * Math.PI * 900 * t) + 0.05 * Math.sin(2 * Math.PI * 2500 * t) + aigu * (g / 0x3fffffff - 1));
  });
}
test('le volume perçu suit la norme (sinus 997 Hz)', () => {
  const x = sinus(997, 0.1); // -20 dBFS sur deux canaux = -20 LUFS
  assert.ok(Math.abs(lufs(x, x, sr) + 20) < 0.15, String(lufs(x, x, sr)));
});
test('chaque force atteint son volume sans jamais saturer', () => {
  const x = mix();
  for (const cible of [-14, -11, -9]) {
    const { g, d, bilan } = masteriser(x, x, sr, cible);
    const pic = g.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    assert.ok(pic <= 10 ** (-1 / 20), `pic ${pic}`);
    assert.ok(Math.abs(bilan.apres - lufs(g, d, sr)) < 0.01);
    assert.ok(bilan.apres < cible + 0.4 && (bilan.apres > cible - 0.5 || bilan.retenue > marge(cible) - 0.1), JSON.stringify(bilan));
  }
});
test('un mix sourd est éclairci, un mix criard est adouci', () => {
  const sourd = equilibre(mix(8, 0.004), mix(8, 0.004), sr), criard = equilibre(mix(8, 0.3), mix(8, 0.3), sr);
  assert.ok(sourd[5] > criard[5] && criard[5] < 0, `${sourd} / ${criard}`);
  for (const v of [...sourd, ...criard]) assert.ok(Math.abs(v) <= 3);
});
test('le silence est refusé, le mix d’origine reste intact', () => {
  assert.throws(() => masteriser(new Float32Array(sr), new Float32Array(sr), sr, -11));
  const x = mix(3), copie = x.slice();
  masteriser(x, x, sr, -11);
  assert.deepEqual(x, copie);
});
test('3 min restent rapides', () => {
  const x = mix(180), t = performance.now();
  masteriser(x, x, sr, -9);
  const ms = performance.now() - t;
  console.log(`master 3 min : ${Math.round(ms)} ms`);
  assert.ok(ms < 20000);
});
test('les retouches du master s’entendent, sans saturer', () => {
  const x = mix(6), y = x.map((v, i) => v + 0.05 * Math.sin((2 * Math.PI * 1700 * i) / sr));
  const cote = (r: { g: Float32Array; d: Float32Array }) => Math.sqrt(r.g.reduce((s, v, i) => s + (v - r.d[i]) ** 2, 0) / r.g.reduce((s, v, i) => s + (v + r.d[i]) ** 2, 0));
  const a = masteriser(x, y, sr, -14), mono = masteriser(x, y, sr, -14, { ...FINITION, largeur: 0 }), large = masteriser(x, y, sr, -14, { ...FINITION, largeur: 2 });
  assert.ok(cote(mono) < 1e-3 && cote(large) > cote(a) * 1.5, `${cote(mono)} ${cote(a)} ${cote(large)}`);
  for (const v of large.g) assert.ok(Math.abs(v) <= 0.9);
});
