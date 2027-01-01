import test from 'node:test';
import assert from 'node:assert/strict';
import { nomPiste, numeroterInstrus } from '../src/lib/edition.ts';
import { EVOLUTIFS, ajouterPassage, ajouterPoint, de01, deplacerPoint, en01, evolutif, pourEvoluer, retirerPoint, suivre, valeurA, type Point } from '../src/lib/evolution.ts';

const echo = evolutif('echo');
const croissant = (p: Point[]) => p.every((x, i) => !i || x.t > p[i - 1].t);
test('un passage change la valeur, puis revient', () => {
  const p = ajouterPassage([], 10, 20, 0.8, 0.1, 'g', echo);
  for (const [t, v] of [[0, 0.1], [9.9, 0.1], [10, 0.8], [15, 0.8], [20, 0.8], [20.1, 0.1], [99, 0.1]]) assert.ok(Math.abs(valeurA(p, t, echo) - v) < 1e-9, `${t}`);
  const debut = ajouterPassage([], 0, 5, 0.8, 0.1, 'g', echo);
  assert.ok(croissant(debut) && valeurA(debut, 0.02, echo) === 0.8);
});
test('les bords d’un passage se déplacent d’un bloc, sans croiser les voisins', () => {
  let p = ajouterPoint(ajouterPassage([], 10, 20, 0.8, 0.1, 'g', echo), { t: 5, v: 0.1 });
  p = deplacerPoint(p, 2, 7, 0.5);
  assert.ok(Math.abs(p[2].t - 7) < 1e-9 && Math.abs(p[1].t - 6.95) < 1e-9 && p[2].v === 0.5 && p[3].v === 0.5 && p[1].v === 0.1);
  p = deplacerPoint(p, 2, 0, 0.5);
  assert.ok(croissant(p) && p[0].t === 5);
  p = deplacerPoint(p, 2, 50, 0.5);
  assert.ok(croissant(p));
  assert.deepEqual(retirerPoint(p, 2), [{ t: 5, v: 0.1 }]);
});
test('un nouveau passage remplace celui qu’il recouvre', () => {
  const p = ajouterPassage(ajouterPassage([], 10, 20, 0.8, 0.1, 'a', echo), 15, 25, 0.5, 0.1, 'b', echo);
  assert.ok(croissant(p) && p.every((x) => x.g === 'b'));
});
test('glissement régulier, à l’oreille pour les fréquences', () => {
  const f = evolutif('coupeHaut');
  assert.ok(Math.abs(valeurA([{ t: 0, v: 2000 }, { t: 2, v: 20000 }], 1, f) - Math.sqrt(2000 * 20000)) < 1);
  const x = suivre([{ t: 1, v: 0 }, { t: 2, v: 1 }], 'echo', 1.5, 3);
  assert.ok(Math.abs(x[0] - 0.5) < 1e-6 && x.at(-1) === 1 && x.every(Number.isFinite));
  for (const m of EVOLUTIFS) for (const k of [0, 0.3, 1]) assert.ok(Math.abs(en01(m, de01(m, k)) - k) < 0.03, m.cle);
});
test('l’effet qui évolue existe même parti de zéro', () => {
  assert.equal(pourEvoluer({ echo: 0 }, { echo: [{ t: 0, v: 0 }] })!.echo, 1);
  assert.equal(pourEvoluer({ echo: 0 }, { volume: [{ t: 0, v: 0 }] })!.echo, 0);
});
test('les pistes se numérotent', () => {
  const l = (...n: string[]) => n.map((nom) => ({ nom }));
  assert.equal(nomPiste([]), 'Piste 1');
  assert.equal(nomPiste(l('Piste 1', 'Refrain')), 'Piste 3');
  assert.equal(nomPiste(l('Piste 1', 'Piste 3')), 'Piste 4');
});
test('une ancienne instru devient « Piste n », un nom choisi reste', () => {
  const p = { pistes: [{ type: 'instru', nom: 'Le banc' }, { type: 'instru', nom: 'Mon son' }, { type: 'voix', nom: 'Le banc' }] };
  const l = numeroterInstrus(p as never, ['Le banc']).pistes;
  assert.deepEqual(l.map((t) => [t.nom, t.source]), [['Piste 1', 'Le banc'], ['Mon son', undefined], ['Le banc', undefined]]);
});
