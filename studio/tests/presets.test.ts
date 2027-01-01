import test from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS, regler, reglagesDe } from '../src/lib/presets.ts';

test('sans retouche, le preset est intact ; une retouche ne le modifie pas', () => {
  for (const p of PRESETS) {
    const avant = JSON.stringify(p);
    assert.equal(regler(p), p);
    assert.equal(JSON.stringify(regler(p, {})), avant);
    const q = regler(p, { echo: 1, reverb: 0, grave: 6, comp: 0.5 });
    assert.equal(q.delay?.niveau, 0.5);
    assert.equal(q.reverb, undefined);
    assert.equal(q.eq.length, p.eq.length + 1);
    assert.equal(JSON.stringify(p), avant);
    for (const v of Object.values(reglagesDe(p))) assert.ok(v >= 0 && v <= 1, p.slug);
  }
});
