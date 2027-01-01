import { cleProprietaireValide, ouvrirAccesProprietaire } from '@/lib/server';

// Lien secret du propriétaire : /api/proprietaire?cle=… passe cet appareil en
// Pro, sans compte. Pour révoquer tous les accès : changer PROPRIETAIRE_CLE.
export async function GET(req: Request) {
  const cle = new URL(req.url).searchParams.get('cle') ?? '';
  if (!cleProprietaireValide(cle)) return new Response('Lien invalide.', { status: 404 });
  await ouvrirAccesProprietaire();
  return new Response(null, { status: 303, headers: { location: '/', 'referrer-policy': 'no-referrer', 'cache-control': 'no-store' } });
}
