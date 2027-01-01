import { db, erreur, utilisateur } from '@/lib/server';

const UUID = /^[0-9a-f-]{36}$/;

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = await utilisateur();
  if (!u) return erreur('Connecte-toi.', 401);
  const sql = db();
  const [c] = UUID.test(id) ? await sql`SELECT *, created_at < now() - interval '20 minutes' AS vieux FROM clips WHERE id = ${id} AND user_id = ${u.id}` : [];
  if (!c) return erreur('Clip introuvable.', 404);
  if (c.statut !== 'en_cours') return Response.json({ statut: c.statut });

  const echec = async () => {
    await sql`UPDATE clips SET statut = 'echec' WHERE id = ${id} AND statut = 'en_cours'`;
    return Response.json({ statut: 'echec' });
  };
  if (!c.status_url) return c.vieux ? echec() : Response.json({ statut: 'en_cours' });

  const headers = { authorization: `Key ${process.env.FAL_KEY}` };
  try {
    const s = await fetch(c.status_url, { headers, signal: AbortSignal.timeout(10_000) });
    const etat = s.ok ? (await s.json()).status : null;
    if (etat !== 'COMPLETED') return c.vieux ? echec() : Response.json({ statut: 'en_cours' });
    const r = await fetch(c.response_url, { headers, signal: AbortSignal.timeout(10_000) });
    if (r.status >= 500 && !c.vieux) return Response.json({ statut: 'en_cours' });
    const url = r.ok ? (await r.json()).video?.url : null;
    if (!url) return echec();
    await sql`UPDATE clips SET statut = 'pret', video_url = ${url} WHERE id = ${id}`;
    return Response.json({ statut: 'pret' });
  } catch (e) {
    console.error('Suivi de clip', e);
    return Response.json({ statut: 'en_cours' });
  }
}
