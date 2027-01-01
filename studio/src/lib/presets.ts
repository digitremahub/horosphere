// Presets de voix. Un nouveau style de musique = une nouvelle entrée dans
// GENRES + ses presets : aucun code audio à écrire.

import type { Track } from './project.ts';

export type GenreSlug = 'rap' | 'rnb' | 'afro' | 'pop' | 'reggaeton' | 'rock' | 'electro';

export const GENRES: { slug: GenreSlug; nom: string; disponible: boolean }[] = [
  { slug: 'rap', nom: 'Rap', disponible: true },
  { slug: 'rnb', nom: 'R&B', disponible: false },
  { slug: 'afro', nom: 'Afro', disponible: false },
  { slug: 'pop', nom: 'Pop', disponible: false },
  { slug: 'reggaeton', nom: 'Reggaeton', disponible: false },
  { slug: 'rock', nom: 'Rock', disponible: false },
  { slug: 'electro', nom: 'Électro', disponible: false },
];

export type VoicePreset = {
  slug: string;
  genre: GenreSlug;
  nom: string;
  description: string;
  gratuit: boolean;
  /** Réglage AutoPitch conseillé. force 0-1 ; vitesse en ms (0 = effet robot). */
  pitch: { actif: boolean; force: number; vitesse: number };
  coupeBas: number;
  coupeHaut?: number;
  /** [fréquence Hz, gain dB, Q] */
  eq: [number, number, number][];
  air: number;
  comp: { seuil: number; ratio: number; attaque: number; relache: number };
  saturation: number;
  largeur: number;
  /** Delay calé sur le tempo. temps en noires. */
  delay?: { temps: number; retour: number; niveau: number };
  reverb?: { duree: number; niveau: number };
  gain: number;
};

export const PRESETS: VoicePreset[] = [
  {
    slug: 'studio', genre: 'rap', nom: 'Studio', gratuit: true,
    description: 'Voix naturelle, pleine et devant. Le bon départ',
    pitch: { actif: false, force: 0.6, vitesse: 60 },
    coupeBas: 80, eq: [[280, -2.5, 0.9], [3600, 2, 0.8]], air: 3,
    comp: { seuil: -26, ratio: 3, attaque: 0.012, relache: 0.18 },
    saturation: 0.06, largeur: 0, delay: { temps: 1, retour: 0.2, niveau: 0.05 },
    reverb: { duree: 0.9, niveau: 0.05 }, gain: 1,
  },
  {
    slug: 'trap', genre: 'rap', nom: 'Trap', gratuit: true,
    description: 'Voix devant, autotune net, delay à la noire',
    pitch: { actif: true, force: 1, vitesse: 15 },
    coupeBas: 110, eq: [[300, -4, 1.1], [3200, 3, 0.9]], air: 4,
    comp: { seuil: -26, ratio: 5, attaque: 0.004, relache: 0.12 },
    saturation: 0.18, largeur: 0.15, delay: { temps: 1, retour: 0.28, niveau: 0.16 },
    reverb: { duree: 1.4, niveau: 0.1 }, gain: 1,
  },
  {
    slug: 'boombap', genre: 'rap', nom: 'Boom bap', gratuit: true,
    description: 'Voix brute et chaude, presque sans effet',
    pitch: { actif: false, force: 0.5, vitesse: 80 },
    coupeBas: 90, eq: [[180, 1.5, 0.8], [450, -2.5, 1], [2400, 2.5, 0.8]], air: 1,
    comp: { seuil: -22, ratio: 4, attaque: 0.01, relache: 0.18 },
    saturation: 0.2, largeur: 0, reverb: { duree: 0.5, niveau: 0.06 }, gain: 1,
  },
  {
    slug: 'drill', genre: 'rap', nom: 'Drill', gratuit: true,
    description: 'Sombre, serrée, attaque agressive',
    pitch: { actif: false, force: 0.7, vitesse: 40 },
    coupeBas: 120, eq: [[260, -3, 1], [1800, 2, 1.2], [4200, 4, 1]], air: 2,
    comp: { seuil: -30, ratio: 8, attaque: 0.002, relache: 0.08 },
    saturation: 0.18, largeur: 0.08, delay: { temps: 0.75, retour: 0.18, niveau: 0.1 },
    reverb: { duree: 0.9, niveau: 0.07 }, gain: 1,
  },
  {
    slug: 'clair', genre: 'rap', nom: 'Brute', gratuit: true,
    description: 'Presque rien d’ajouté, pour interlude ou parlé',
    pitch: { actif: false, force: 0.5, vitesse: 80 },
    coupeBas: 85, eq: [[320, -2, 1], [3000, 1.5, 0.8]], air: 2,
    comp: { seuil: -20, ratio: 3, attaque: 0.012, relache: 0.2 },
    saturation: 0.05, largeur: 0, gain: 1,
  },
  {
    slug: 'melo', genre: 'rap', nom: 'Mélo', gratuit: false,
    description: 'Rap chanté, autotune souple, grande reverb',
    pitch: { actif: true, force: 1, vitesse: 45 },
    coupeBas: 120, eq: [[350, -4, 1], [2800, 2, 0.8]], air: 6,
    comp: { seuil: -28, ratio: 4, attaque: 0.006, relache: 0.16 },
    saturation: 0.1, largeur: 0.35, delay: { temps: 0.5, retour: 0.35, niveau: 0.18 },
    reverb: { duree: 3, niveau: 0.24 }, gain: 0.95,
  },
  {
    slug: 'rage', genre: 'rap', nom: 'Rage', gratuit: false,
    description: 'Autotune robot, voix saturée et large',
    pitch: { actif: true, force: 1, vitesse: 0 },
    coupeBas: 130, eq: [[400, -3, 1], [2200, 4, 0.9]], air: 5,
    comp: { seuil: -34, ratio: 10, attaque: 0.002, relache: 0.07 },
    saturation: 0.7, largeur: 0.4, delay: { temps: 0.5, retour: 0.3, niveau: 0.14 },
    reverb: { duree: 1.8, niveau: 0.14 }, gain: 0.85,
  },
  {
    slug: 'adlibs', genre: 'rap', nom: 'Ad-libs', gratuit: false,
    description: 'Fond de scène : large, loin, filtré',
    pitch: { actif: true, force: 1, vitesse: 10 },
    coupeBas: 260, coupeHaut: 8500, eq: [[1500, 2, 0.8]], air: 0,
    comp: { seuil: -32, ratio: 8, attaque: 0.003, relache: 0.1 },
    saturation: 0.25, largeur: 0.7, delay: { temps: 0.75, retour: 0.42, niveau: 0.3 },
    reverb: { duree: 2.4, niveau: 0.28 }, gain: 0.7,
  },
  {
    slug: 'doubles', genre: 'rap', nom: 'Doubles', gratuit: false,
    description: 'Pour appuyer les fins de phase',
    pitch: { actif: true, force: 1, vitesse: 15 },
    coupeBas: 200, eq: [[400, -5, 1], [5000, 3, 0.9]], air: 3,
    comp: { seuil: -34, ratio: 10, attaque: 0.002, relache: 0.08 },
    saturation: 0.15, largeur: 0.6, reverb: { duree: 1.1, niveau: 0.1 }, gain: 0.65,
  },
  {
    slug: 'telephone', genre: 'rap', nom: 'Téléphone', gratuit: false,
    description: 'Intro ou pont façon répondeur',
    pitch: { actif: false, force: 0.5, vitesse: 40 },
    coupeBas: 480, coupeHaut: 3200, eq: [[1400, 6, 1.2]], air: 0,
    comp: { seuil: -30, ratio: 8, attaque: 0.003, relache: 0.1 },
    saturation: 0.6, largeur: 0, gain: 0.9,
  },
];

export const getPreset = (slug: string) => PRESETS.find((p) => p.slug === slug) ?? PRESETS[0];

/** Retouches possibles sur un preset. Tonalité en dB, le reste de 0 à 1. */
export type Reglages = Partial<Record<'grave' | 'medium' | 'aigu' | 'comp' | 'satu' | 'echo' | 'reverb' | 'largeur', number>>;

const ECHO_MAX = 0.5, REVERB_MAX = 0.5;
export const reglagesDe = (p: VoicePreset): Required<Reglages> => ({
  grave: 0, medium: 0, aigu: 0,
  comp: (-p.comp.seuil - 10) / 30, satu: p.saturation, largeur: p.largeur,
  echo: (p.delay?.niveau ?? 0) / ECHO_MAX, reverb: (p.reverb?.niveau ?? 0) / REVERB_MAX,
});

/** Applique les retouches. Ce qui n'est pas retouché reste celui du preset. */
export function regler(p: VoicePreset, r?: Reglages): VoicePreset {
  if (!r) return p;
  const q: VoicePreset = { ...p, eq: [...p.eq] };
  if (r.grave) q.eq.push([180, r.grave, 0.7]);
  if (r.medium) q.eq.push([1500, r.medium, 0.7]);
  if (r.aigu) q.air = p.air + r.aigu;
  if (r.comp !== undefined) q.comp = { ...p.comp, seuil: -10 - 30 * r.comp, ratio: 1 + 9 * r.comp };
  if (r.satu !== undefined) q.saturation = r.satu;
  if (r.largeur !== undefined) q.largeur = r.largeur;
  if (r.echo !== undefined) q.delay = r.echo ? { temps: 1, retour: 0.28, ...p.delay, niveau: r.echo * ECHO_MAX } : undefined;
  if (r.reverb !== undefined) q.reverb = r.reverb ? { duree: 1.4, ...p.reverb, niveau: r.reverb * REVERB_MAX } : undefined;
  return q;
}

/** Preset gardé par l'utilisateur, avec nettoyage et AutoPitch. */
export type MonPreset = { id: string; nom: string } & Pick<Track, 'preset' | 'reglages' | 'effets' | 'autopitch' | 'propre'>;

export type Mastering = {
  slug: string; nom: string; gratuit: boolean;
  grave: number; aigu: number; seuil: number; ratio: number; pousse: number;
};
export const MASTERINGS: Mastering[] = [
  { slug: 'naturel', nom: 'Naturel', gratuit: true, grave: 0, aigu: 1, seuil: -14, ratio: 2, pousse: 1.1 },
  { slug: 'fort', nom: 'Fort', gratuit: false, grave: 1.5, aigu: 2.5, seuil: -20, ratio: 4, pousse: 1.7 },
  { slug: 'chaud', nom: 'Chaud', gratuit: false, grave: 3, aigu: -1, seuil: -18, ratio: 3, pousse: 1.4 },
];
/** Écoute en direct des projets en mastering auto : proche du master, sans attendre le calcul. */
const DIRECT: Mastering = { slug: 'direct', nom: '', gratuit: true, grave: 0, aigu: 1, seuil: -18, ratio: 2.5, pousse: 1.5 };
export const getMastering = (s: string) => MASTERINGS.find((m) => m.slug === s) ?? (s.startsWith('auto') ? DIRECT : MASTERINGS[0]);

export const NOTES = ['Do', 'Do♯', 'Ré', 'Ré♯', 'Mi', 'Fa', 'Fa♯', 'Sol', 'Sol♯', 'La', 'La♯', 'Si'];
