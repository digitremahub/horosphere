import { isPaidPlan } from '@/lib/plans';
import { configure, db, erreur, prixStripe, site, stripe, utilisateur } from '@/lib/server';

export async function POST(req: Request) {
  if (!configure.comptes || !configure.paiement) return erreur('Le paiement ouvre bientôt.', 503);
  const u = await utilisateur();
  if (!u) return erreur('Connecte-toi pour choisir un forfait.', 401);
  const { plan } = await req.json().catch(() => ({}));
  if (!isPaidPlan(plan)) return erreur('Forfait inconnu.', 400);
  if (plan === u.plan) return erreur('Tu as déjà ce forfait.', 400);

  const s = stripe();
  const price_data = await prixStripe(s, plan);

  // Déjà abonné : on change la ligne de l'abonnement, sans en créer un second.
  if (isPaidPlan(u.plan) && u.stripe_subscription_id) {
    const sub = await s.subscriptions.retrieve(u.stripe_subscription_id);
    try {
      await s.subscriptions.update(sub.id, {
        items: [{ id: sub.items.data[0].id, price_data }],
        metadata: { userId: u.id, plan },
        proration_behavior: plan === 'pro' ? 'always_invoice' : 'create_prorations',
        payment_behavior: 'error_if_incomplete',
      });
    } catch (e) {
      console.error('Changement de forfait', e);
      return erreur('Le paiement a été refusé. Ton forfait actuel ne change pas.', 402);
    }
    return Response.json({ change: true });
  }

  let client = u.stripe_customer_id;
  if (!client) {
    client = (await s.customers.create({ email: u.email, metadata: { userId: u.id } }, { idempotencyKey: `client-${u.id}` })).id;
    await db()`UPDATE users SET stripe_customer_id = ${client} WHERE id = ${u.id}`;
  }
  const cs = await s.checkout.sessions.create({
    customer: client,
    mode: 'subscription',
    locale: 'fr',
    line_items: [{ price_data, quantity: 1 }],
    subscription_data: { metadata: { userId: u.id, plan } },
    success_url: `${site()}/?paiement=ok`,
    cancel_url: `${site()}/?paiement=annule`,
  });
  return Response.json({ url: cs.url });
}
