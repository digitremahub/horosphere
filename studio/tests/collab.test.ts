import test from 'node:test';
import assert from 'node:assert/strict';
import { deballer, emballer, ficheValide, jeton, maFiche, proteger, recevoir, ID } from '../src/lib/collab.ts';
import { nouveauProjet, uid, type Project, type Track } from '../src/lib/project.ts';

const piste = (nom: string, type: 'voix' | 'instru' = 'voix'): Track => ({ id: uid(), nom, type, clips: [{ id: uid(), audioId: uid(), debut: 1, de: 0, duree: 2 }], volume: 0.8, pan: 0, muet: false, solo: false, preset: 'studio', effets: 1, autopitch: { actif: false, force: 1, vitesse: 15 } });
const projet = (hote: boolean, ...pistes: Track[]): Project => ({ ...nouveauProjet(), collab: { salon: jeton(), moi: jeton(), hote }, pistes });

test('chacun reçoit les pistes de l’autre sans perdre les siennes', () => {
  const a = { ...projet(true, piste('Instru', 'instru'), piste('A')), nom: 'Duo', bpm: 92 };
  const b = projet(false);
  const salon = { artistes: { [a.collab!.moi]: maFiche(a, 'Ana') } };
  let chezB = recevoir(b, salon);
  assert.deepEqual(chezB.pistes.map((t) => [t.nom, t.auteur]), [['Instru', a.collab!.moi], ['A', a.collab!.moi]]);
  assert.deepEqual([chezB.nom, chezB.bpm], ['Duo', 92]);
  // B baisse l'instru et ajoute sa voix : la synchronisation suivante garde les deux.
  chezB = { ...chezB, pistes: [...chezB.pistes.map((t) => (t.type === 'instru' ? { ...t, volume: 0.3 } : t)), piste('B')] };
  const encore = recevoir(chezB, salon);
  assert.equal(encore, chezB);
  assert.equal(encore.pistes.find((t) => t.type === 'instru')!.volume, 0.3);
  assert.deepEqual(maFiche(encore, 'Bo').pistes.map((t) => t.nom), ['B']);
  // Chez A : la voix de B arrive, son tempo reste le sien.
  const chezA = recevoir(a, { artistes: { ...salon.artistes, [chezB.collab!.moi]: maFiche({ ...chezB, bpm: 140 }, 'Bo') } });
  assert.deepEqual(chezA.pistes.map((t) => t.nom), ['Instru', 'A', 'B']);
  assert.equal(chezA.bpm, 92);
  // A supprime sa voix : elle part chez B, la voix de B reste.
  const apres = recevoir(encore, { artistes: { [a.collab!.moi]: maFiche({ ...a, pistes: [a.pistes[0]] }, 'Ana') } });
  assert.deepEqual(apres.pistes.map((t) => t.nom), ['Instru', 'B']);
});

test('une prise passe sans perte audible et sans décalage', async () => {
  const x = Float32Array.from({ length: 30000 }, (_, i) => Math.sin(i / 7) * (i % 1000 === 0 ? 1.4 : 0.9));
  const y = await deballer(await emballer({ sampleRate: 48000, canaux: [x, x.map((v) => -v)] }));
  assert.equal(y.sampleRate, 48000);
  assert.equal(y.canaux.length, 2);
  assert.equal(y.canaux[0].length, x.length);
  for (let i = 0; i < x.length; i += 13) assert.ok(Math.abs(y.canaux[0][i] - Math.max(-1, Math.min(1, x[i]))) < 1 / 20000);
  await assert.rejects(deballer(new Uint8Array([1, 2, 3])));
});

test('on ne modifie ni ne supprime les pistes de l’autre, seulement leur écoute', () => {
  const moi = piste('Moi'), lui = { ...piste('Lui'), auteur: 'x' };
  assert.equal(proteger([lui, moi], [moi]).refuse, true);
  assert.deepEqual(proteger([lui, moi], [moi]).pistes, [lui, moi]);
  assert.equal(proteger([lui, moi], [{ ...lui, clips: [] }, moi]).pistes[0].clips.length, 1);
  const r = proteger([lui, moi], [{ ...lui, volume: 0.2, muet: true }, { ...moi, clips: [] }]);
  assert.equal(r.refuse, false);
  assert.deepEqual([r.pistes[0].volume, r.pistes[0].muet, r.pistes[1].clips.length], [0.2, true, 0]);
  assert.deepEqual(proteger([moi], [moi, lui]).pistes, [moi]);
});

test('le serveur refuse une fiche mal formée', () => {
  assert.ok(ID.test(jeton()));
  const f = maFiche(projet(true, piste('A')), 'Ana');
  assert.ok(ficheValide(f));
  assert.ok(!ficheValide({ ...f, bpm: 'vite' }));
  assert.ok(!ficheValide({ ...f, pistes: [{ ...f.pistes[0], clips: [{ ...f.pistes[0].clips[0], audioId: '../x' }] }] }));
  assert.ok(!ficheValide(null));
});
