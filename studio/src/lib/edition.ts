import type { Clip, Project, Track } from './project.ts';

// Montage non destructif : on ne modifie jamais le son enregistré, seulement
// la fenêtre (de, duree) qu'on en joue et sa place (debut) dans le morceau.

export const MINI = 0.05;

/** « Piste 3 » : le rang de la piste, ou le premier numéro libre après. */
export function nomPiste(pistes: Pick<Track, 'nom'>[]): string {
  const pris = new Set(pistes.map((t) => t.nom));
  let n = pistes.length + 1;
  while (pris.has(`Piste ${n}`)) n++;
  return `Piste ${n}`;
}

/** Avant, une instru de l'app donnait son nom à la piste : il passe en sous-titre. */
export function numeroterInstrus(p: Project, instrus: string[]): Project {
  if (!p.pistes.some((t) => t.type === 'instru' && !t.source && instrus.includes(t.nom))) return p;
  const pistes = [...p.pistes];
  pistes.forEach((t, i) => { if (t.type === 'instru' && !t.source && instrus.includes(t.nom)) pistes[i] = { ...t, source: t.nom, nom: nomPiste(pistes.slice(0, i)) }; });
  return { ...p, pistes };
}

export const finProjet = (p: Pick<Project, 'pistes'>) =>
  p.pistes.reduce((m, t) => t.clips.reduce((n, c) => Math.max(n, c.debut + c.duree), m), 0);

/** Double croche la plus proche. */
export const aimanter = (s: number, bpm: number) => {
  const pas = 15 / bpm;
  return Math.max(0, Math.round(s / pas) * pas);
};

/** Passage à répéter, calé sur les temps, d'au moins deux temps. */
export function calerBoucle(de: number, a: number, bpm: number): { de: number; a: number } {
  const noire = 60 / bpm, i = Math.max(0, Math.round(Math.min(de, a) / noire)), j = Math.max(i + 2, Math.round(Math.max(de, a) / noire));
  return { de: i * noire, a: j * noire };
}
/** Les quatre mesures où se trouve `pos`. */
export const boucleIci = (pos: number, bpm: number) => {
  const mesure = 240 / bpm, m = Math.floor(pos / mesure + 1e-6);
  return calerBoucle(m * mesure, (m + 4) * mesure, bpm);
};
/** Où en est la lecture après `ecoule` secondes : au bout du passage, elle revient à son début. */
export const replier = (p0: number, ecoule: number, tour: { de: number; a: number } | null) => {
  const x = p0 + ecoule;
  return !tour || x < tour.a ? x : tour.de + ((x - tour.a) % (tour.a - tour.de));
};

const surClip = (pistes: Track[], id: string, f: (c: Clip) => Clip[]) =>
  pistes
    .map((t) => (t.clips.some((c) => c.id === id) ? { ...t, clips: t.clips.flatMap((c) => (c.id === id ? f(c) : [c])) } : t));

export const deplacer = (pistes: Track[], id: string, debut: number) =>
  surClip(pistes, id, (c) => [{ ...c, debut: Math.max(0, debut) }]);

/** null si l'instant tombe hors du morceau ou trop près d'un bord. */
export function couper(pistes: Track[], id: string, instant: number, nouvelId: string): Track[] | null {
  const c = pistes.flatMap((t) => t.clips).find((x) => x.id === id);
  if (!c || instant < c.debut + MINI || instant > c.debut + c.duree - MINI) return null;
  const a = instant - c.debut;
  return surClip(pistes, id, () => [
    { ...c, duree: a, fo: undefined },
    { ...c, fi: undefined, id: nouvelId, debut: instant, de: c.de + a, duree: c.duree - a },
  ]);
}

/** Nouvelle fenêtre quand on tire un bord jusqu'à `instant`, sans dépasser l'enregistrement. */
export function rogner(c: Clip, bord: 'gauche' | 'droite', instant: number, source: number): Clip {
  const fin = c.debut + c.duree;
  if (bord === 'droite') return { ...c, duree: Math.max(MINI, Math.min(source - c.de, instant - c.debut)) };
  const debut = Math.max(0, c.debut - c.de, Math.min(fin - MINI, instant));
  return { ...c, debut, de: c.de + debut - c.debut, duree: fin - debut };
}

/** Volume du morceau à `t` secondes de son début, fondus compris. */
export function niveauClip(c: Clip, t: number): number {
  const fi = c.fi ?? 0, fo = c.fo ?? 0, k = Math.min(1, c.duree / (fi + fo || 1));
  return (c.gain ?? 1) * Math.max(0, Math.min(1, fi ? t / (fi * k) : 1, fo ? (c.duree - t) / (fo * k) : 1));
}

export const remplacer = (pistes: Track[], clip: Clip) => surClip(pistes, clip.id, () => [clip]);

export const dupliquer = (pistes: Track[], id: string, nouvelId: string) =>
  surClip(pistes, id, (c) => [c, { ...c, id: nouvelId, debut: c.debut + c.duree }]);

/** Efface un morceau ; une piste vidée disparaît, celles déjà vides restent. */
export const effacer = (pistes: Track[], id: string) =>
  surClip(pistes, id, () => []).filter((t) => t.clips.length || pistes.includes(t));

/** Piste vide qui recevra la prochaine prise : celle choisie, sinon la première. */
export const pisteLibre = (pistes: Track[], choisie: string | null) => {
  const libres = pistes.filter((t) => t.type === 'voix' && !t.clips.length);
  return libres.find((t) => t.id === choisie) ?? libres[0];
};

/** Décale toute une piste en gardant l'écart entre ses morceaux. */
export function decalerPiste(t: Track, d: number): Track {
  const reel = Math.max(d, -Math.min(...t.clips.map((c) => c.debut)));
  return { ...t, clips: t.clips.map((c) => ({ ...c, debut: c.debut + reel })) };
}

/** Deux onglets ont modifié le même projet : on garde le nôtre, plus toutes les
 *  pistes et tous les morceaux que l'autre est seul à avoir. */
export function fusionner(nous: Project, autre: Project): Project {
  const ids = new Set(nous.pistes.map((t) => t.id));
  const pistes = nous.pistes.map((t) => {
    const o = autre.pistes.find((x) => x.id === t.id), ici = new Set(t.clips.map((c) => c.id));
    const plus = o?.clips.filter((c) => !ici.has(c.id)) ?? [];
    return plus.length ? { ...t, clips: [...t.clips, ...plus] } : t;
  });
  return { ...nous, pistes: [...pistes, ...autre.pistes.filter((t) => !ids.has(t.id))], modifie: Math.max(nous.modifie, autre.modifie) + 1 };
}
