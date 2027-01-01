import { db, erreur, utilisateur } from '@/lib/server';

// La vidéo passe par notre domaine : sinon le navigateur interdit de la
// dessiner dans le canvas qui fabrique le clip final.
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = await utilisateur();
  if (!u) return erreur('Connecte-toi.', 401);
  const [c] = /^[0-9a-f-]{36}$/.test(id) ? await db()`SELECT video_url FROM clips WHERE id = ${id} AND user_id = ${u.id} AND statut = 'pret'` : [];
  if (!c) return erreur('Clip introuvable.', 404);
  const r = await fetch(c.video_url);
  if (!r.ok || !r.body) return erreur("La vidéo n'est plus disponible.", 502);
  return new Response(r.body, { headers: { 'content-type': 'video/mp4', 'cache-control': 'private, max-age=86400' } });
}
