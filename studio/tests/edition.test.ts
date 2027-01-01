import test from 'node:test';
import assert from 'node:assert/strict';
import { boucleIci, calerBoucle, replier, aimanter, couper, decalerPiste, deplacer, dupliquer, effacer, finProjet, fusionner, niveauClip, pisteLibre, rogner } from '../src/lib/edition.ts';
import type { Project, Track } from '../src/lib/project.ts';

const piste = () => [{ id: 't', clips: [{ id: 'a', audioId: 's', debut: 2, de: 1, duree: 6 }] }] as unknown as Track[];
const clips = (p: Track[] | null) => p!.flatMap((t) => t.clips);

test('couper garde le son continu', () => {
  const [a, b] = clips(couper(piste(), 'a', 5, 'b'));
  assert.deepEqual([a.debut, a.de, a.duree, b.debut, b.de, b.duree], [2, 1, 3, 5, 4, 3]);
  assert.equal(couper(piste(), 'a', 2.01, 'b'), null);
  assert.equal(couper(piste(), 'a', 9, 'b'), null);
});
test('rogner ne cale pas le son et ne dépasse pas la prise', () => {
  const c = clips(piste())[0];
  const g = rogner(c, 'gauche', 3, 10);
  assert.deepEqual([g.debut, g.de, g.duree], [3, 2, 5]);
  assert.equal(rogner(c, 'gauche', -5, 10).debut, 1);
  assert.equal(rogner(c, 'droite', 50, 10).duree, 9);
  assert.ok(rogner(c, 'droite', 0, 10).duree > 0);
  assert.ok(rogner(c, 'gauche', 50, 10).duree > 0);
});
test('déplacer, dupliquer, effacer, décaler', () => {
  assert.equal(clips(deplacer(piste(), 'a', -3))[0].debut, 0);
  const d = dupliquer(piste(), 'a', 'b');
  assert.equal(finProjet({ pistes: d }), 14);
  assert.equal(clips(effacer(d, 'a')).length, 1);
  assert.equal(effacer(piste(), 'a').length, 0);
  assert.deepEqual(decalerPiste(d[0], -5).clips.map((c) => c.debut), [0, 6]);
});
test('aimant à la double croche', () => assert.equal(aimanter(0.49, 120), 0.5));
test('les pistes vides restent et reçoivent la prise', () => {
  const vide = { id: 'v', type: 'voix', clips: [] } as unknown as Track, l = [...piste(), vide, { ...vide, id: 'w' }];
  assert.deepEqual(effacer(l, 'a').map((t) => t.id), ['v', 'w']);
  assert.equal(pisteLibre(l, 'w')?.id, 'w');
  assert.equal(pisteLibre(l, 't')?.id, 'v');
  assert.equal(pisteLibre(piste(), 't'), undefined);
});
test('deux onglets : aucune piste ni aucun morceau ne se perd', () => {
  const t = (id: string, ...c: string[]) => ({ id, clips: c.map((x) => ({ id: x })) }) as unknown as Track;
  const nous = { nom: 'N', modifie: 5, pistes: [t('a', '1'), t('b', '2')] } as unknown as Project;
  const autre = { nom: 'A', modifie: 9, pistes: [t('a', '1', '3'), t('c', '4')] } as unknown as Project;
  const f = fusionner(nous, autre);
  assert.deepEqual(f.pistes.map((x) => [x.id, ...x.clips.map((c) => c.id)].join()), ['a,1,3', 'b,2', 'c,4']);
  assert.ok(f.nom === 'N' && f.modifie > 9);
});
test('fondus et volume d’un morceau', () => {
  const c = { id: 'a', audioId: 'x', debut: 0, de: 0, duree: 4, gain: 0.5, fi: 1, fo: 2 };
  assert.deepEqual([0, 0.5, 1.5, 3, 4].map((t) => niveauClip(c, t)), [0, 0.25, 0.5, 0.25, 0]);
  assert.equal(niveauClip({ ...c, duree: 1.5 }, 0.5), 0.5); // plus longs que le morceau : réduits ensemble
  assert.equal(niveauClip({ id: 'a', audioId: 'x', debut: 0, de: 0, duree: 4 }, 0), 1);
});
test('la boucle se cale sur les temps et la position y revient', () => {
  assert.deepEqual(calerBoucle(0.9, 4.2, 120), { de: 1, a: 4 });
  assert.deepEqual(calerBoucle(3, 3.1, 120), { de: 3, a: 4 });
  assert.deepEqual(boucleIci(5, 120), { de: 4, a: 12 });
  const t = { de: 2, a: 4 };
  assert.equal(replier(3, 0.5, t), 3.5);
  assert.equal(replier(3, 1, t), 2);
  assert.equal(replier(3, 5.5, t), 2.5);
  assert.equal(replier(3, 5.5, null), 8.5);
});
