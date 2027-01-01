import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { chargerProfond, debruiter, dosage } from '../src/audio/profond.ts';

const SR = 48000;
// Voix de synthèse : 1 s de voyelle, 1 s de pause, trois fois.
const signal = (bruit: number) => {
  let g = 7;
  const alea = () => { g = (Math.imul(g, 1103515245) + 12345) & 0x7fffffff; return g / 0x3fffffff - 1; };
  return Float32Array.from({ length: SR * 6 }, (_, i) => {
    let v = 0;
    if (Math.floor(i / SR) % 2 === 0) for (let h = 1; h < 25; h++) v += Math.sin((2 * Math.PI * 140 * h * i) / SR) / h ** 1.2;
    return v * 0.08 + alea() * bruit;
  });
};
const porte = Float32Array.from({ length: 600 }, (_, t) => (Math.floor(t / 100) % 2 === 0 ? 1 : 0));

test('une prise propre est moins filtrée qu’une prise bruyante', () => {
  const propre = dosage(signal(0.0002), porte, 0.7), sale = dosage(signal(0.03), porte, 0.7);
  assert.ok(propre > 4 && propre < 8, String(propre));
  assert.ok(sale > 16 && sale < 19, String(sale));
  assert.equal(dosage(signal(0.03), new Float32Array(600), 0.7), 0);
});

test('le modèle baisse le bruit sans décaler la voix', async () => {
  const m = await chargerProfond(gunzipSync(readFileSync(new URL('../public/voix-profonde.bin', import.meta.url))));
  const x = signal(0.01), y = debruiter(m, x, porte, 18)!;
  assert.equal(y.length, x.length);
  const e = (s: Float32Array, a: number, b: number) => { let t = 0; for (let i = a * SR; i < b * SR; i++) t += s[i] ** 2; return 10 * Math.log10(t); };
  assert.ok(e(x, 1.4, 1.6) - e(y, 1.4, 1.6) > 12, 'pause');
  const accord = (d: number) => { let s = 0; for (let i = 110400; i < 134400; i++) s += x[i] * y[i + d]; return s; };
  assert.ok(accord(0) > accord(40) && accord(0) > accord(-40), 'calage');
  assert.equal(debruiter(m, x, porte, 18, 0), null);
});
