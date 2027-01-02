// Copie de la prise en cours, écrite au fil de l'eau : si le téléphone ferme la
// page en plein enregistrement, ce qui a été chanté revient à l'ouverture.
// Base à part : agrandir la base principale bloquerait les onglets déjà ouverts.
export type Morceau = { data: Float32Array[]; start: number };
export type Entete = { de: number; depart: number; retard: number; decalage: number; sampleRate: number };
type Ligne = { entete?: Entete; morceaux?: Morceau[] };

let db: Promise<IDBDatabase> | undefined;
const open = () => (db ??= new Promise((res, rej) => {
  const r = indexedDB.open('cabine-secours', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('prise', { autoIncrement: true });
  r.onsuccess = () => res(r.result);
  r.onerror = () => { db = undefined; rej(r.error); };
}));
async function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const d = await open();
  return new Promise((res, rej) => {
    const tx = d.transaction('prise', mode), r = f(tx.objectStore('prise'));
    tx.oncomplete = () => res(r.result as T);
    tx.onabort = tx.onerror = () => rej(tx.error ?? r.error);
  });
}
export const viderSecours = () => run<void>('readwrite', (s) => s.clear());
export const noterSecours = (l: Ligne) => run<void>('readwrite', (s) => s.add(l));
export async function lireSecours(): Promise<{ entete: Entete; morceaux: Morceau[] } | null> {
  const l = await run<Ligne[]>('readonly', (s) => s.getAll());
  const entete = l.find((x) => x.entete)?.entete, morceaux = l.flatMap((x) => x.morceaux ?? []);
  return entete && morceaux.length ? { entete, morceaux } : null;
}

/** Aucun son arrivé, ou un silence numérique parfait (un vrai micro a toujours
 *  un peu de souffle) : le micro a décroché sans le dire. */
export const muets = (morceaux: Morceau[]) => morceaux.every((m) => m.data.every((c) => c.every((v) => v === 0)));

/** Verrou tenu pendant la prise : un autre onglet ne doit pas « récupérer »
 *  une prise encore en cours. Il tombe tout seul si la page meurt. */
export function verrouiller(): () => void {
  let lacher = () => {};
  const tenu = new Promise<void>((r) => { lacher = r; });
  navigator.locks?.request('cabine-prise', () => tenu).catch(() => {});
  return lacher;
}
export async function siLibre(f: () => Promise<void>): Promise<void> {
  if (!navigator.locks) return f();
  await navigator.locks.request('cabine-prise', { ifAvailable: true }, (v) => (v ? f() : undefined));
}
