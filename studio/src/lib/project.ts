import type { Gamme } from '../audio/pitch.ts';

export type Track = {
  id: string;
  nom: string;
  type: 'instru' | 'voix';
  audioId: string;
  debut: number;
  volume: number;
  pan: number;
  muet: boolean;
  solo: boolean;
  preset: string;
  /** Dosage de l'ambiance (delay, reverb, largeur), 0 à 1,5. */
  effets: number;
  autopitch: { actif: boolean; force: number; vitesse: number };
};

export type Project = {
  id: string;
  nom: string;
  artiste: string;
  paroles: string;
  bpm: number;
  tonique: number;
  gamme: Gamme;
  mastering: string;
  pistes: Track[];
  modifie: number;
};

export const uid = () => crypto.randomUUID();

export const nouveauProjet = (): Project => ({
  id: uid(), nom: 'Nouveau son', artiste: '', paroles: '',
  bpm: 140, tonique: 9, gamme: 'mineure', mastering: 'naturel', pistes: [], modifie: Date.now(),
});
