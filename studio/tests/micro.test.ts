import test from 'node:test';
import assert from 'node:assert/strict';
import { bip, decrire, mesurerRetard, remplacant } from '../src/audio/micro.ts';

const m = (...noms: string[]) => noms.map((label, i) => decrire({ deviceId: String(i), label }));
test('un casque Bluetooth est remplacé par le micro du téléphone', () => {
  const android = m('Default', 'Speakerphone', 'Headset earpiece', 'Bluetooth headset');
  assert.equal(remplacant(android[3], android)?.nom, 'Speakerphone');
  assert.equal(remplacant(android[0], android)?.nom, 'Speakerphone'); // « Default » peut cacher le Bluetooth
  assert.equal(remplacant(android[1], android), null);
  const ios = m('AirPods Pro de Sam', 'Microphone (iPhone)');
  assert.equal(remplacant(ios[0], ios)?.nom, 'Microphone (iPhone)');
  const jbl = m('JBL TUNE 510', 'iPhone Microphone');
  assert.equal(remplacant(jbl[0], jbl)?.nom, 'iPhone Microphone');
});
test('les bons micros sont gardés', () => {
  const l = m('USB Audio Interface', 'Speakerphone', 'Wired headset');
  assert.equal(remplacant(l[0], l), null);
  assert.equal(remplacant(l[2], l), null);
  const seul = m('');
  assert.equal(remplacant(seul[0], seul), null);
});
test('le retard du casque est mesuré au millième, même dans le bruit', () => {
  const sr = 48000, x = Float32Array.from({ length: sr * 6 }, () => 0.02 * (Math.random() * 2 - 1)), b = bip(sr);
  const t = [0.3, 1.2, 2.2, 3.1, 4.2];
  for (const u of t) b.forEach((v, i) => { x[Math.round((u + 0.237) * sr) + i] += 0.05 * v; });
  const r = mesurerRetard(x, sr, t);
  assert.ok(r !== null && Math.abs(r - 0.237) < 0.001, String(r));
  assert.equal(mesurerRetard(Float32Array.from({ length: sr * 6 }, () => 0.02 * (Math.random() * 2 - 1)), sr, t), null);
});
