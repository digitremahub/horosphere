import { fermerSession } from '@/lib/server';

export async function POST() {
  await fermerSession();
  return Response.json({ ok: true });
}
