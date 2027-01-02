import { muets } from '../src/audio/secours.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chargerRnnoise } from '../src/audio/rnnoise.ts';
import { presence } from '../src/audio/balance.ts';
import { PROPRE, courbeTimbre, dureeEcho, nettoyer } from '../src/audio/nettoyage.ts';

const SR = 48000;
let g = 42;
const alea = () => { g = (Math.imul(g, 1103515245) + 12345) & 0x7fffffff; return g / 0x3fffffff - 1; };
const db = (x: Float32Array, a: number, b: number) => {
  let s = 0; const i0 = Math.round(a * SR), i1 = Math.round(b * SR);
  for (let i = i0; i < i1; i++) s += x[i] * x[i];
  return 10 * Math.log10(s / (i1 - i0) + 1e-14);
};
// Phrases de 1 s séparées par 0,5 s de silence.
const parle = (t: number) => t % 1.5 < 1;
const voix = (i: number, a = 0.2) => { const t = i / SR; let s = 0; if (parle(t)) for (let h = 1; h <= 12; h++) s += (a / h) * Math.sin(2 * Math.PI * (140 + 12 * Math.sin(5 * t)) * h * t); return s; };
const seul = { ...PROPRE, sifflantes: 0, niveau: false, piece: 0, timbre: 0, nettete: 0 };

test('le souffle baisse nettement dans les silences, la voix reste intacte', () => {
  const pur = Float32Array.from({ length: SR * 6 }, (_, i) => voix(i));
  const sale = pur.map((v) => v + 0.012 * alea());
  const y = nettoyer(sale, SR, seul);
  const gainBruit = db(sale, 1.15, 1.4) - db(y, 1.15, 1.4);
  console.log(`souffle -${gainBruit.toFixed(1)} dB`);
  assert.ok(gainBruit > 14, `bruit -${gainBruit.toFixed(1)} dB`);
  assert.ok(Math.abs(db(y, 3.2, 3.8) - db(pur, 3.2, 3.8)) < 1);
  const err = (a: Float32Array) => db(a.map((v, i) => v - pur[i]), 3.1, 3.9);
  assert.ok(err(y) < err(sale) - 3, `erreur ${err(sale).toFixed(1)} → ${err(y).toFixed(1)}`);
});
test('une prise sans pause n’est pas prise pour du bruit', () => {
  const x = Float32Array.from({ length: SR * 3 }, (_, i) => 0.2 * Math.sin(i * 0.03) + 0.1 * Math.sin(i * 0.06));
  const y = nettoyer(x, SR, seul);
  assert.ok(Math.abs(db(y, 1, 2) - db(x, 1, 2)) < 1, `${db(y, 1, 2) - db(x, 1, 2)}`);
});
test('les sifflantes baissent, pas le reste', () => {
  const x = Float32Array.from({ length: SR * 6 }, (_, i) => voix(i));
  let p = 0;
  for (let i = Math.round(1.1 * SR); i < 1.3 * SR; i++) { const b = alea(); x[i] += 0.2 * (b - p); p = b; }
  const o = { ...seul, bruit: 0 };
  const y = nettoyer(x, SR, { ...o, sifflantes: 1 });
  assert.ok(db(x, 1.15, 1.25) - db(y, 1.15, 1.25) > 3, `${db(x, 1.15, 1.25) - db(y, 1.15, 1.25)}`);
  assert.ok(Math.abs(db(x, 3.2, 3.8) - db(y, 3.2, 3.8)) < 0.5);
});
test('les phrases faibles et fortes se rapprochent', () => {
  const x = Float32Array.from({ length: SR * 6 }, (_, i) => voix(i, i < SR * 3 ? 0.03 : 0.3));
  const y = nettoyer(x, SR, { ...seul, niveau: true });
  const ecart = (a: Float32Array) => db(a, 4.7, 5.3) - db(a, 1.7, 2.3);
  assert.ok(ecart(x) > 19 && ecart(y) < 6, `${ecart(x).toFixed(1)} → ${ecart(y).toFixed(1)}`);
});
test('silence et prises courtes', () => {
  for (const x of [new Float32Array(SR), new Float32Array(100)]) assert.ok(nettoyer(x, SR, PROPRE).every(Number.isFinite));
});
test('3 minutes se traitent vite', () => {
  const x = Float32Array.from({ length: SR * 180 }, (_, i) => voix(i) + 0.01 * alea());
  const t = performance.now(); nettoyer(x, SR, PROPRE);
  console.log(`3 min en ${Math.round(performance.now() - t)} ms`);
});

const bruitRue = (n: number) => { let l = 0; return Float32Array.from({ length: n }, (_, i) => { l += 0.1 * (alea() - l); return 0.25 * l * (0.5 + 0.5 * Math.sin((i / SR) * 1.7)) + (i % 31000 < 400 ? 0.05 * alea() : 0); }); };
test('bruit de rue changeant : silences vidés, voix gardée', () => {
  const pur = Float32Array.from({ length: SR * 6 }, (_, i) => voix(i));
  const sale = bruitRue(pur.length).map((b, i) => b + pur[i]);
  const vad = Float32Array.from({ length: 600 }, (_, t) => (parle(t / 100) ? 0.95 : 0.05));
  const y = nettoyer(sale, SR, seul, { y: pur, vad });
  const g = db(sale, 1.3, 1.45) - db(y, 1.3, 1.45);
  assert.ok(g > 30, `-${g.toFixed(1)} dB`);
  assert.ok(Math.abs(db(y, 3.1, 3.9) - db(pur, 3.1, 3.9)) < 1.5);
});
test('RNNoise se charge, sans décalage ni valeur folle', async () => {
  const sep = await chargerRnnoise(readFileSync('public/rnnoise.wasm'));
  const x = Float32Array.from({ length: SR * 3 + 77 }, (_, i) => voix(i) + 0.005 * alea());
  const { y, vad } = sep(x);
  assert.equal(y.length, x.length);
  assert.equal(vad.length, Math.ceil(x.length / 480));
  let best = [0, -Infinity];
  for (let d = -480; d <= 480; d += 4) { let c = 0; for (let i = SR * 0.3; i < SR * 0.9; i += 5) c += x[i] * y[i + d]; if (c > best[1]) best = [d, c]; }
  assert.ok(Math.abs(best[0]) <= 8, `décalage ${best[0]}`);
  assert.ok(y.every((v) => Math.abs(v) < 1.1));
  assert.equal(sep(new Float32Array(10)).y.length, 10);
});
test('une pièce mate n’est pas touchée, un timbre étouffé est rouvert', () => {
  const x = Float32Array.from({ length: SR * 6 }, (_, i) => voix(i) + 0.0005 * alea());
  assert.equal(dureeEcho(x, SR, null), 0);
  let l = 0;
  const sourd = x.map((v) => (l += 0.15 * (v - l)));
  const a = courbeTimbre(x, SR, 1, null), b = courbeTimbre(sourd, SR, 1, null);
  assert.ok(b[15] > a[15] - 0.01 && b.every((v) => Math.abs(v) <= 6), [...b].join());
});
test('la netteté avance les mots, sans gonfler les « s »', () => {
  const x = Float32Array.from({ length: SR * 6 }, (_, i) => voix(i) + 0.0005 * alea());
  let a = 0, b = 0;
  const sourd = x.map((v) => { a += 0.2 * (v - a); b += 0.2 * (a - b); return b; });
  // Énergie de 1,5 à 5 kHz, rapportée au niveau de la voix.
  const part = (y: Float32Array) => presence(y, y, SR) - 10 * Math.log10(y.reduce((m, v) => m + v * v, 0) / y.length);
  const sans = nettoyer(sourd, SR, { ...PROPRE, nettete: 0 }), avec = nettoyer(sourd, SR, { ...PROPRE, nettete: 0.5 });
  assert.ok(part(avec) > part(sans) + 2, `${part(sans)} → ${part(avec)}`);
  assert.ok(avec.every((v) => Math.abs(v) <= 0.971));
});
test('un micro décroché se reconnaît à son silence parfait', () => {
  const m = (v: number) => ({ data: [new Float32Array(8).fill(v)], start: 0 });
  assert.ok(muets([]));
  assert.ok(muets([m(0), m(0)]));
  assert.ok(!muets([m(0), m(0.00001)]));
});
