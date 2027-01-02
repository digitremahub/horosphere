// Envoi et réception depuis le téléphone.
import { audiosDe, deballer, emballer, empreinteFiche, maFiche, MAX_MORCEAUX, MORCEAU, recevoir, type Salon } from './collab.ts';
import type { Project } from './project.ts';
import { lireAudio, sauverAudio } from '../audio/store.ts';

const url = (...c: (string | number)[]) => `/api/collab/${c.join('/')}`;
async function ok(r: Response) {
  if (r.ok) return r;
  throw new Error((await r.json().catch(() => null))?.erreur ?? 'Le partage n’a pas répondu. Vérifie ta connexion.');
}
export const lireSalon = async (salon: string): Promise<Salon> => (await ok(await fetch(url(salon), { cache: 'no-store' }))).json();

/** La prise précise le nombre de morceaux : un envoi coupé est repris. */
async function envoyerPrise(salon: string, id: string) {
  const a = await lireAudio(id);
  if (!a) return;
  const z = await emballer(a), n = Math.ceil(z.length / MORCEAU);
  if (n > MAX_MORCEAUX) throw new Error('Une prise est trop longue pour être partagée.');
  const la = Number((await ok(await fetch(url(salon, 'audio', id), { method: 'HEAD' }))).headers.get('x-morceaux'));
  if (la === n) return;
  for (let i = 0; i < n; i++) await ok(await fetch(url(salon, 'audio', id, i), { method: 'PUT', body: z.slice(i * MORCEAU, (i + 1) * MORCEAU) as Uint8Array<ArrayBuffer> }));
}
async function recevoirPrise(salon: string, id: string) {
  if (await lireAudio(id)) return;
  const n = Number((await ok(await fetch(url(salon, 'audio', id), { method: 'HEAD' }))).headers.get('x-morceaux'));
  if (!n) throw new Error('Une prise de l’autre artiste n’est pas encore arrivée. Réessaie dans un instant.');
  const l: Uint8Array[] = [];
  for (let i = 0; i < n; i++) l.push(new Uint8Array(await (await ok(await fetch(url(salon, 'audio', id, i)))).arrayBuffer()));
  const a = await deballer(new Uint8Array(await new Blob(l as Uint8Array<ArrayBuffer>[]).arrayBuffer()));
  await sauverAudio({ id, ...a });
}

const envoyes = new Map<string, string>();
/** Publie mes pistes si elles ont changé, puis rapatrie celles de l'autre.
 *  `appliquer` reçoit la fonction à passer au projet le plus récent. */
export async function synchroniser(p: Project, nom: string, appliquer: (f: (x: Project) => Project) => void) {
  const { salon, moi } = p.collab!;
  const fiche = maFiche(p, nom), cle = empreinteFiche(fiche), ou = `${salon}/${moi}`;
  if (envoyes.get(ou) !== cle) {
    const publier = async (f: typeof fiche) => ok(await fetch(url(salon, moi), { method: 'PUT', body: JSON.stringify(f) }));
    // La première fois, la fiche ouvre le salon, encore sans pistes : elles ne
    // sont annoncées qu'une fois leurs prises arrivées.
    if (!envoyes.has(ou) && !(await fetch(url(salon))).ok) await publier({ ...fiche, pistes: [] });
    for (const id of audiosDe(fiche.pistes)) await envoyerPrise(salon, id);
    await publier(fiche);
    envoyes.set(ou, cle);
  }
  const s = await lireSalon(salon);
  const autre = Object.entries(s.artistes).find(([id]) => id !== moi)?.[1];
  // Les prises d'abord : une piste n'apparaît que lorsqu'elle peut se jouer.
  if (autre) for (const id of audiosDe(autre.pistes)) await recevoirPrise(salon, id);
  appliquer((x) => recevoir(x, s));
  return autre?.nom ?? null;
}
