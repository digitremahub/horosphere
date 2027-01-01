import test from 'node:test';
import assert from 'node:assert/strict';
import { diagnostic, enTexte } from '../src/audio/diagnostic.ts';

const SR = 48000;
let g = 5;
const alea = () => { g = (Math.imul(g, 1103515245) + 12345) & 0x7fffffff; return g / 0x3fffffff - 1; };
/** Bruit large découpé en syllabes, avec ou sans aigus. */
const prise = (coupe: number, fond = 0.0005) => {
  const x = Float32Array.from({ length: SR * 5 }, () => 0.3 * alea());
  for (let p = 0; coupe && p < 8; p++) { let l = 0; const k = 1 - Math.exp((-2 * Math.PI * coupe) / SR); for (let i = 0; i < x.length; i++) x[i] = l += k * (x[i] - l); }
  return x.map((v, i) => ((i / SR) % 0.5 < 0.3 ? v : 0) + fond * alea());
};
test('un micro en qualité appel se voit au premier coup d’œil', () => {
  const large = diagnostic(prise(0), SR)!, appel = diagnostic(prise(1500, 0.00001), SR)!;
  assert.ok(large.coupure > 20000 && appel.coupure < 10000, `${large.coupure} / ${appel.coupure}`);
});
test('le bruit de fond et la saturation sont comptés', () => {
  assert.ok(diagnostic(prise(0, 0.05), SR)!.bruit > diagnostic(prise(0), SR)!.bruit + 20);
  assert.ok(diagnostic(prise(0).map((v) => Math.max(-1, Math.min(1, v * 6))), SR)!.satures > 100);
  assert.equal(diagnostic(new Float32Array(SR), SR), null);
});
test('le texte reste court', () => {
  assert.ok(enTexte('Voix 1', diagnostic(prise(0), SR)!, []).length < 450);
});
