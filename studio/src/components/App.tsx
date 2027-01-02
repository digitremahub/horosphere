'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { engine } from '@/audio/engine';
import { connaitre, listerProjets, sauverProjet, trierCache } from '@/audio/store';
import { BEATS } from '@/audio/beats';
import { numeroterInstrus } from '@/lib/edition';
import { PLANS } from '@/lib/plans';
import { nouveauProjet, type Project } from '@/lib/project';
import { AppCtx, api, message, type Moi, type Vue } from './ctx';
import Clip from './Clip';
import Collab from './Collab';
import { ID, jeton, type Fiche } from '@/lib/collab';
import Forfaits from './Forfaits';
import Partage from './Partage';
import Studio from './Studio';

const VUES: [Vue, string, string][] = [
  ['studio', 'Studio', 'M10 2a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3zM4 9v1a6 6 0 0 0 12 0V9M10 16v3'],
  ['clip', 'Clip', 'M2 5h11v10H2zM13 9l5-3v8l-5-3'],
  ['partage', 'Partager', 'M10 13V2M6 6l4-4 4 4M4 10v8h12v-8'],
  ['forfaits', 'Forfaits', 'm10 2 2.4 5.2 5.6.6-4.200 3.800 1.200 5.600L10 14.400 5 17.200l1.200-5.600L2 7.800l5.600-.6z'],
];

const OCCUPE = 'Prise en cours : touche le bouton rouge pour la terminer.';

export default function App() {
  const [vue, setVue] = useState<Vue>('studio');
  const [moi, setMoi] = useState<Moi>({ email: null, plan: 'gratuit', clipsUtilises: 0, configure: { comptes: false, video: false, paiement: false, collab: false } });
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
      l.forEach(connaitre);
      const p = l.length ? l.map((x) => numeroterInstrus(x, BEATS.map((b) => b.nom))) : [nouveauProjet()];
      setProjets(p);
      setCourant(p[0].id);
    }, (e) => dire(message(e)));
    navigator.storage?.persist?.();
    trierCache().catch(() => {});
    const retour = new URLSearchParams(location.search).get('paiement');
    if (retour) {
      history.replaceState(null, '', '/');
      dire(retour === 'ok' ? 'Paiement reçu. Ton forfait s’active dans quelques secondes.' : 'Paiement annulé. Rien n’a été débité.');
      if (retour === 'ok') [3000, 8000, 20000].forEach((d) => setTimeout(recharger, d));
    }
  }, [dire, recharger]);

  const projet = projets?.find((p) => p.id === courant);

  // Sauvegarde peu après la dernière modification.
  const attente = useRef<Project | null>(null);
  const derniere = useRef(0);
  const ecrire = useCallback(() => {
    const p = attente.current;
    if (!p) return;
    attente.current = null;
    sauverProjet(p).then((fusion) => {
      if (!fusion) return;
      setProjets((l) => l && l.map((x) => (x.id !== p.id ? x : x.modifie === p.modifie ? fusion : x)));
      dire('Projet aussi ouvert dans un autre onglet : les pistes des deux sont gardées.');
    }, (e) => { attente.current ??= p; dire(`Sauvegarde impossible : ${message(e)}`); });
  }, [dire]);
  useEffect(() => {
    if (!projet || projet.modifie <= ouverture.current) return;
    if (attente.current && attente.current.id !== projet.id) ecrire();
    attente.current = projet;
    // Tout de suite pour un geste isolé ; regroupé quand un curseur bouge.
    const isole = Date.now() - derniere.current > 800;
    derniere.current = Date.now();
    const t = setTimeout(ecrire, isole ? 0 : 250);
    return () => clearTimeout(t);
  }, [projet, ecrire]);
  // App fermée ou mise en arrière-plan : on enregistre sans attendre. Au retour,
  // on reprend ce qu'un autre onglet a pu changer.
  useEffect(() => {
    const change = () => {
      if (document.visibilityState === 'hidden') return ecrire();
      if (attente.current || engine.entree) return;
      listerProjets().then((l) => setProjets((ici) => {
        if (!ici || attente.current) return ici;
        const neufs = l.filter((p) => { const m = ici.find((x) => x.id === p.id); return !m || p.modifie > m.modifie; });
        neufs.forEach(connaitre);
        return neufs.length ? [...ici.map((x) => neufs.find((n) => n.id === x.id) ?? x), ...neufs.filter((n) => !ici.some((x) => x.id === n.id))] : ici;
      }), () => {});
    };
    document.addEventListener('visibilitychange', change);
    window.addEventListener('pagehide', ecrire);
    return () => { document.removeEventListener('visibilitychange', change); window.removeEventListener('pagehide', ecrire); };
  }, [ecrire]);

  const modifier = useCallback((f: (p: Project) => Project) => {
    setProjets((l) => {
      if (!l) return l;
      let change = false;
      // Rien de changé : on ne touche ni au projet ni à sa date.
      const suite = l.map((p) => { if (p.id !== courant) return p; const n = f(p); if (n === p) return p; change = true; return { ...n, modifie: Date.now() }; });
      return change ? suite : l;
    });
  }, [courant]);
  const aller = useCallback((v: Vue) => { if (engine.enPrise) return dire(OCCUPE); engine.arreter(); setVue(v); }, [dire]);

  const valeur = useMemo(() => projet && { moi, plan, recharger, projet, modifier, aller, dire }, [moi, plan, recharger, projet, modifier, aller, dire]);

  const changer = (id: string) => {
    if (engine.enPrise) return dire(OCCUPE);
    engine.arreter();
    engine.placer(0);
    if (id !== '+') return setCourant(id);
    const utiles = projets!.filter((p) => p.pistes.length);
    if (utiles.length >= plan.projets) return dire(`Le forfait Gratuit garde ${plan.projets} projets.`, true);
    const p = nouveauProjet();
    setProjets([p, ...projets!]);
    setCourant(p.id);
  };
  // Lien d'invitation : /#collab=<salon>. L'identifiant reste après le #, il ne
  // part donc pas dans les journaux du serveur avec l'adresse de la page.
  const [invite, setInvite] = useState('');
  useEffect(() => {
    const lire = () => {
      const s = new URLSearchParams(location.hash.slice(1)).get('collab') ?? '';
      if (!s) return;
      history.replaceState(null, '', '/');
      if (ID.test(s)) setInvite(s);
    };
    lire();
    window.addEventListener('hashchange', lire);
    return () => window.removeEventListener('hashchange', lire);
  }, []);
  const rejoindre = useCallback((salon: string, f: Fiche) => {
    if (engine.enPrise) return dire(OCCUPE);
    engine.arreter();
    engine.placer(0);
    const p: Project = { ...nouveauProjet(), nom: f.titre, bpm: f.bpm, tonique: f.tonique, gamme: f.gamme, collab: { salon, moi: jeton(), hote: false }, modifie: Date.now() };
    setProjets((l) => [p, ...(l ?? [])]);
    setCourant(p.id);
    setVue('studio');
  }, [dire]);
  const ouvrirSalon = useCallback((salon: string) => {
    const p = projets?.find((x) => x.collab?.salon === salon);
    if (p) setCourant(p.id);
    return !!p;
  }, [projets]);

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
        {valeur && moi.configure.collab && (
          <Collab key={courant} projet={valeur.projet} modifier={modifier} dire={dire} invite={invite} fermerInvite={() => setInvite('')} rejoindre={rejoindre} ouvrirSalon={ouvrirSalon} />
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
        {VUES.map(([v, n, d]) => <button key={v} aria-current={vue === v ? 'page' : undefined} onClick={() => aller(v)}><svg viewBox="0 0 20 20" aria-hidden><path d={d} /></svg>{n}</button>)}
      </nav>
    </div>
  );
}
