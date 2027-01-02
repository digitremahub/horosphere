import { collabActive } from '@/lib/collab-stockage';
import { clipsUtilises, configure, db, estProprietaire, utilisateur } from '@/lib/server';

export async function GET() {
  const u = await utilisateur();
  return Response.json({
    email: u?.email ?? null,
    plan: (await estProprietaire()) ? 'pro' : u?.plan ?? 'gratuit',
    clipsUtilises: u ? await clipsUtilises(db(), u) : 0,
    configure: { ...configure, collab: collabActive() },
  }, { headers: { 'cache-control': 'no-store' } });
}
