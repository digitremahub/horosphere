import { createHmac, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import postgres from 'postgres';
import Stripe from 'stripe';
import { PLANS, type PlanSlug } from './plans.ts';

const g = globalThis as unknown as { __cabineSql?: postgres.Sql };

export const configure = {
  comptes: Boolean(process.env.DATABASE_URL && process.env.SESSION_SECRET),
  video: Boolean(process.env.FAL_KEY),
  paiement: Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET),
};

export function db(): postgres.Sql {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL manquante');
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
  return (g.__cabineSql ??= postgres(url, { prepare: false, ssl: local ? false : 'require', max: 5 }));
}

export const stripe = () => new Stripe(process.env.STRIPE_SECRET_KEY!);

export const erreur = (message: string, status: number) => Response.json({ erreur: message }, { status });

export function signer(s: string) {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error('SESSION_SECRET manquante');
  return createHmac('sha256', secret).update(s).digest('base64url');
}
export const egal = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

const COOKIE = 'cabine_session';
const DUREE = 60 * 60 * 24 * 60;

export async function ouvrirSession(userId: string) {
  const corps = `${userId}.${Math.floor(Date.now() / 1000) + DUREE}`;
  (await cookies()).set(COOKIE, `${corps}.${signer(`session:${corps}`)}`, {
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: DUREE,
  });
}
export const fermerSession = async () => { (await cookies()).delete(COOKIE); };

export type User = { id: string; email: string; plan: PlanSlug; stripe_customer_id: string | null; stripe_subscription_id: string | null };

export async function utilisateur(): Promise<User | null> {
  if (!configure.comptes) return null;
  const [id, exp, sig] = ((await cookies()).get(COOKIE)?.value ?? '').split('.');
  if (!id || !exp || !sig) return null;
  if (!egal(sig, signer(`session:${id}.${exp}`)) || Number(exp) < Date.now() / 1000) return null;
  const [u] = await db()<User[]>`SELECT id, email, plan, stripe_customer_id, stripe_subscription_id FROM users WHERE id = ${id}`;
  return u ?? null;
}

/** Clips IA déjà décomptés : sur le mois en payant, depuis toujours en gratuit. */
export async function clipsUtilises(sql: postgres.Sql, u: Pick<User, 'id' | 'plan'>): Promise<number> {
  const [r] = u.plan === 'gratuit'
    ? await sql`SELECT count(*)::int AS n FROM clips WHERE user_id = ${u.id} AND statut <> 'echec'`
    : await sql`SELECT count(*)::int AS n FROM clips WHERE user_id = ${u.id} AND statut <> 'echec' AND created_at >= date_trunc('month', now())`;
  return r.n;
}

export const site = () => process.env.SITE_URL || 'http://localhost:3000';

/** Crée au besoin le produit Stripe du forfait, et décrit son prix mensuel. */
export async function prixStripe(s: Stripe, plan: 'studio' | 'pro') {
  const id = `cabine_${plan}`;
  try {
    await s.products.retrieve(id);
  } catch (e) {
    if ((e as Stripe.errors.StripeError).code !== 'resource_missing') throw e;
    await s.products.create({ id, name: `Cabine ${PLANS[plan].nom}` });
  }
  return { product: id, currency: 'eur', unit_amount: PLANS[plan].prixCentimes, recurring: { interval: 'month' as const }, tax_behavior: 'inclusive' as const };
}
