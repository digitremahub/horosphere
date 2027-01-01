import { trierVoix } from './cache.ts';
import { fusionner } from '../lib/edition.ts';
import { uid, type Project, type Track } from '../lib/project.ts';

// Projets et prises restent sur le téléphone (IndexedDB) : pas de coût de
// stockage, et on peut enregistrer sans réseau.

export type AudioData = { id: string; sampleRate: number; canaux: Float32Array[] };
type Stores = 'projets' | 'audio' | 'medias';

let db: Promise<IDBDatabase> | undefined;
function open() {
  return (db ??= new Promise((res, rej) => {
    const r = indexedDB.open('cabine', 1);
    r.onupgradeneeded = () => {
      for (const s of ['projets', 'audio', 'medias']) r.result.createObjectStore(s, { keyPath: 'id' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => { db = undefined; rej(r.error); };
  }));
}
async function run<T>(store: Stores, mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const d = await open();
  return new Promise((res, rej) => {
    const tx = d.transaction(store, mode);
    const r = f(tx.objectStore(store));
    tx.oncomplete = () => res(r.result as T);
    tx.onabort = tx.onerror = () => rej(tx.error ?? r.error);
  });
}

export async function listerProjets(): Promise<Project[]> {
  const l = await run<Project[]>('projets', 'readonly', (s) => s.getAll());
  for (const p of l) p.pistes = await Promise.all(p.pistes.map(convertir));
  return l.sort((a, b) => b.modifie - a.modifie);
}
/** Avant le montage, une piste était une seule prise (audioId + debut). */
async function convertir(t: Track & { audioId?: string; debut?: number }): Promise<Track> {
  if (t.clips) return t;
  const { audioId, debut = 0, ...reste } = t;
  const a = audioId && (await lireAudio(audioId));
  return { ...reste, clips: a ? [{ id: uid(), audioId, debut, de: 0, duree: a.canaux[0].length / a.sampleRate }] : [] };
}
const JOUR = 86400000;
/** Prises qu'aucun projet n'utilise. Elles restent récupérables 30 jours (3 pour
 *  les sons stéréo, lourds et faciles à réimporter), puis sont effacées. */
export async function prisesPerdues(): Promise<string[]> {
  const projets = await run<Project[]>('projets', 'readonly', (s) => s.getAll());
  const utiles = new Set(projets.flatMap((p) => p.pistes.flatMap((t) => t.clips?.map((c) => c.audioId) ?? [(t as unknown as { audioId: string }).audioId])));
  const perdues = (await run<string[]>('audio', 'readonly', (s) => s.getAllKeys())).filter((id) => !utiles.has(id));
  let vues: Record<string, number> = {};
  try { vues = JSON.parse(localStorage.getItem('cabine.perdues') ?? '{}'); } catch { /* illisible : le délai repart de zéro */ }
  let connues: Record<string, boolean> = {};
  try { connues = JSON.parse(localStorage.getItem('cabine.stereos') ?? '{}'); } catch { /* relu une fois */ }
  const stereos: Record<string, boolean> = {};
  const suite: Record<string, number> = {}, voix: string[] = [];
  for (const id of perdues) {
    suite[id] = vues[id] ?? Date.now();
    // Lire une prise la charge en entier : on ne le fait qu'une fois.
    const stereo = (stereos[id] = connues[id] ?? ((await lireAudio(id))?.canaux.length ?? 1) > 1);
    if (Date.now() - suite[id] > (stereo ? 3 : 30) * JOUR) { await supprimerAudio(id); delete suite[id]; }
    else voix.push(id);
  }
  localStorage.setItem('cabine.perdues', JSON.stringify(suite));
  localStorage.setItem('cabine.stereos', JSON.stringify(stereos));
  return voix;
}

/** Efface les voix nettoyées dont la prise n'existe plus. */
export const trierCache = async () => trierVoix(new Set(await run<string[]>('audio', 'readonly', (x) => x.getAllKeys())));

/** Version de chaque projet que cet onglet connaît. */
const connus = new Map<string, number>();
export const connaitre = (p: Project) => { connus.set(p.id, p.modifie); };
/** Enregistre sans jamais écraser ce qu'un autre onglet a ajouté entre-temps.
 *  Rend le projet fusionné si c'est arrivé. */
export async function sauverProjet(p: Project): Promise<Project | null> {
  const d = await open();
  return new Promise((res, rej) => {
    const tx = d.transaction('projets', 'readwrite'), s = tx.objectStore('projets'), lu = s.get(p.id);
    let fusion: Project | null = null;
    lu.onsuccess = () => {
      const autre = lu.result as Project | undefined;
      if (autre && autre.modifie > (connus.get(p.id) ?? 0) && autre.modifie !== p.modifie) fusion = fusionner(p, autre);
      const final = fusion ?? p;
      s.put(final);
      connus.set(p.id, final.modifie);
    };
    tx.oncomplete = () => res(fusion);
    tx.onabort = tx.onerror = () => rej(tx.error);
  });
}
export const lireAudio = (id: string) => run<AudioData | undefined>('audio', 'readonly', (s) => s.get(id));
export const sauverAudio = (a: AudioData) => run('audio', 'readwrite', (s) => s.put(a));
export const supprimerAudio = (id: string) => run('audio', 'readwrite', (s) => s.delete(id));
export async function supprimerProjet(p: Project) {
  for (const t of p.pistes) for (const c of t.clips) await supprimerAudio(c.audioId);
  await run('projets', 'readwrite', (s) => s.delete(p.id));
}

export type Media = { id: string; blob: Blob; titre: string; cree: number; /** Codec accepté par tous les réseaux. */ h264?: boolean };
export const listerMedias = async () =>
  (await run<Media[]>('medias', 'readonly', (s) => s.getAll())).sort((a, b) => b.cree - a.cree);
export const sauverMedia = (m: Media) => run('medias', 'readwrite', (s) => s.put(m));
