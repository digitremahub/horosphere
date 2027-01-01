import { randomInt } from 'node:crypto';
import { configure, db, erreur, signer } from '@/lib/server';

export async function POST(req: Request) {
  if (!configure.comptes) return erreur('Les comptes ne sont pas encore ouverts.', 503);
  const body = await req.json().catch(() => ({}));
  const email = String(body.email ?? '').trim().toLowerCase();
  if (email.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return erreur('Cette adresse e-mail est incomplète.', 400);

  const sql = db();
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'inconnue';
  const [n] = await sql`
    SELECT count(*) FILTER (WHERE email = ${email} AND created_at > now() - interval '15 minutes')::int AS mail,
           count(*) FILTER (WHERE ip = ${ip} AND created_at > now() - interval '1 hour')::int AS ip
    FROM login_codes WHERE (email = ${email} OR ip = ${ip}) AND created_at > now() - interval '1 hour'`;
  if (n.mail >= 3 || n.ip >= 15) return erreur('Trop de codes demandés. Réessaie dans 15 minutes.', 429);

  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  await sql`INSERT INTO login_codes (email, ip, code_hash) VALUES (${email}, ${ip}, ${signer(`code:${email}:${code}`)})`;

  if (!process.env.RESEND_API_KEY) {
    if (process.env.NODE_ENV === 'production') return erreur("L'envoi d'e-mails n'est pas configuré.", 503);
    console.log(`[dev] code de connexion : ${code}`);
    return Response.json({ ok: true });
  }
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM, to: email, subject: `${code} est ton code Cabine`,
      text: `Ton code de connexion : ${code}\nIl marche pendant 10 minutes.\n\nSi tu n'as rien demandé, ignore cet e-mail.`,
    }),
  });
  if (!r.ok) {
    console.error('Resend', r.status, await r.text());
    return erreur("L'e-mail n'est pas parti. Réessaie dans un instant.", 502);
  }
  return Response.json({ ok: true });
}
