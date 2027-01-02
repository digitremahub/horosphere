// Morceau à deux. Le lien d'invitation porte un identifiant de 128 bits tiré au
// hasard : qui l'a peut lire et participer, sans compte.
//   GET  /api/collab/<salon>                          les fiches des deux artistes
//   PUT  /api/collab/<salon>/<moi>                    ma fiche
//   HEAD /api/collab/<salon>/audio/<prise>            nombre de morceaux présents
//   GET/PUT /api/collab/<salon>/audio/<prise>/<n>     un morceau de prise
import { AUDIO, ficheValide, ID, MAX_MORCEAUX, MAX_SALON, MORCEAU, type Fiche } from '@/lib/collab';
import { collabActive, ecrire, lire, lister, menage } from '@/lib/collab-stockage';
import { erreur } from '@/lib/server';

type Ctx = { params: Promise<{ chemin: string[] }> };
const pasLa = () => erreur('La collaboration n’est pas encore activée.', 503);
const sansCache = { 'cache-control': 'no-store' };

async function route(ctx: Ctx) {
  const [salon, b, c, d, ...trop] = (await ctx.params).chemin;
  if (!ID.test(salon) || trop.length) return null;
  const audio = b === 'audio' && AUDIO.test(c ?? '');
  const n = audio && /^\d{1,2}$/.test(d ?? '') && +d < MAX_MORCEAUX ? +d : null;
  return { salon, moi: !c && ID.test(b ?? '') ? b : null, audio: audio ? c : null, n, racine: b === undefined };
}
const fiches = async (salon: string) => (await lister(`salons/${salon}/artistes/`)).map((f) => f.chemin);

export async function GET(_: Request, ctx: Ctx) {
  if (!collabActive()) return pasLa();
  const r = await route(ctx);
  if (r?.audio && r.n !== null) {
    const x = await lire(`salons/${r.salon}/audio/${r.audio}/${r.n}`);
    return x ? new Response(x as Uint8Array<ArrayBuffer>, { headers: { 'content-type': 'application/octet-stream', ...sansCache } }) : erreur('Prise introuvable.', 404);
  }
  if (!r?.racine) return erreur('Introuvable.', 404);
  const artistes: Record<string, Fiche> = {};
  for (const chemin of await fiches(r.salon)) {
    const x = await lire(chemin);
    if (x) artistes[chemin.split('/').pop()!.replace('.json', '')] = JSON.parse(new TextDecoder().decode(x));
  }
  return Object.keys(artistes).length ? Response.json({ artistes }, { headers: sansCache }) : erreur('Cette collaboration n’existe plus.', 404);
}

export async function HEAD(_: Request, ctx: Ctx) {
  if (!collabActive()) return new Response(null, { status: 503 });
  const r = await route(ctx);
  if (!r?.audio) return new Response(null, { status: 404 });
  const l = await lister(`salons/${r.salon}/audio/${r.audio}/`);
  return new Response(null, { headers: { 'x-morceaux': String(l.length), ...sansCache } });
}

export async function PUT(req: Request, ctx: Ctx) {
  if (!collabActive()) return pasLa();
  const r = await route(ctx);
  if (!r || (!r.moi && !(r.audio && r.n !== null))) return erreur('Introuvable.', 404);
  if (Number(req.headers.get('content-length') ?? 0) > MORCEAU) return erreur('Envoi trop lourd.', 413);
  const corps = new Uint8Array(await req.arrayBuffer());
  if (!corps.length || corps.length > MORCEAU) return erreur('Envoi trop lourd.', 413);

  if (r.moi) {
    let f: unknown;
    try { f = JSON.parse(new TextDecoder().decode(corps)); } catch { return erreur('Fiche illisible.', 400); }
    if (!ficheValide(f)) return erreur('Fiche illisible.', 400);
    const la = await fiches(r.salon), mienne = `salons/${r.salon}/artistes/${r.moi}.json`;
    if (!la.includes(mienne) && la.length >= 2) return erreur('Ce morceau a déjà ses deux artistes.', 409);
    if (!la.length) await menage().catch((e) => console.error('Ménage des salons', e));
    await ecrire(mienne, corps);
    return Response.json({ ok: true });
  }
  // Une prise n'entre que dans un salon ouvert, et le salon a une taille limite.
  const tout = await lister(`salons/${r.salon}/`);
  if (!tout.some((f) => f.chemin.includes('/artistes/'))) return erreur('Cette collaboration n’existe plus.', 404);
  if (tout.reduce((s, f) => s + f.taille, 0) + corps.length > MAX_SALON) return erreur('Ce morceau partagé est plein.', 413);
  await ecrire(`salons/${r.salon}/audio/${r.audio}/${r.n}`, corps);
  return Response.json({ ok: true });
}
