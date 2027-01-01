// Voix déjà nettoyées, gardées sur le téléphone : les refaire à chaque
// ouverture retardait la lecture. Base à part, sans risque pour les prises.
const VERSION = 2; // à augmenter quand le nettoyage change
type Ligne = { id: string; cle: string; x: Float32Array };

let db: Promise<IDBDatabase> | undefined;
const open = () => (db ??= new Promise((res, rej) => {
  const r = indexedDB.open('cabine-voix', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('voix', { keyPath: 'id' });
  r.onsuccess = () => res(r.result);
  r.onerror = () => { db = undefined; rej(r.error); };
}));
async function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const d = await open();
  return new Promise((res, rej) => {
    const tx = d.transaction('voix', mode), r = f(tx.objectStore('voix'));
    tx.oncomplete = () => res(r.result as T);
    tx.onabort = tx.onerror = () => rej(tx.error ?? r.error);
  });
}
/** Une panne du cache n'est jamais grave : on recalcule. */
export const lireVoix = async (id: string, cle: string): Promise<Float32Array | null> => {
  const l = await run<Ligne | undefined>('readonly', (s) => s.get(id)).catch(() => undefined);
  return l?.cle === VERSION + cle ? l.x : null;
};
export const garderVoix = (id: string, cle: string, x: Float32Array) => run('readwrite', (s) => s.put({ id, cle: VERSION + cle, x })).catch(() => {});
export async function trierVoix(utiles: Set<string>) {
  for (const id of await run<string[]>('readonly', (s) => s.getAllKeys())) if (!utiles.has(id.split('~')[0])) await run('readwrite', (s) => s.delete(id));
}
