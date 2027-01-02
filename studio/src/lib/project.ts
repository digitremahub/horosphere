import type { Propre } from '../audio/nettoyage.ts';
import type { Evolutions } from './evolution.ts';
import type { Finition, Reglages } from './presets.ts';
import type { Gamme } from '../audio/pitch.ts';

/** Un morceau de prise posé sur la timeline. Temps en secondes. */
export type Clip = {
  id: string;
  audioId: string;
  /** Place dans le morceau. */
  debut: number;
  /** Point de départ dans l'enregistrement. */
  de: number;
  duree: number;
  /** Volume du morceau (1 = inchangé) et fondus, en secondes. */
  gain?: number;
  fi?: number;
  fo?: number;
};

export type Track = {
  id: string;
  nom: string;
  type: 'instru' | 'voix';
  clips: Clip[];
  volume: number;
  pan: number;
  muet: boolean;
  solo: boolean;
  preset: string;
  /** Dosage de l'ambiance (delay, reverb, largeur), 0 à 1,5. */
  effets: number;
  /** Retouches du preset ; absent = preset d'origine. */
  reglages?: Reglages;
  /** Absent sur les pistes d'avant le nettoyage : on applique alors PROPRE. */
  propre?: Propre;
  /** Instru : creux laissé à la voix autour de 2,8 kHz, en dB. */
  place?: number;
  /** Instru : baisse pendant que la voix parle, en dB. */
  esquive?: number;
  /** Piste de l'autre artiste d'une collaboration (son identifiant). Absent = la mienne. */
  auteur?: string;
  /** Réglages qui changent au fil du morceau ; ils remplacent alors la molette. */
  evolutions?: Evolutions;
  /** Instru de l'app ou fichier d'où vient le son. */
  source?: string;
  autopitch: { actif: boolean; force: number; vitesse: number };
};

export type Boucle = { de: number; a: number; on: boolean };

export type Project = {
  id: string;
  nom: string;
  artiste: string;
  paroles: string;
  bpm: number;
  tonique: number;
  gamme: Gamme;
  mastering: string;
  /** Retouches du master ; absent = aucune. */
  finition?: Finition;
  /** Passage rejoué en boucle, en secondes. */
  boucle?: Boucle;
  /** Morceau partagé à deux : salon sur le serveur et mon identifiant dedans. */
  collab?: { salon: string; moi: string; hote: boolean };
  pistes: Track[];
  modifie: number;
};

export const uid = () => crypto.randomUUID();

export const nouveauProjet = (): Project => ({
  id: uid(), nom: 'Nouveau son', artiste: '', paroles: '',
  bpm: 140, tonique: 9, gamme: 'mineure', mastering: 'auto', pistes: [], modifie: 0,
});
