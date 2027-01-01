import type { Project } from '../lib/project.ts';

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

export const listerProjets = async () =>
  (await run<Project[]>('projets', 'readonly', (s) => s.getAll())).sort((a, b) => b.modifie - a.modifie);
export const sauverProjet = (p: Project) => run('projets', 'readwrite', (s) => s.put(p));
export const lireAudio = (id: string) => run<AudioData | undefined>('audio', 'readonly', (s) => s.get(id));
export const sauverAudio = (a: AudioData) => run('audio', 'readwrite', (s) => s.put(a));
export const supprimerAudio = (id: string) => run('audio', 'readwrite', (s) => s.delete(id));
export async function supprimerProjet(p: Project) {
  for (const t of p.pistes) await supprimerAudio(t.audioId);
  await run('projets', 'readwrite', (s) => s.delete(p.id));
}

export type Media = { id: string; blob: Blob; titre: string; cree: number; /** Codec accepté par tous les réseaux. */ h264?: boolean };
export const listerMedias = async () =>
  (await run<Media[]>('medias', 'readonly', (s) => s.getAll())).sort((a, b) => b.cree - a.cree);
export const sauverMedia = (m: Media) => run('medias', 'readwrite', (s) => s.put(m));
