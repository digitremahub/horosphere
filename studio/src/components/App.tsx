'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { engine } from '@/audio/engine';
import { listerProjets, nettoyerAudio, sauverProjet } from '@/audio/store';
import { PLANS } from '@/lib/plans';
import { nouveauProjet, type Project } from '@/lib/project';
import { AppCtx, api, message, type Moi, type Vue } from './ctx';
import Clip from './Clip';
import Forfaits from './Forfaits';
import Partage from './Partage';
import Studio from './Studio';

const VUES: [Vue, string][] = [['studio', 'Studio'], ['clip', 'Clip'], ['partage', 'Partager'], ['forfaits', 'Forfaits']];

export default function App() {
  const [vue, setVue] = useState<Vue>('studio');
  const [moi, setMoi] = useState<Moi>({ email: null, plan: 'gratuit', clipsUtilises: 0, configure: { comptes: false, video: false, paiement: false } });
  const [projets, setProjets] = useState<Project[] | null>(null);
  const [courant, setCourant] = useState('');
  const [toast, setToast] = useState<{ m: string; forfaits?: boolean } | null>(null);
  const minuteur = useRef<ReturnType<typeof setTimeout>>(undefined);
  const plan = PLANS[moi.plan];
  const ouverture = useRef(Date.now());

  const dire = useCallback((m: string, forfaits?: boolean) => {
    clearTimeout(minuteur.current);
    setToast({ m, forfaits });
    minuteur.current = setTimeout(() => setToast(null), 6000);
  }, []);
  const recharger = useCallback(async () => { try { setMoi(await api<Moi>('/api/me')); } catch { /* hors ligne : forfait gratuit */ } }, []);

  useEffect(() => {
    recharger();
    listerProjets().then((l) => {
      nettoyerAudio(l)?.catch(() => {});
      const p = l.length ? l : [nouveauProjet()];
      setProjets(p);
      setCourant(p[0].id);
    }, (e) => dire(message(e)));
    navigator.storage?.persist?.();
    const retour = new URLSearchParams(location.search).get('paiement');
    if (retour) {
      history.replaceState(null, '', '/');
      dire(retour === 'ok' ? 'Paiement reçu. Ton forfait s’active dans quelques secondes.' : 'Paiement annulé. Rien n’a été débité.');
      if (retour === 'ok') [3000, 8000, 20000].forEach((d) => setTimeout(recharger, d));
    }
  }, [dire, recharger]);

  const projet = projets?.find((p) => p.id === courant);

  // Sauvegarde peu après la dernière modification.
  useEffect(() => {
    if (!projet || projet.modifie <= ouverture.current) return;
    const t = setTimeout(() => sauverProjet(projet).catch((e) => dire(message(e))), 250);
    return () => clearTimeout(t);
  }, [projet, dire]);

  const modifier = useCallback((f: (p: Project) => Project) => {
    setProjets((l) => l && l.map((p) => (p.id === courant ? { ...f(p), modifie: Date.now() } : p)));
  }, [courant]);
  const aller = useCallback((v: Vue) => { engine.arreter(); setVue(v); }, []);

  const valeur = useMemo(() => projet && { moi, plan, recharger, projet, modifier, aller, dire }, [moi, plan, recharger, projet, modifier, aller, dire]);

  const changer = (id: string) => {
    engine.arreter();
    engine.placer(0);
    if (id !== '+') return setCourant(id);
    const utiles = projets!.filter((p) => p.pistes.length);
    if (utiles.length >= plan.projets) return dire(`Le forfait Gratuit garde ${plan.projets} projets.`, true);
    const p = nouveauProjet();
    setProjets([p, ...projets!]);
    setCourant(p.id);
  };
  const retirer = (id: string) => {
    const reste = projets!.filter((p) => p.id !== id);
    const l = reste.length ? reste : [nouveauProjet()];
    setProjets(l);
    setCourant(l[0].id);
  };

  return (
    <div className="app">
      <header className="entete">
        <span className="marque"><img src="/embleme.webp" alt="" width={30} height={30} />Cabine</span>
        {projet && (
          <select aria-label="Projet ouvert" value={courant} onChange={(e) => changer(e.target.value)}>
            {projets!.map((p) => <option key={p.id} value={p.id}>{p.nom || 'Sans titre'}</option>)}
            <option value="+">+ Nouveau projet</option>
          </select>
        )}
        <button className="compte" onClick={() => aller('forfaits')}>{moi.email || plan.prixCentimes ? plan.nom : 'Connexion'}</button>
      </header>
      {valeur && (
        <AppCtx.Provider value={valeur}>
          <main className={vue === 'studio' ? 'vue plein' : 'vue'} key={vue + courant}>
            {vue === 'studio' && <Studio retirer={retirer} />}
            {vue === 'clip' && <Clip />}
            {vue === 'partage' && <Partage />}
            {vue === 'forfaits' && <Forfaits />}
          </main>
        </AppCtx.Provider>
      )}
      {toast && (
        <div className="toast" role="status">
          <span>{toast.m}</span>
          {toast.forfaits && vue !== 'forfaits'
            ? <button onClick={() => { setToast(null); aller('forfaits'); }}>Forfaits</button>
            : <button onClick={() => setToast(null)}>OK</button>}
        </div>
      )}
      <nav className="nav" aria-label="Principale">
        {VUES.map(([v, n]) => <button key={v} aria-current={vue === v ? 'page' : undefined} onClick={() => aller(v)}>{n}</button>)}
      </nav>
    </div>
  );
}
