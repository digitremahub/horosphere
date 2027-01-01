import test from 'node:test';
import assert from 'node:assert/strict';
import { doser, presence } from '../src/audio/balance.ts';

const ecart = (v: number, i: number, b: { voix: number; instru: number }) => v + 20 * Math.log10(b.voix) - i - 20 * Math.log10(b.instru);
test('la voix principale est au moins 3 dB devant l’instru, jamais étouffée', () => {
  for (const [v, i] of [[-18, -14], [-18, -20], [-12, -40], [-22, -16]]) {
    const b = doser({ lufs: v, presence: 0 }, { lufs: i, presence: 0 }, { double: false, premiere: true });
    assert.ok(ecart(v, i, b) > 2.7, `${v}/${i} → ${ecart(v, i, b)}`);
    assert.ok(b.voix >= 0.7 && b.voix <= 1.5 && b.instru <= 1);
  }
});
test('une doublure passe derrière et ne touche pas à l’instru', () => {
  const b = doser({ lufs: -16, presence: 0 }, { lufs: -18, presence: 9 }, { double: true, premiere: false });
  assert.ok(Math.abs(ecart(-16, -18, b) + 3) < 0.3);
  assert.deepEqual([b.instru, b.place], [1, null]);
});
test('l’instru se creuse seulement si elle couvre les mots', () => {
  const o = { double: false, premiere: true };
  assert.equal(doser({ lufs: -16, presence: 20 }, { lufs: -18, presence: 0 }, o).place, 0);
  assert.equal(doser({ lufs: -16, presence: 0 }, { lufs: -18, presence: 10 }, o).place, 4);
});
test('la présence mesure bien la bande des mots', () => {
  const s = (f: number) => Float32Array.from({ length: 44100 }, (_, i) => 0.3 * Math.sin((2 * Math.PI * f * i) / 44100));
  assert.ok(presence(s(2500), s(2500), 44100) > presence(s(200), s(200), 44100) + 40);
});
