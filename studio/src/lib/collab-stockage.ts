// Où vivent les morceaux partagés : un stockage Vercel Blob privé, ou un dossier
// en développement (COLLAB_DIR).
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { del, get, list, put } from '@vercel/blob';

const dossier = () => process.env.COLLAB_DIR;
export const collabActive = () => Boolean(dossier() || process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);

export async function ecrire(chemin: string, donnees: Uint8Array) {
  const d = dossier();
  if (d) {
    await mkdir(path.dirname(path.join(d, chemin)), { recursive: true });
    return writeFile(path.join(d, chemin), donnees);
  }
  await put(chemin, Buffer.from(donnees), { access: 'private', addRandomSuffix: false, allowOverwrite: true });
}
export async function lire(chemin: string): Promise<Uint8Array | null> {
  const d = dossier();
  if (d) return readFile(path.join(d, chemin)).catch(() => null);
  // Sans le cache : la fiche de l'autre doit être la dernière.
  const r = await get(chemin, { access: 'private', useCache: false });
  return r?.statusCode === 200 ? new Uint8Array(await new Response(r.stream).arrayBuffer()) : null;
}
export type Fichier = { chemin: string; taille: number; date: number };
export async function lister(prefixe: string): Promise<Fichier[]> {
  const d = dossier();
  if (d) {
    const noms = await readdir(d, { recursive: true }).catch(() => [] as string[]);
    const l: Fichier[] = [];
    for (const n of noms) {
      const s = await stat(path.join(d, n));
      if (s.isFile() && n.startsWith(prefixe)) l.push({ chemin: n, taille: s.size, date: s.mtimeMs });
    }
    return l;
  }
  const l: Fichier[] = [];
  let cursor: string | undefined;
  do {
    const r = await list({ prefix: prefixe, cursor, limit: 1000 });
    l.push(...r.blobs.map((b) => ({ chemin: b.pathname, taille: b.size, date: +new Date(b.uploadedAt) })));
    cursor = r.hasMore ? r.cursor : undefined;
  } while (cursor);
  return l;
}
export async function effacer(chemins: string[]) {
  if (!chemins.length) return;
  const d = dossier();
  if (d) { for (const c of chemins) await rm(path.join(d, c), { force: true }); return; }
  await del(chemins);
}

/** Les salons sans activité depuis 60 jours sont effacés, pour ne pas payer leur stockage. */
export async function menage(maintenant = Date.now()) {
  const tous = await lister('salons/');
  const dernier = new Map<string, number>();
  for (const f of tous) { const s = f.chemin.split('/')[1]; dernier.set(s, Math.max(dernier.get(s) ?? 0, f.date)); }
  await effacer(tous.filter((f) => maintenant - dernier.get(f.chemin.split('/')[1])! > 60 * 86400000).map((f) => f.chemin));
}
