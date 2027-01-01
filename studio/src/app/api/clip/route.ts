import { PLANS } from '@/lib/plans';
import { clipsUtilises, configure, db, erreur, utilisateur, type User } from '@/lib/server';

const CADRE =
  'Cinematic music video background loop, vertical composition with the subject centered, slow continuous camera move, no text, no logos, no recognizable face: any person is seen from behind, in silhouette or masked. Scene: ';

export async function POST(req: Request) {
  if (!configure.comptes || !configure.video) return erreur("La vidéo IA n'est pas encore activée.", 503);
  const u = await utilisateur();
  if (!u) return erreur('Connecte-toi pour créer un clip IA.', 401);
  const body = await req.json().catch(() => ({}));
  const prompt = String(body.prompt ?? '').trim().slice(0, 500);
  if (prompt.length < 5) return erreur('Décris la scène en quelques mots.', 400);

  // Réservation sous verrou : deux appuis simultanés ne dépassent pas le quota.
  const resa = await db().begin(async (tx) => {
    const sql = tx as unknown as ReturnType<typeof db>;
    const [frais] = await sql<Pick<User, 'id' | 'plan'>[]>`SELECT id, plan FROM users WHERE id = ${u.id} FOR UPDATE`;
    const plan = PLANS[frais.plan];
    if ((await clipsUtilises(sql, frais)) >= plan.clipsIA) {
      return { erreur: plan.slug === 'gratuit' ? 'Ton clip IA offert est utilisé. Le forfait Studio en donne 5 par mois.' : `Tes ${plan.clipsIA} clips IA du mois sont utilisés.`, status: 402 };
    }
    if (plan.slug === 'gratuit') {
      await sql`SELECT pg_advisory_xact_lock(7301)`;
      const [j] = await sql`SELECT count(*)::int AS n FROM clips WHERE plan = 'gratuit' AND statut <> 'echec' AND created_at > now() - interval '1 day'`;
      if (j.n >= Number(process.env.CLIPS_GRATUITS_PAR_JOUR ?? 50)) return { erreur: "Les clips offerts du jour sont partis. Reviens demain, ou utilise les visuels animés.", status: 429 };
    }
    const [c] = await sql`INSERT INTO clips (user_id, plan, prompt) VALUES (${u.id}, ${plan.slug}, ${prompt}) RETURNING id`;
    return { id: c.id as string };
  });
  if ('erreur' in resa) return erreur(resa.erreur!, resa.status!);

  try {
    const base = process.env.FAL_QUEUE_URL || 'https://queue.fal.run';
    const r = await fetch(`${base}/${process.env.FAL_MODEL || 'fal-ai/ltx-2.3/text-to-video/fast'}`, {
      method: 'POST',
      headers: { authorization: `Key ${process.env.FAL_KEY}`, 'content-type': 'application/json' },
      // Le coût par clip (lib/plans.ts) dépend de ces deux valeurs.
      body: JSON.stringify({ prompt: CADRE + prompt, duration: 6, resolution: '1080p', aspect_ratio: '9:16', generate_audio: false }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!r.ok) throw new Error(`fal ${r.status} ${(await r.text()).slice(0, 300)}`);
    const q = await r.json();
    await db()`UPDATE clips SET status_url = ${q.status_url}, response_url = ${q.response_url} WHERE id = ${resa.id}`;
    return Response.json({ id: resa.id });
  } catch (e) {
    console.error('Création de clip', e);
    await db()`UPDATE clips SET statut = 'echec' WHERE id = ${resa.id}`;
    return erreur("Le générateur n'a pas répondu. Ce clip n'est pas décompté, réessaie.", 502);
  }
}
