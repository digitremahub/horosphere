'use client';
import { createContext, useContext } from 'react';
import type { Plan, PlanSlug } from '@/lib/plans';
import type { Project } from '@/lib/project';

export type Moi = {
  email: string | null; plan: PlanSlug; clipsUtilises: number;
  configure: { comptes: boolean; video: boolean; paiement: boolean; collab: boolean };
};
export type Vue = 'studio' | 'clip' | 'partage' | 'forfaits';
export type Ctx = {
  moi: Moi; plan: Plan; recharger: () => Promise<void>;
  projet: Project; modifier: (f: (p: Project) => Project) => void;
  aller: (v: Vue) => void; dire: (m: string, forfaits?: boolean) => void;
};
export const AppCtx = createContext<Ctx | null>(null);
export const useApp = () => useContext(AppCtx)!;

export async function api<T = Record<string, unknown>>(url: string, body?: object): Promise<T> {
  const r = await fetch(url, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : undefined)
    .catch(() => { throw new Error('Pas de réseau. Vérifie ta connexion.'); });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erreur || 'Ça a échoué. Réessaie.');
  return j as T;
}
export const message = (e: unknown) => {
  if (e instanceof DOMException && e.name === 'NotAllowedError') return 'Micro refusé. Autorise-le dans les réglages du navigateur, puis réessaie.';
  if (e instanceof DOMException && e.name === 'NotFoundError') return 'Aucun micro trouvé sur cet appareil.';
  if (e instanceof DOMException && e.name === 'QuotaExceededError') return 'Plus de place sur le téléphone. Supprime un projet ou libère de l’espace.';
  return e instanceof Error ? e.message : 'Ça a échoué. Réessaie.';
};
export const temps = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}.${Math.floor((s * 10) % 10)}`;

/** Part remplie d'un curseur, lue par la feuille de style. */
export const remplir = (v: number, min: number, max: number) => ({ '--p': `${max > min ? ((v - min) / (max - min)) * 100 : 0}%` }) as React.CSSProperties;
