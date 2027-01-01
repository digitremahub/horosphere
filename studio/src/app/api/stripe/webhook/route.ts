import type Stripe from 'stripe';
import { isPaidPlan } from '@/lib/plans';
import { configure, db, erreur, stripe } from '@/lib/server';

export async function POST(req: Request) {
  if (!configure.comptes || !configure.paiement) return erreur('Webhook non configuré.', 503);
  const s = stripe();
  let ev: Stripe.Event;
  try {
    ev = s.webhooks.constructEvent(await req.text(), req.headers.get('stripe-signature') ?? '', process.env.STRIPE_WEBHOOK_SECRET!);
  } catch {
    return erreur('Signature invalide.', 400);
  }
  if (!ev.type.startsWith('customer.subscription.')) return Response.json({ ok: true });

  // On relit l'abonnement : l'ordre d'arrivée et les doublons n'ont plus d'effet.
  const sub = await s.subscriptions.retrieve((ev.data.object as Stripe.Subscription).id);
  const { userId, plan } = sub.metadata;
  if (!userId || !isPaidPlan(plan)) return Response.json({ ok: true });
  const actif = ['active', 'trialing', 'past_due'].includes(sub.status);
  if (actif) {
    await db()`UPDATE users SET plan = ${plan}, stripe_subscription_id = ${sub.id} WHERE id = ${userId}`;
  } else {
    // La fin d'un ancien abonnement ne doit pas couper le nouveau.
    await db()`UPDATE users SET plan = 'gratuit', stripe_subscription_id = NULL WHERE id = ${userId} AND stripe_subscription_id = ${sub.id}`;
  }
  return Response.json({ ok: true });
}
