import { configure, erreur, site, stripe, utilisateur } from '@/lib/server';

export async function POST() {
  const u = await utilisateur();
  if (!configure.paiement || !u?.stripe_customer_id) return erreur('Aucun abonnement à gérer.', 400);
  const p = await stripe().billingPortal.sessions.create({ customer: u.stripe_customer_id, return_url: site(), locale: 'fr' });
  return Response.json({ url: p.url });
}
