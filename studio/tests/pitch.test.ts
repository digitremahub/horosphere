import test from 'node:test';
import assert from 'node:assert/strict';
import { corriger, detecter, noteCible } from '../src/audio/pitch.ts';
import { PLANS, margePireCas } from '../src/lib/plans.ts';

const SR = 48000;
// Son proche d'une voix : harmoniques décroissantes.
function voix(f: (t: number) => number, duree = 1.5) {
  const x = new Float32Array(SR * duree);
  let ph = 0;
  for (let i = 0; i < x.length; i++) {
    ph += (2 * Math.PI * f(i / SR)) / SR;
    for (let h = 1; h <= 10; h++) x[i] += (0.3 / h) * Math.sin(h * ph);
  }
  return x;
}
const mediane = (a: Float32Array) => { const v = [...a].filter(Boolean).sort((p, q) => p - q); return v[v.length >> 1]; };
const cents = (a: number, b: number) => 1200 * Math.log2(a / b);
const LA = { tonique: 9, gamme: 'mineure' as const };

test('détecte la hauteur à 5 cents près sur toute la tessiture', () => {
  for (const f of [85, 110, 196, 233, 440, 600]) assert.ok(Math.abs(cents(mediane(detecter(voix(() => f), SR)), f)) < 5, `${f} Hz`);
});
test('ramène une note fausse dans la gamme', () => {
  for (const [faux, juste] of [[226, 220], [213, 220], [128.5, 130.81], [455, 440]]) {
    const y = corriger(voix(() => faux), SR, { ...LA, force: 1, vitesse: 0 });
    assert.ok(Math.abs(cents(mediane(detecter(y, SR)), juste)) < 8, `${faux} → ${mediane(detecter(y, SR))}`);
  }
});
test('force 0 ne change pas la hauteur, et le niveau reste stable', () => {
  const x = voix(() => 226);
  const y = corriger(x, SR, { ...LA, force: 0, vitesse: 0 });
  assert.ok(Math.abs(cents(mediane(detecter(y, SR)), 226)) < 5);
  const z = corriger(x, SR, { ...LA, force: 1, vitesse: 0 });
  const rms = (a: Float32Array) => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);
  assert.ok(Math.abs(20 * Math.log10(rms(z) / rms(x))) < 1);
});
test('silence et bruit ressortent sans NaN', () => {
  for (const x of [new Float32Array(SR), Float32Array.from({ length: SR }, () => Math.random() - 0.5), new Float32Array(10)]) {
    const y = corriger(x, SR, { ...LA, force: 1, vitesse: 0 });
    assert.equal(y.length, x.length);
    assert.ok(y.every(Number.isFinite));
  }
});
test('notes de la gamme', () => {
  assert.equal(noteCible(61.1, 9, 'mineure'), 62);
  assert.equal(noteCible(61.1, 9, 'chromatique'), 61);
});
test('chaque forfait payant garde au moins 40 % du HT même à quota épuisé', () => {
  for (const p of [PLANS.studio, PLANS.pro]) {
    const ht = p.prixCentimes / 120;
    assert.ok(margePireCas(p) / ht > 0.4, `${p.nom} ${margePireCas(p).toFixed(2)}`);
  }
});
test('transposer change la note, le timbre ne la change pas', () => {
  const x = voix(() => 220), base = { ...LA, force: 0, vitesse: 0 };
  for (const n of [-12, -5, 4, 12]) {
    const f = mediane(detecter(corriger(x, SR, { ...base, transpose: n }), SR));
    assert.ok(Math.abs(cents(f, 220 * 2 ** (n / 12))) < 12, `${n} : ${f}`);
  }
  for (const n of [-6, 5]) {
    const y = corriger(x, SR, { ...base, formant: n });
    assert.ok(Math.abs(cents(mediane(detecter(y, SR)), 220)) < 8 && y.every((v) => Math.abs(v) < 1.5), String(n));
  }
});
