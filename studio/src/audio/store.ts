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
  for (const p of l) p.pistes = (await Promise.all(p.pistes.map(convertir))).filter((t) => t.clips.length);
  return l.sort((a, b) => b.modifie - a.modifie);
}
/** Avant le montage, une piste était une seule prise (audioId + debut). */
async function convertir(t: Track & { audioId?: string; debut?: number }): Promise<Track> {
  if (t.clips) return t;
  const { audioId, debut = 0, ...reste } = t;
  const a = audioId && (await lireAudio(audioId));
  return { ...reste, clips: a ? [{ id: uid(), audioId, debut, de: 0, duree: a.canaux[0].length / a.sampleRate }] : [] };
}
/** Efface les prises qu'aucun projet n'utilise plus. Fait à l'ouverture
 *  seulement : pendant la session, « Annuler » peut encore en avoir besoin. */
export function nettoyerAudio(projets: Project[]) {
  const utiles = new Set(projets.flatMap((p) => p.pistes.flatMap((t) => t.clips.map((c) => c.audioId))));
  // Verrou gardé par le premier onglet : un second ne nettoie pas dans son dos.
  return navigator.locks?.request('cabine-session', { ifAvailable: true }, async (v) => {
    if (!v) return;
    for (const id of await run<string[]>('audio', 'readonly', (s) => s.getAllKeys())) if (!utiles.has(id)) await supprimerAudio(id);
    await new Promise(() => {});
  });
}
export const sauverProjet = (p: Project) => run('projets', 'readwrite', (s) => s.put(p));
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
