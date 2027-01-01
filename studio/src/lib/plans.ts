// Source unique des forfaits : l'interface, le contrôle des quotas côté
// serveur, Stripe et le test de rentabilité lisent tous ce fichier.

export type PlanSlug = 'gratuit' | 'studio' | 'pro';

export type Plan = {
  slug: PlanSlug;
  nom: string;
  prixCentimes: number;
  projets: number;
  pistes: number;
  tousPresets: boolean;
  wav: boolean;
  /** Clips IA inclus par mois. Aucun en gratuit : la pub ne couvre pas leur coût. */
  clipsIA: number;
  dureeClipMax: number;
  filigrane: boolean;
  pubs: boolean;
};

export const PLANS: Record<PlanSlug, Plan> = {
  gratuit: {
    slug: 'gratuit', nom: 'Gratuit', prixCentimes: 0,
    projets: 3, pistes: 6, tousPresets: false, wav: false,
    clipsIA: 0, dureeClipMax: 30, filigrane: true, pubs: true,
  },
  studio: {
    slug: 'studio', nom: 'Studio', prixCentimes: 499,
    projets: Infinity, pistes: 16, tousPresets: true, wav: true,
    clipsIA: 5, dureeClipMax: 60, filigrane: false, pubs: false,
  },
  pro: {
    slug: 'pro', nom: 'Pro', prixCentimes: 999,
    projets: Infinity, pistes: 32, tousPresets: true, wav: true,
    clipsIA: 12, dureeClipMax: 180, filigrane: false, pubs: false,
  },
};

export const isPaidPlan = (s: unknown): s is 'studio' | 'pro' => s === 'studio' || s === 'pro';

// --- Rentabilité -----------------------------------------------------------
// Une boucle IA = 6 s en 1080p à 0,06 $/s (LTX-2.3 Fast), soit 0,36 $. On compte 1 $ = 1 €
// pour garder une marge de sécurité sur le change et les hausses de tarif.
export const COUT_CLIP_IA = 0.36;
export const TVA = 0.2;
const stripe = (ttc: number) => ttc * 0.015 + 0.25;

/** Marge mensuelle en euros si l'abonné consomme TOUS ses clips IA. */
export function margePireCas(plan: Plan): number {
  const ttc = plan.prixCentimes / 100;
  return ttc / (1 + TVA) - stripe(ttc) - plan.clipsIA * COUT_CLIP_IA;
}
