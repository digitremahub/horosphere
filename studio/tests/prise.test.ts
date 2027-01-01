import test from 'node:test';
import assert from 'node:assert/strict';
import { bandeEtroite, meilleurCanal } from '../src/audio/prise.ts';
import { corriger } from '../src/audio/pitch.ts';

const SR = 48000;
let g = 9;
const alea = () => { g = (Math.imul(g, 1103515245) + 12345) & 0x7fffffff; return g / 0x3fffffff - 1; };
const voix = (max: number) => Float32Array.from({ length: SR * 2 }, (_, i) => { let s = 0; for (let h = 1; h * 150 < max; h++) s += Math.sin((2 * Math.PI * 150 * h * i) / SR + h * h) / h ** 1.3; return 0.15 * s; });

test('le mode appel (8 kHz de bande) est repéré, pas une vraie prise', () => {
  assert.equal(bandeEtroite(voix(7800), SR), true);
  assert.equal(bandeEtroite(voix(18000), SR), false);
  assert.equal(bandeEtroite(voix(7800).map((v) => v + 0.002 * alea()), SR), false); // souffle large = bande large
  assert.equal(bandeEtroite(new Float32Array(SR), SR), false);
});
test('choix du micro', () => {
  const a = new Float32Array(400).fill(0.1), z = new Float32Array(400);
  assert.equal(meilleurCanal([{ data: [a, a] }]), 0);
  assert.equal(meilleurCanal([{ data: [z, a] }]), 1);
  assert.equal(meilleurCanal([{ data: [a] }]), 0);
});
test('AutoPitch à 0 % ne touche pas au son', () => {
  const x = voix(12000).map((v, i) => (i % 24000 < 16000 ? v : 0.02 * alea()));
  assert.deepEqual(corriger(x, SR, { tonique: 9, gamme: 'mineure', force: 0, vitesse: 20 }), x);
});
test('AutoPitch laisse les consonnes intactes et corrige sans ajouter de bruit', () => {
  const son = (i: number) => { let s = 0; for (let h = 1; h < 40; h++) s += Math.sin((2 * Math.PI * 215 * h * i) / SR) / h; return 0.15 * s; };
  const x = Float32Array.from({ length: SR * 2 }, (_, i) => (i < SR ? son(i) : 0.1 * alea()));
  const y = corriger(x, SR, { tonique: 9, gamme: 'mineure', force: 1, vitesse: 0 });
  for (let i = SR * 1.1; i < SR * 1.9; i++) assert.equal(y[i], x[i]);
  const p = (f: number) => { let a = 0, b = 0; for (let i = 0; i < SR / 2; i++) { const w = 0.5 - 0.5 * Math.cos((4 * Math.PI * i) / SR), v = y[i + 12000] * w; a += v * Math.cos((2 * Math.PI * f * i) / SR); b += v * Math.sin((2 * Math.PI * f * i) / SR); } return 10 * Math.log10(a * a + b * b + 1e-9); };
  for (const h of [1, 5, 20]) assert.ok(p(220 * h) - p(220 * (h + 0.5)) > 40, `h${h} ${p(220 * h) - p(220 * (h + 0.5))}`);
});
