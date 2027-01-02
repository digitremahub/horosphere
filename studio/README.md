# Cabine (nom provisoire)

Studio d'enregistrement de rap sur téléphone, sur le modèle de BandLab. Application
indépendante d'Horosphère : ses propres dépendances, sa base et son déploiement.

```bash
npm install
npm run dev        # le studio marche sans aucune variable d'environnement
npm test           # AutoPitch et rentabilité des forfaits
```

## Mise en ligne

1. Vercel : nouveau projet sur ce dépôt, **Root Directory = `studio`**.
2. Base Postgres dédiée, puis `psql "$DATABASE_URL" -f db/schema.sql`.
3. Variables de `.env.example`. Chaque service s'active quand ses clés sont là :
   comptes (`DATABASE_URL`, `SESSION_SECRET`, `RESEND_API_KEY`, `EMAIL_FROM`), vidéo IA (`FAL_KEY`),
   abonnements (`STRIPE_*`, `SITE_URL`), publicité (`NEXT_PUBLIC_ADSENSE_*`).
4. Webhook Stripe vers `/api/stripe/webhook`, événements `customer.subscription.*`.
   Les produits Stripe sont créés au premier achat.

Le micro exige HTTPS (ou `localhost`).

## Organisation

- `src/audio/` : AutoPitch (`pitch.ts`), effets (`chain.ts`), lecture, prise et mixage
  (`engine.ts`), instrus synthétisées (`beats.ts`), MP3 et WAV, stockage sur le téléphone.
- `src/lib/presets.ts` : presets et styles (volumes égalisés sur de vraies voix ; « Original » ne traite rien). Ajouter un style = ajouter des données ici.
- `src/lib/plans.ts` : forfaits, quotas et calcul de marge.
- `src/components/` : interface. `visuels.ts` dessine les décors animés gratuits.

## Rentabilité

| | Gratuit | Studio | Pro |
|---|---|---|---|
| Prix TTC par mois | 0 € | 4,99 € | 9,99 € |
| Hors TVA (20 %) | | 4,16 € | 8,33 € |
| Frais de carte (1,5 % + 0,25 €) | | 0,32 € | 0,40 € |
| Clips IA, quota épuisé (0,36 € pièce) | aucun | 1,80 € | 4,32 € |
| **Reste au pire** | **0 €, plus la pub** | **2,03 €** | **3,61 €** |

Hypothèses : 0,06 $ par seconde de vidéo (LTX-2.3 Fast sur fal.ai, janvier 2027), 1 $ compté 1 €, carte européenne. Ne sont pas
comptés : hébergement, e-mails, frais Stripe Billing, commission des stores (15 à 30 %).
L'audio est traité sur le téléphone et ne coûte rien au serveur.

## Limites connues

- Nombre de projets et presets sont contrôlés dans le navigateur ; seuls les clips IA, qui
  coûtent de l'argent, sont contrôlés par le serveur.
- Les projets ne sont pas synchronisés entre appareils.
- L'AutoPitch s'applique après la prise, pas dans le casque pendant l'enregistrement.
- Partage : menu du téléphone. La publication directe demande une validation de l'app par
  TikTok, Meta et Google.

## Son et montage

- `src/audio/nettoyage.ts` : RNNoise (`public/rnnoise.wasm`, Apache-2.0) repère la voix, `profond.ts` passe DeepFilterNet3 (`public/voix-profonde.bin`, MIT, 12 Mo gardés sur l'appareil) avec un dosage selon le bruit, ou à défaut un filtre spectral, puis dé-esseur et volume régulier, appliqués dans `voix.worker.ts` avant l'AutoPitch. La prise brute n'est jamais modifiée.
- `src/lib/edition.ts` : montage non destructif (déplacer, couper, rogner, dupliquer).
- `/api/proprietaire?cle=…` : passe un navigateur en Pro. La clé est dans `PROPRIETAIRE_CLE`, jamais dans le dépôt.

## À deux

Deux artistes partagent un morceau par un lien `/#collab=…`, sans compte. Chacun ne publie que ses pistes ; les prises voyagent sans perte (16 bits, gzip) dans un stockage Vercel Blob privé. Les morceaux sans activité depuis 60 jours sont effacés. Sans stockage configuré, le bouton n’apparaît pas.
