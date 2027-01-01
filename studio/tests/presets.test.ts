import test from 'node:test';
import assert from 'node:assert/strict';
import { NEUTRE, PRESETS, getPreset, RACK, regler, reglagesDe, retoucher, valeursDe } from '../src/lib/presets.ts';

test('sans retouche, le preset est intact ; une retouche ne le modifie pas', () => {
  for (const p of [...PRESETS, NEUTRE]) {
    const avant = JSON.stringify(p);
    assert.equal(regler(p), p);
    assert.equal(JSON.stringify(regler(p, {})), avant);
    const q = regler(p, { echo: 1, reverb: 0, grave: 6, comp: 0.5 });
    assert.equal(q.delay?.niveau, 0.5);
    assert.equal(q.reverb, undefined);
    assert.equal(q.eq.length, p.eq.length + 1);
    assert.equal(JSON.stringify(p), avant);
    const d = reglagesDe(p);
    for (const { molettes } of RACK) for (const m of molettes) {
      if (m.choix) assert.ok(m.choix.some(([c]) => c === d[m.cle]), `${p.slug} ${m.cle}`);
      else assert.ok(d[m.cle] >= m.min && d[m.cle] <= m.max, `${p.slug} ${m.cle}`);
    }
  }
});

test('chaque molette détaillée agit, et seulement sur son effet', () => {
  const p = PRESETS[0], base = JSON.stringify(regler(p, {}));
  for (const { molettes } of RACK) for (const m of molettes) {
    if (/[FQ]$|^(transpose|formant)$/.test(m.cle)) continue; // agissent avec leur gain
    const d = reglagesDe(p)[m.cle], x = m.choix ? m.choix.find(([c]) => c !== d)![0] : d === m.min ? m.max : m.min || (d ? 0 : 1);
    assert.notEqual(JSON.stringify(regler(p, retoucher(p, undefined, m.cle, x))), base, m.cle);
  }
  assert.deepEqual(regler(p, { attaque: 50 }).delay, p.delay);
  assert.equal(regler(p, { attaque: 50 }).comp.seuil, p.comp.seuil);
  assert.deepEqual(regler(p, { medium: 4, mediumF: 900, mediumQ: 2 }).eq.at(-1), [900, 4, 2, 'medium']);
});
test('compression rapide et compresseur détaillé restent d’accord', () => {
  const p = PRESETS[0], r = retoucher(p, { seuil: -5, ratio: 20 }, 'comp', 0.5);
  assert.equal(valeursDe(p, r).seuil, -25);
  assert.equal(regler(p, retoucher(p, r, 'ratio', 2)).comp.ratio, 2);
});
test('régler un effet éteint l’allume', () => {
  const sec = PRESETS.find((p) => !p.delay && !p.reverb)!;
  const q = regler(sec, retoucher(sec, retoucher(sec, undefined, 'delayTemps', 0.5), 'reverbDuree', 2));
  assert.ok(q.delay!.niveau > 0 && q.delay!.temps === 0.5 && q.reverb!.niveau > 0 && q.reverb!.duree === 2);
});
test('« Original » ne touche à rien, et reste modifiable', () => {
  const o = PRESETS[0];
  assert.equal(o.slug, 'original');
  assert.ok(o.brut && o.neutre && o.gratuit && !o.pitch.actif && !o.eq.length && !o.air && !o.saturation && !o.largeur && !o.delay && !o.reverb && o.gain === 1 && o.comp.ratio === 1);
  assert.equal(regler(o, retoucher(o, undefined, 'reverb', 0.4)).reverb!.niveau, 0.2);
  assert.equal(getPreset('inconnu').slug, 'studio');
});
