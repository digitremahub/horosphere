// Collaboration à deux. Chacun ne publie que ses propres pistes : rien de ce que
// fait l'un ne peut effacer le travail de l'autre.
import type { Project, Track } from './project.ts';

/** Ce que chaque artiste publie. */
export type Fiche = { nom: string; hote: boolean; maj: number; titre: string; bpm: number; tonique: number; gamme: Project['gamme']; pistes: Track[] };
export type Salon = { artistes: Record<string, Fiche> };

export const ID = /^[0-9a-f]{32}$/;
export const AUDIO = /^[0-9a-f-]{36}$/;
/** Un envoi vers Vercel est limité à 4,5 Mo : les prises partent en morceaux. */
export const MORCEAU = 4 * 1024 * 1024;
export const MAX_MORCEAUX = 24;
export const MAX_SALON = 400 * 1024 * 1024;

export const jeton = () => crypto.randomUUID().replaceAll('-', '');

export const maFiche = (p: Project, nom: string): Fiche => ({
  nom: nom.trim().slice(0, 40) || 'Artiste', hote: !!p.collab?.hote, maj: p.modifie, titre: p.nom, bpm: p.bpm, tonique: p.tonique, gamme: p.gamme,
  pistes: p.pistes.filter((t) => !t.auteur && t.clips.length),
});
/** Ce qui, dans ma fiche, mérite d'être renvoyé. */
export const empreinteFiche = (f: Fiche) => JSON.stringify({ ...f, maj: 0 });

/** Les pistes de l'autre remplacent leur ancienne version ; chez moi, je garde
 *  mon volume, ma balance et mes boutons muet et solo. Les miennes ne bougent pas.
 *  Rend le même objet quand rien n'a changé. */
export function recevoir(p: Project, salon: Salon): Project {
  const autre = Object.entries(salon.artistes).find(([id]) => id !== p.collab?.moi);
  if (!autre) return p;
  const [auteur, f] = autre;
  const miennes = new Set(p.pistes.filter((t) => !t.auteur).map((t) => t.id));
  const leurs = f.pistes.filter((t) => !miennes.has(t.id)).map((t) => {
    const ici = p.pistes.find((x) => x.id === t.id && x.auteur);
    return { ...t, auteur, ...(ici ? { volume: ici.volume, pan: ici.pan, muet: ici.muet, solo: ici.solo } : {}) };
  });
  const pistes = [...p.pistes.filter((t) => !t.auteur), ...leurs].sort((a, b) => Number(b.type === 'instru') - Number(a.type === 'instru'));
  // Le tempo, la tonalité et le titre sont ceux de la personne qui invite.
  const suite = f.hote && !p.collab?.hote ? { nom: f.titre, bpm: f.bpm, tonique: f.tonique, gamme: f.gamme } : {};
  const neuf = { ...p, ...suite, pistes };
  const memes = (a: Project) => JSON.stringify([a.nom, a.bpm, a.tonique, a.gamme, [...a.pistes].sort((x, y) => x.id.localeCompare(y.id))]);
  return memes(neuf) === memes(p) ? p : neuf;
}

/** Chez moi, je ne peux changer des pistes de l'autre que leur volume, leur
 *  balance, muet et solo : le reste serait écrasé à la prochaine synchro. */
export function proteger(avant: Track[], apres: Track[]): { pistes: Track[]; refuse: boolean } {
  const leurs = new Map(avant.filter((t) => t.auteur).map((t) => [t.id, t]));
  if (!leurs.size && !apres.some((t) => t.auteur)) return { pistes: apres, refuse: false };
  let refuse = false;
  // Une annulation ne fait pas revenir une piste que l'autre a retirée.
  const pistes = apres.filter((t) => !t.auteur || leurs.has(t.id)).map((t) => {
    const l = leurs.get(t.id);
    if (!l) return t;
    const permis = { ...l, volume: t.volume, pan: t.pan, muet: t.muet, solo: t.solo };
    if (JSON.stringify({ ...t, volume: 0, pan: 0, muet: 0, solo: 0 }) !== JSON.stringify({ ...l, volume: 0, pan: 0, muet: 0, solo: 0 })) refuse = true;
    return permis;
  });
  avant.forEach((t, i) => { if (t.auteur && !pistes.some((x) => x.id === t.id)) { pistes.splice(Math.min(i, pistes.length), 0, t); refuse = true; } });
  return { pistes, refuse };
}

export const audiosDe = (pistes: Track[]) => [...new Set(pistes.flatMap((t) => t.clips.map((c) => c.audioId)))];

/** Prise en 16 bits sans perte (différences successives puis gzip), sans le
 *  décalage de début qu'ajouterait un MP3. */
export async function emballer(a: { sampleRate: number; canaux: Float32Array[] }): Promise<Uint8Array> {
  const n = a.canaux[0].length, k = a.canaux.length, b = new Uint8Array(12 + n * k * 2), v = new DataView(b.buffer);
  v.setUint32(0, a.sampleRate, true); v.setUint32(4, k, true); v.setUint32(8, n, true);
  a.canaux.forEach((x, c) => {
    let avant = 0;
    for (let i = 0; i < n; i++) {
      const y = Math.round(Math.max(-1, Math.min(1, x[i])) * 32767);
      v.setInt16(12 + (c * n + i) * 2, (y - avant) | 0, true);
      avant = y;
    }
  });
  return passer(b, new CompressionStream('gzip'));
}
export async function deballer(z: Uint8Array): Promise<{ sampleRate: number; canaux: Float32Array<ArrayBuffer>[] }> {
  const b = await passer(z, new DecompressionStream('gzip')), v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const sampleRate = v.getUint32(0, true), k = v.getUint32(4, true), n = v.getUint32(8, true);
  if (k < 1 || k > 2 || sampleRate < 8000 || sampleRate > 192000 || b.byteLength !== 12 + n * k * 2) throw new Error('Prise reçue illisible.');
  const canaux = Array.from({ length: k }, (_, c) => {
    const x = new Float32Array(n);
    let y = 0;
    for (let i = 0; i < n; i++) { y = ((y + v.getInt16(12 + (c * n + i) * 2, true)) << 16) >> 16; x[i] = y / 32767; }
    return x;
  });
  return { sampleRate, canaux };
}
const passer = async (b: Uint8Array, f: CompressionStream | DecompressionStream) =>
  new Uint8Array(await new Response(new Blob([b as Uint8Array<ArrayBuffer>]).stream().pipeThrough(f)).arrayBuffer());

// --- contrôle de ce que le serveur accepte, et de ce que l'app relit ----------
const nombre = (x: unknown, min: number, max: number) => typeof x === 'number' && x >= min && x <= max;
const texte = (x: unknown, max: number) => typeof x === 'string' && x.length <= max;
export function ficheValide(f: unknown): f is Fiche {
  const x = f as Fiche;
  return !!x && texte(x.nom, 40) && typeof x.hote === 'boolean' && texte(x.titre, 80) && nombre(x.bpm, 40, 260) && nombre(x.tonique, 0, 11) && texte(x.gamme, 20) && nombre(x.maj, 0, 1e14)
    && Array.isArray(x.pistes) && x.pistes.length <= 40 && x.pistes.every((t) => !!t && texte(t.id, 40) && texte(t.nom, 80) && (t.type === 'voix' || t.type === 'instru')
      && nombre(t.volume, 0, 4) && nombre(t.pan, -1, 1) && texte(t.preset, 80) && !!t.autopitch && Array.isArray(t.clips) && t.clips.length <= 200
      && t.clips.every((c) => !!c && texte(c.id, 40) && AUDIO.test(c.audioId) && nombre(c.debut, 0, 3600) && nombre(c.de, 0, 3600) && nombre(c.duree, 0, 3600)));
}
