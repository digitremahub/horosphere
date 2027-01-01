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
  eq: [number, number, number, ('grave' | 'medium')?][];
  air: number;
  airF?: number;
  comp: { seuil: number; ratio: number; attaque: number; relache: number; genou?: number };
  saturation: number;
  largeur: number;
  /** Delay calé sur le tempo. temps en noires. */
  delay?: { temps: number; retour: number; niveau: number; bas?: number; haut?: number; pingpong?: boolean };
  reverb?: { duree: number; niveau: number; pre?: number; bas?: number; haut?: number };
  gain: number;
  plus?: Record<Plus, number>;
  /** Instru : aucun traitement tant qu'on ne touche à rien. */
  neutre?: boolean;
  /** Voix : le nettoyage est coupé aussi, on entend la prise d'origine. */
  brut?: boolean;
};

const PLUS: Record<Plus, number> = {
  melange: 1, distType: 0, distTon: 20000, chorus: 0, chorusVitesse: 0.8, chorusProf: 0.5, chorusDelai: 15, chorusRetour: 0,
  phaser: 0, phaserVitesse: 0.5, trem: 0, tremTemps: 0.5, pano: 0, panoTemps: 2,
};
/** Point de départ d'une instru. */
export const NEUTRE: VoicePreset = {
  slug: 'neutre', genre: 'rap', nom: 'Instru', description: '', gratuit: true, pitch: { actif: false, force: 0, vitesse: 0 },
  coupeBas: 20, eq: [], air: 0, comp: { seuil: -10, ratio: 1, attaque: 0.01, relache: 0.15 }, saturation: 0, largeur: 0, gain: 1, neutre: true,
};

// La voix arrive déjà nettoyée, éclaircie et régulière : un preset donne un
// caractère, il ne corrige pas. Tous les sons de voix principale sortent au même
// volume (`gain`, mesuré sur de vraies voix), sinon le plus fort semble le meilleur.
export const PRESETS: VoicePreset[] = [
  {
    ...NEUTRE, slug: 'original', nom: 'Original', brut: true,
    description: 'Ta prise telle que le micro l’a captée, sans aucun traitement. À modifier comme tu veux',
  },
  {
    slug: 'studio', genre: 'rap', nom: 'Studio', gratuit: true,
    description: 'Nette, naturelle et devant. Le bon départ',
    pitch: { actif: false, force: 0.6, vitesse: 60 },
    coupeBas: 80, eq: [[260, -1.5, 0.9], [3200, 1, 0.8]], air: 0.5,
    comp: { seuil: -24, ratio: 2.5, attaque: 0.015, relache: 0.18, genou: 12 },
    saturation: 0.05, largeur: 0, reverb: { duree: 0.7, niveau: 0.16, pre: 0.015, bas: 400, haut: 8000 }, gain: 0.99,
  },
  {
    slug: 'trap', genre: 'rap', nom: 'Trap', gratuit: true,
    description: 'Autotune net, voix brillante, écho qui passe de gauche à droite',
    pitch: { actif: true, force: 1, vitesse: 15 },
    coupeBas: 110, eq: [[300, -3, 1], [3000, 2, 0.9]], air: 1,
    comp: { seuil: -28, ratio: 4, attaque: 0.005, relache: 0.11, genou: 6 },
    saturation: 0.12, largeur: 0.12, delay: { temps: 1, retour: 0.3, niveau: 0.14, bas: 500, haut: 4000, pingpong: true },
    reverb: { duree: 1.5, niveau: 0.16, pre: 0.03, bas: 450, haut: 7000 }, gain: 1.08,
  },
  {
    slug: 'boombap', genre: 'rap', nom: 'Boom bap', gratuit: true,
    description: 'Chaude et granuleuse, au sec, comme sur bande',
    pitch: { actif: false, force: 0.5, vitesse: 80 },
    coupeBas: 75, coupeHaut: 11000, eq: [[170, 2.5, 0.8], [480, -2, 1], [1900, 1.5, 0.8]], air: -1.5,
    comp: { seuil: -22, ratio: 3.5, attaque: 0.02, relache: 0.16, genou: 10 },
    saturation: 0.28, largeur: 0, reverb: { duree: 0.4, niveau: 0.2, bas: 300, haut: 4500 }, gain: 0.65,
  },
  {
    slug: 'drill', genre: 'rap', nom: 'Drill', gratuit: true,
    description: 'Sombre et collée à l’oreille, attaque dure, écho court',
    pitch: { actif: false, force: 0.7, vitesse: 40 },
    coupeBas: 120, eq: [[220, 1, 1], [420, -3, 1], [1700, 2.5, 1.1]], air: -3.5,
    comp: { seuil: -32, ratio: 7, attaque: 0.003, relache: 0.07, genou: 4 },
    saturation: 0.18, largeur: 0.06, delay: { temps: 0.75, retour: 0.15, niveau: 0.09, bas: 600, haut: 2500 },
    reverb: { duree: 0.9, niveau: 0.16, pre: 0.01, bas: 400, haut: 4000 }, gain: 1.12,
  },
  {
    slug: 'clair', genre: 'rap', nom: 'Naturel', gratuit: true,
    description: 'Ta voix nettoyée, à peine tenue. Pour un interlude ou du parlé',
    pitch: { actif: false, force: 0.5, vitesse: 80 },
    coupeBas: 70, eq: [[300, -1, 1]], air: 0,
    comp: { seuil: -20, ratio: 2, attaque: 0.02, relache: 0.22, genou: 15 },
    saturation: 0, largeur: 0, gain: 0.97,
  },
  {
    slug: 'melo', genre: 'rap', nom: 'Mélo', gratuit: false,
    description: 'Rap chanté : autotune souple, voix doublée, grande pièce derrière',
    pitch: { actif: true, force: 0.9, vitesse: 45 },
    coupeBas: 110, eq: [[320, -2.5, 1], [2600, 1.5, 0.8]], air: 1.5,
    comp: { seuil: -26, ratio: 3, attaque: 0.01, relache: 0.18, genou: 12 },
    saturation: 0.06, largeur: 0.15, delay: { temps: 0.5, retour: 0.3, niveau: 0.12, bas: 500, haut: 3500, pingpong: true },
    reverb: { duree: 2.6, niveau: 0.34, pre: 0.045, bas: 450, haut: 7500 }, plus: { ...PLUS, chorus: 0.2, chorusVitesse: 0.6, chorusProf: 0.35 }, gain: 0.95,
  },
  {
    slug: 'rage', genre: 'rap', nom: 'Rage', gratuit: false,
    description: 'Autotune robot, voix saturée et élargie',
    pitch: { actif: true, force: 1, vitesse: 0 },
    coupeBas: 130, eq: [[380, -3, 1], [2000, 2.5, 0.9]], air: -2.5,
    comp: { seuil: -30, ratio: 6, attaque: 0.003, relache: 0.08, genou: 4 },
    saturation: 0.6, largeur: 0.25, delay: { temps: 0.5, retour: 0.25, niveau: 0.1, bas: 600, haut: 3500, pingpong: true },
    reverb: { duree: 1.6, niveau: 0.2, pre: 0.02, bas: 500, haut: 6000 }, plus: { ...PLUS, distTon: 6000 }, gain: 0.41,
  },
  {
    slug: 'adlibs', genre: 'rap', nom: 'Ad-libs', gratuit: false,
    description: 'Derrière la voix principale : large, loin, filtrée',
    pitch: { actif: true, force: 1, vitesse: 10 },
    coupeBas: 280, coupeHaut: 7500, eq: [[1500, 2, 0.8]], air: 0,
    comp: { seuil: -30, ratio: 6, attaque: 0.003, relache: 0.1, genou: 6 },
    saturation: 0.2, largeur: 0.55, delay: { temps: 0.75, retour: 0.4, niveau: 0.24, bas: 500, haut: 3000, pingpong: true },
    reverb: { duree: 2.2, niveau: 0.36, pre: 0.02, bas: 500, haut: 5000 }, gain: 0.53,
  },
  {
    slug: 'doubles', genre: 'rap', nom: 'Doubles', gratuit: false,
    description: 'Sous la voix principale, pour appuyer les fins de phase',
    pitch: { actif: true, force: 1, vitesse: 15 },
    coupeBas: 220, coupeHaut: 9000, eq: [[400, -3, 1], [3000, 1, 0.9]], air: -4,
    comp: { seuil: -32, ratio: 8, attaque: 0.002, relache: 0.08, genou: 4 },
    saturation: 0.12, largeur: 0.6, reverb: { duree: 0.9, niveau: 0.16, bas: 500, haut: 5000 }, gain: 0.67,
  },
  {
    slug: 'telephone', genre: 'rap', nom: 'Téléphone', gratuit: false,
    description: 'Intro ou pont façon répondeur',
    pitch: { actif: false, force: 0.5, vitesse: 40 },
    coupeBas: 450, coupeHaut: 3200, eq: [[1400, 5, 1.1]], air: 0,
    comp: { seuil: -28, ratio: 8, attaque: 0.003, relache: 0.1 },
    saturation: 0.45, largeur: 0, gain: 0.56,
  },
];

export const getPreset = (slug: string) => PRESETS.find((p) => p.slug === slug) ?? PRESETS.find((p) => p.slug === 'studio')!;

/** Retouches rapides : tonalité en dB, le reste de 0 à 1. */
type Rapide = 'grave' | 'medium' | 'aigu' | 'comp' | 'satu' | 'echo' | 'reverb' | 'largeur';
/** Réglages détaillés, dans l'unité affichée (Hz, dB, ms, secondes, 0 à 1). */
type Detail =
  | 'coupeBas' | 'coupeHaut' | 'graveF' | 'mediumF' | 'mediumQ' | 'aiguF'
  | 'seuil' | 'ratio' | 'attaque' | 'relache' | 'genou' | 'sortie'
  | 'delayTemps' | 'delayRetour' | 'delayBas' | 'delayHaut' | 'pingpong'
  | 'reverbDuree' | 'reverbPre' | 'reverbBas' | 'reverbHaut'
  | 'graveQ' | 'pres' | 'presF' | Plus | 'transpose' | 'formant';
/** Effets qu'aucun preset n'utilise d'origine. */
type Plus = 'melange' | 'distType' | 'distTon' | 'chorus' | 'chorusVitesse' | 'chorusProf' | 'chorusDelai' | 'chorusRetour'
  | 'phaser' | 'phaserVitesse' | 'trem' | 'tremTemps' | 'pano' | 'panoTemps';
export type Cle = Rapide | Detail;
export type Reglages = Partial<Record<Cle, number>>;

export const ECHO_MAX = 0.5, REVERB_MAX = 0.5;
/** Au-delà, un filtre coupe-haut ne sert plus à rien : il est retiré. */
const OUVERT = 20000;
const arrondi = (v: number, n = 100) => Math.round(v * n) / n;
const enDb = (g: number) => arrondi(20 * Math.log10(g), 2);

/** Valeur de chaque molette quand le preset n'est pas retouché. */
export const reglagesDe = (p: VoicePreset): Required<Reglages> => ({
  grave: 0, medium: 0, aigu: 0,
  comp: (-p.comp.seuil - 10) / 30, satu: p.saturation, largeur: p.largeur,
  echo: (p.delay?.niveau ?? 0) / ECHO_MAX, reverb: (p.reverb?.niveau ?? 0) / REVERB_MAX,
  coupeBas: p.coupeBas, coupeHaut: p.coupeHaut ?? OUVERT, graveF: p.neutre ? 90 : 180, graveQ: 0.7, pres: 0, presF: 4000, mediumF: 1500, mediumQ: 0.7, aiguF: p.airF ?? 9000,
  seuil: p.comp.seuil, ratio: p.comp.ratio, attaque: p.comp.attaque * 1000, relache: p.comp.relache * 1000, genou: p.comp.genou ?? 8, sortie: enDb(p.gain),
  delayTemps: p.delay?.temps ?? 1, delayRetour: p.delay?.retour ?? 0.28, delayBas: p.delay?.bas ?? 350, delayHaut: p.delay?.haut ?? 3500, pingpong: p.delay?.pingpong ? 1 : 0,
  reverbDuree: p.reverb?.duree ?? 1.4, reverbPre: (p.reverb?.pre ?? 0) * 1000, reverbBas: p.reverb?.bas ?? 300, reverbHaut: p.reverb?.haut ?? OUVERT,
  ...PLUS, ...p.plus, transpose: 0, formant: 0,
});
/** Valeurs réellement appliquées, retouches comprises. */
export function valeursDe(p: VoicePreset, r?: Reglages): Required<Reglages> {
  const v = { ...reglagesDe(p), ...r };
  // « Compression » pilote seuil et ratio tant qu'on ne les a pas réglés à part.
  if (r?.comp !== undefined) { v.seuil = r.seuil ?? arrondi(-10 - 30 * r.comp, 2); v.ratio = r.ratio ?? arrondi(1 + 9 * r.comp, 10); }
  return v;
}
const MERES: Partial<Record<Cle, string[]>> = { echo: ['delay', 'pingpong'], reverb: ['reverb'], satu: ['dist'], chorus: ['chorus'], phaser: ['phaser'], trem: ['trem'], pano: ['pano'] };
/** Tourne une molette, en gardant l'ensemble cohérent. */
export function retoucher(p: VoicePreset, r: Reglages | undefined, k: Cle, x: number): Reglages {
  const q: Reglages = { ...r, [k]: x }, v = valeursDe(p, r);
  if (k === 'comp') { delete q.seuil; delete q.ratio; }
  // Régler un effet éteint l'allume, sinon la molette semblerait morte.
  const mere = (Object.keys(MERES) as Cle[]).find((m) => m !== k && MERES[m]!.some((d) => k.startsWith(d)));
  if (mere && !v[mere]) q[mere] = 0.3;
  return q;
}

/** Applique les retouches. Ce qui n'est pas retouché reste celui du preset. */
export function regler(p: VoicePreset, r?: Reglages): VoicePreset {
  if (!r) return p;
  const v = valeursDe(p, r), a = (...k: Cle[]) => k.some((x) => r[x] !== undefined);
  const q: VoicePreset = { ...p, eq: [...p.eq] };
  if (r.grave) q.eq.push([v.graveF, r.grave, v.graveQ, 'grave']);
  if (r.medium) q.eq.push([v.mediumF, r.medium, v.mediumQ, 'medium']);
  if (r.pres) q.eq.push([v.presF, r.pres, 0.8]);
  if (a(...(Object.keys(PLUS) as Plus[]))) q.plus = v;
  if (r.aigu) q.air = p.air + r.aigu;
  if (a('aiguF')) q.airF = v.aiguF;
  if (a('coupeBas')) q.coupeBas = v.coupeBas;
  if (a('coupeHaut')) q.coupeHaut = v.coupeHaut >= OUVERT ? undefined : v.coupeHaut;
  if (a('comp', 'seuil', 'ratio', 'attaque', 'relache', 'genou'))
    q.comp = { seuil: v.seuil, ratio: v.ratio, attaque: v.attaque / 1000, relache: v.relache / 1000, genou: v.genou };
  if (a('sortie')) q.gain = 10 ** (v.sortie / 20);
  if (a('satu')) q.saturation = v.satu;
  if (a('largeur')) q.largeur = v.largeur;
  if (a('echo', 'delayTemps', 'delayRetour', 'delayBas', 'delayHaut', 'pingpong'))
    q.delay = v.echo ? { temps: v.delayTemps, retour: v.delayRetour, niveau: v.echo * ECHO_MAX, bas: v.delayBas, haut: v.delayHaut, pingpong: v.pingpong > 0 } : undefined;
  if (a('reverb', 'reverbDuree', 'reverbPre', 'reverbBas', 'reverbHaut'))
    q.reverb = v.reverb ? { duree: v.reverbDuree, niveau: v.reverb * REVERB_MAX, pre: v.reverbPre / 1000, bas: v.reverbBas, haut: v.reverbHaut >= OUVERT ? undefined : v.reverbHaut } : undefined;
  return q;
}

const fr = (v: number) => String(v).replace('.', ',').replace('-', '−');
const pc = (v: number) => `${Math.round(v * 100)} %`, dB = (v: number) => `${v > 0 ? '+' : ''}${fr(v)} dB`, ms = (v: number) => `${fr(v)} ms`;
const hz = (v: number) => (v >= 1000 ? `${fr(arrondi(v / 1000, 10))} kHz` : `${Math.round(v)} Hz`);
const demi = (v: number) => `${v > 0 ? '+' : ''}${fr(v)} ½t`;
/** Temps du delay, en noires. */
export const TEMPS_DELAY: [number, string][] = [[0.25, '1/16'], [1 / 3, '1/8 T'], [0.5, '1/8'], [0.75, '1/8 pt'], [1, '1/4'], [1.5, '1/4 pt'], [2, '1/2'], [4, '1/1']];

export type Molettes = { cle: Cle; nom: string; min: number; max: number; pas: number; log?: boolean; choix?: [number, string][]; affiche: (v: number) => string };
const M = (cle: Cle, nom: string, min: number, max: number, pas: number, affiche: (v: number) => string, plus: Partial<Molettes> = {}): Molettes => ({ cle, nom, min, max, pas, affiche, ...plus });
const ton = (cle: Cle, nom: string) => M(cle, nom, -12, 12, 0.5, dB);
const part = (cle: Cle, nom: string) => M(cle, nom, 0, 1, 0.01, pc);
const freq = (cle: Cle, nom: string, min: number, max: number) => M(cle, nom, min, max, 1, (v) => (v >= OUVERT ? 'ouvert' : hz(v)), { log: true });
export const RACK: { slug: string; nom: string; molettes: Molettes[] }[] = [
  { slug: 'rapide', nom: 'Rapide', molettes: [ton('grave', 'Graves'), ton('medium', 'Médiums'), ton('aigu', 'Aigus'), part('comp', 'Compression'), part('satu', 'Saturation'), part('echo', 'Delay'), part('reverb', 'Reverb'), part('largeur', 'Largeur')] },
  { slug: 'eq', nom: 'Égaliseur', molettes: [
    freq('coupeBas', 'Coupe-bas', 20, 600), ton('grave', 'Graves'), freq('graveF', 'Graves à', 40, 500), M('graveQ', 'Finesse gr.', 0.3, 5, 0.1, fr), ton('medium', 'Médiums'),
    freq('mediumF', 'Médiums à', 400, 5000), M('mediumQ', 'Finesse méd.', 0.3, 5, 0.1, fr), ton('pres', 'Présence'), freq('presF', 'Présence à', 2000, 9000), ton('aigu', 'Aigus'), freq('aiguF', 'Aigus à', 3000, 15000),
    freq('coupeHaut', 'Coupe-haut', 2000, OUVERT)] },
  { slug: 'comp', nom: 'Compresseur', molettes: [
    M('seuil', 'Seuil', -50, 0, 0.5, dB), M('ratio', 'Ratio', 1, 20, 0.1, (v) => `${fr(arrondi(v, 10))}:1`, { log: true }), M('attaque', 'Attaque', 1, 100, 1, ms, { log: true }), M('relache', 'Relâche', 20, 800, 1, ms, { log: true }),
    M('genou', 'Douceur', 0, 30, 1, (v) => `${v} dB`), part('melange', 'Mélange'), ton('sortie', 'Sortie')] },
  { slug: 'delay', nom: 'Delay', molettes: [
    part('echo', 'Niveau'), M('delayTemps', 'Temps', 0, 0, 1, String, { choix: TEMPS_DELAY }), M('delayRetour', 'Répétitions', 0, 0.85, 0.01, pc), freq('delayBas', 'Coupe-bas', 50, 1500), freq('delayHaut', 'Coupe-haut', 1000, 12000)] },
  { slug: 'reverb', nom: 'Reverb', molettes: [
    part('reverb', 'Niveau'), M('reverbDuree', 'Durée', 0.2, 6, 0.1, (v) => `${fr(v)} s`), M('reverbPre', 'Pré-délai', 0, 150, 5, ms), freq('reverbBas', 'Coupe-bas', 50, 1500), freq('reverbHaut', 'Coupe-haut', 1000, OUVERT)] },
  { slug: 'dist', nom: 'Distorsion', molettes: [
    part('satu', 'Dose'), M('distType', 'Type', 0, 0, 1, String, { choix: [[0, 'Chaude'], [1, 'Dure'], [2, 'Fuzz'], [3, 'Bits']] }), freq('distTon', 'Coupe-haut', 1000, OUVERT), ton('sortie', 'Sortie')] },
  { slug: 'mod', nom: 'Modulation', molettes: [
    part('chorus', 'Chorus'), M('chorusVitesse', 'Vitesse', 0.1, 8, 0.1, (v) => `${fr(v)} Hz`, { log: true }), part('chorusProf', 'Profondeur'), M('chorusDelai', 'Retard', 3, 30, 1, ms),
    M('chorusRetour', 'Flanger', 0, 0.85, 0.01, pc), part('phaser', 'Phaser'), M('phaserVitesse', 'Vit. phaser', 0.1, 8, 0.1, (v) => `${fr(v)} Hz`, { log: true })] },
  { slug: 'espace', nom: 'Mouvement', molettes: [
    part('largeur', 'Largeur'), part('pano', 'Auto-pan'), M('panoTemps', 'Temps pan', 0, 0, 1, String, { choix: TEMPS_DELAY }), part('trem', 'Trémolo'), M('tremTemps', 'Temps trém.', 0, 0, 1, String, { choix: TEMPS_DELAY })] },
  { slug: 'hauteur', nom: 'Hauteur', molettes: [
    M('transpose', 'Transposer', -12, 12, 1, demi), M('formant', 'Timbre', -6, 6, 0.5, demi)] },
];

/** Réglages du master, ajoutés à ceux du mastering choisi. */
export type Finition = { grave: number; medium: number; aigu: number; comp: number; largeur: number; lufs?: number };
export const FINITION: Finition = { grave: 0, medium: 0, aigu: 0, comp: 0.5, largeur: 1 };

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
