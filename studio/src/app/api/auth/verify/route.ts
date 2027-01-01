import { configure, db, egal, erreur, ouvrirSession, signer } from '@/lib/server';

export async function POST(req: Request) {
  if (!configure.comptes) return erreur('Les comptes ne sont pas encore ouverts.', 503);
  const body = await req.json().catch(() => ({}));
  const email = String(body.email ?? '').trim().toLowerCase();
  const code = String(body.code ?? '').replace(/\s/g, '');
  const sql = db();
  // L'essai est compté avant la comparaison, pour résister aux requêtes parallèles.
  const [l] = await sql`
    UPDATE login_codes SET essais = essais + 1
    WHERE id = (SELECT id FROM login_codes WHERE email = ${email} ORDER BY id DESC LIMIT 1)
      AND NOT utilise AND essais < 5 AND created_at > now() - interval '10 minutes'
    RETURNING id, code_hash`;
  if (!l || !egal(l.code_hash, signer(`code:${email}:${code}`))) return erreur('Code faux ou expiré. Vérifie-le ou demandes-en un autre.', 400);
  const [pris] = await sql`UPDATE login_codes SET utilise = true WHERE id = ${l.id} AND NOT utilise RETURNING id`;
  if (!pris) return erreur('Ce code a déjà servi.', 400);
  const [u] = await sql`INSERT INTO users (email) VALUES (${email}) ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email RETURNING id`;
  await ouvrirSession(u.id);
  return Response.json({ ok: true });
}
