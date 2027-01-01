import { NEUTRE, RACK, getPreset, valeursDe, type Cle, type Molettes, type Reglages } from './presets.ts';
import type { Track } from './project.ts';

// Réglages qui évoluent au fil du morceau : une suite de points (temps, valeur)
// par réglage. Entre deux points la valeur glisse ; avant et après, elle tient.

/** `g` : les quatre points d'un même passage (pied, début, fin, pied) bougent ensemble. */
export type Point = { t: number; v: number; g?: string };
export type CleEvo = 'volume' | 'pan' | 'satu' | 'echo' | 'reverb' | 'grave' | 'medium' | 'aigu' | 'coupeBas' | 'coupeHaut' | 'chorus' | 'largeur';
export type Evolutions = Partial<Record<CleEvo, Point[]>>;

const duRack = (cle: Cle, nom?: string): Molettes => { const m = RACK.flatMap((x) => x.molettes).find((x) => x.cle === cle)!; return { ...m, nom: nom ?? m.nom }; };
type Evolutif = Omit<Molettes, 'cle'> & { cle: CleEvo };
export const EVOLUTIFS = [
  { cle: 'volume', nom: 'Volume', min: 0, max: 1.5, pas: 0.01, affiche: (v: number) => `${Math.round(v * 100)} %` },
  { cle: 'pan', nom: 'Balance', min: -1, max: 1, pas: 0.05, affiche: (v: number) => (Math.abs(v) < 0.03 ? 'centre' : `${Math.round(Math.abs(v) * 100)} ${v < 0 ? 'G' : 'D'}`) },
  duRack('echo'), duRack('reverb'), duRack('satu'), duRack('grave'), duRack('medium'), duRack('aigu'),
  duRack('coupeBas'), duRack('coupeHaut'), duRack('chorus'), duRack('largeur'),
] as Evolutif[];

export const en01 = (m: Pick<Molettes, 'min' | 'max' | 'log'>, v: number) => Math.max(0, Math.min(1, m.log ? Math.log(v / m.min) / Math.log(m.max / m.min) : (v - m.min) / (m.max - m.min)));
export const de01 = (m: Pick<Molettes, 'min' | 'max' | 'log' | 'pas'>, x: number) => {
  const p = Math.max(0, Math.min(1, x)), v = m.log ? m.min * (m.max / m.min) ** p : m.min + p * (m.max - m.min);
  return p === 1 ? m.max : +(Math.round(v / m.pas) * m.pas).toFixed(4);
};
export const evolutif = (cle: CleEvo) => EVOLUTIFS.find((m) => m.cle === cle)!;

/** Valeur du réglage quand il n'évolue pas : celle de sa molette. */
export function valeurFixe(t: Track, cle: CleEvo): number {
  if (cle === 'volume') return t.volume;
  if (cle === 'pan') return t.pan;
  return valeursDe(t.type === 'instru' ? NEUTRE : getPreset(t.preset), t.reglages)[cle];
}
export function valeurA(pts: Point[], t: number, m: Pick<Molettes, 'min' | 'max' | 'log'>): number {
  const i = pts.findIndex((p) => p.t > t);
  if (i === 0) return pts[0].v;
  if (i < 0) return pts[pts.length - 1].v;
  const a = pts[i - 1], b = pts[i], k = (t - a.t) / (b.t - a.t), x = en01(m, a.v) + (en01(m, b.v) - en01(m, a.v)) * k;
  return m.log ? m.min * (m.max / m.min) ** x : m.min + x * (m.max - m.min);
}
export const PAS_EVO = 0.02;
/** La même chose, prête pour le moteur audio : une valeur toutes les 20 ms. */
export function suivre(pts: Point[], cle: CleEvo, de: number, fin: number, conv: (v: number) => number = (v) => v): Float32Array {
  const m = evolutif(cle);
  return Float32Array.from({ length: Math.max(2, Math.ceil((fin - de) / PAS_EVO) + 1) }, (_, i) => conv(valeurA(pts, de + i * PAS_EVO, m)));
}
/** Un effet qui évolue doit exister dans la chaîne, même s'il part de zéro. */
export function pourEvoluer(r: Reglages | undefined, e: Evolutions | undefined): Reglages | undefined {
  if (!e) return r;
  const q: Reglages = { ...r };
  for (const [k, pts] of Object.entries(e) as [CleEvo, Point[]][]) {
    if (!pts?.length || k === 'volume' || k === 'pan') continue;
    q[k] = k === 'satu' ? Math.max(0.01, ...pts.map((p) => p.v)) : k === 'coupeHaut' ? 19000 : k === 'coupeBas' ? 21 : 1;
  }
  return q;
}

const PIED = 0.05, ECART = 0.01;
export function ajouterPoint(pts: Point[], p: Point): Point[] {
  // Pile sur un point existant : on le remplace, sinon l'ordre serait ambigu.
  return [...pts.filter((x) => x.g || Math.abs(x.t - p.t) >= ECART), p].sort((a, b) => a.t - b.t);
}
/** Le réglage passe à `v` entre `a` et `b`, puis revient à ce qu'il était. */
export function ajouterPassage(pts: Point[], a: number, b: number, v: number, fixe: number, g: string, m: Pick<Molettes, 'min' | 'max' | 'log'>): Point[] {
  const avant = pts.length ? valeurA(pts, a, m) : fixe, apres = pts.length ? valeurA(pts, b, m) : fixe;
  const pa = Math.max(0, a - PIED);
  const neuf: Point[] = [{ t: pa, v: avant, g }, { t: Math.max(pa + ECART, a), v, g }, { t: b, v, g }, { t: b + PIED, v: apres, g }];
  // Ce qui se trouvait dessous est remplacé, passages entiers compris.
  const touches = new Set(pts.filter((p) => p.g && p.t > pa - ECART && p.t < b + PIED + ECART).map((p) => p.g));
  return [...pts.filter((p) => !(p.g && touches.has(p.g)) && (p.t < pa - ECART || p.t > b + PIED + ECART)), ...neuf].sort((x, y) => x.t - y.t);
}
/** Déplace un point sans jamais en croiser un autre. L'ordre ne change pas, donc `i` reste le même. */
export function deplacerPoint(pts: Point[], i: number, t: number, v: number): Point[] {
  const p = pts[i], freres = p.g ? pts.map((x, k) => (x.g === p.g ? k : -1)).filter((k) => k >= 0) : [i];
  const rang = freres.indexOf(i), paire = freres.length === 4 ? (rang < 2 ? freres.slice(0, 2) : freres.slice(2)) : [i];
  const debut = paire[0], fin = paire[paire.length - 1];
  const d = Math.max((pts[debut - 1]?.t ?? -ECART) + ECART - pts[debut].t, Math.min((pts[fin + 1]?.t ?? Infinity) - ECART - pts[fin].t, t - p.t));
  const plateau = freres.length === 4 && (rang === 1 || rang === 2) ? freres.slice(1, 3) : [i];
  return pts.map((x, k) => ({ ...x, t: paire.includes(k) ? x.t + d : x.t, v: plateau.includes(k) ? v : x.v }));
}
export const retirerPoint = (pts: Point[], i: number) => pts.filter((x, k) => k !== i && !(pts[i].g && x.g === pts[i].g));
