'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { engine } from '@/audio/engine';
import { jeton, type Fiche } from '@/lib/collab';
import { lireSalon, synchroniser } from '@/lib/collab-client';
import type { Project } from '@/lib/project';

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const nomGarde = () => localStorage.getItem('cabine.nom') ?? '';

/** Bouton « À deux » : inviter un artiste, le rejoindre, et garder les pistes à jour. */
export default function Collab({ projet, modifier, dire, invite, fermerInvite, rejoindre, ouvrirSalon }: {
  projet: Project; modifier: (f: (p: Project) => Project) => void; dire: (m: string) => void;
  /** Salon reçu par un lien d'invitation, pas encore rejoint. */
  invite: string; fermerInvite: () => void; rejoindre: (salon: string, f: Fiche) => void; ouvrirSalon: (salon: string) => boolean;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [nom, setNom] = useState(() => nomGarde() || projet.artiste);
  const [autre, setAutre] = useState<string | null>(null);
  const [etat, setEtat] = useState('');
  const [hote, setHote] = useState<Fiche | null>(null);
  const salon = projet.collab?.salon;

  // Le projet le plus récent, sans relancer les minuteries à chaque geste.
  const ref = useRef({ projet, nom, modifier });
  ref.current = { projet, nom, modifier };
  const enCours = useRef(false), encore = useRef(false);
  const sync = useCallback(async (voulue = false) => {
    const { projet: p, nom: n, modifier: m } = ref.current;
    if (!p.collab || engine.enPrise) return;
    if (enCours.current) { encore.current = true; return; }
    enCours.current = true;
    if (voulue) setEtat('Synchronisation…');
    try {
      // Rien ne change sous les doigts : pas pendant une prise ni pendant la lecture.
      const qui = await synchroniser(p, n, (f) => m((x) => (engine.enPrise || (engine.joue && !voulue) || x.collab?.salon !== p.collab!.salon ? x : f(x))));
      setAutre(qui);
      setEtat('À jour.');
    } catch (e) {
      setEtat(message(e));
      if (voulue) dire(message(e));
    } finally {
      enCours.current = false;
      if (encore.current) { encore.current = false; setTimeout(sync, 300); }
    }
  }, [dire]);

  useEffect(() => {
    if (!salon) return;
    sync();
    const t = setInterval(() => { if (document.visibilityState === 'visible') sync(); }, 15000);
    return () => clearInterval(t);
  }, [salon, sync]);
  // Mes changements partent quelques secondes après le dernier geste.
  useEffect(() => {
    if (!salon) return;
    const t = setTimeout(sync, 3000);
    return () => clearTimeout(t);
  }, [projet.modifie, salon, sync]);

  useEffect(() => {
    if (!invite) return;
    if (ouvrirSalon(invite)) { fermerInvite(); return; }
    setHote(null);
    setEtat('Ouverture de l’invitation…');
    setOuvert(true);
    lireSalon(invite).then((s) => {
      const l = Object.values(s.artistes);
      if (l.length >= 2) return setEtat('Ce morceau a déjà ses deux artistes.');
      setHote(l[0]);
      setEtat('');
    }, (e) => setEtat(message(e)));
    // On ne relit l'invitation que si le lien change.
  }, [invite]); // eslint-disable-line react-hooks/exhaustive-deps

  const garderNom = () => localStorage.setItem('cabine.nom', nom.trim());
  const lien = () => `${location.origin}/#collab=${salon}`;
  const envoyerLien = async () => {
    try {
      if (navigator.share) return await navigator.share({ title: 'Cabine, à deux', text: `Viens poser sur « ${projet.nom} »`, url: lien() });
      await navigator.clipboard.writeText(lien());
      dire('Lien copié. Envoie-le à l’autre artiste.');
    } catch (e) {
      if ((e as Error).name !== 'AbortError') dire('Copie le lien affiché à la main.');
    }
  };
  const creer = () => {
    garderNom();
    modifier((p) => ({ ...p, collab: { salon: jeton(), moi: jeton(), hote: true } }));
    setAutre(null);
  };
  const arreter = () => {
    if (!confirm('Arrêter de travailler à deux sur ce projet ? Les pistes restent ici, et plus rien ne sera synchronisé.')) return;
    modifier((p) => ({ ...p, collab: undefined, pistes: p.pistes.map(({ auteur: _, ...t }) => t) }));
    setAutre(null);
    setEtat('');
  };
  const fermer = () => { setOuvert(false); if (invite) fermerInvite(); };

  return (
    <>
      <button className="a-deux" data-on={!!salon} aria-label="Travailler à deux" onClick={() => setOuvert(true)}>
        <svg viewBox="0 0 20 20" aria-hidden><path d="M7.5 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6M2 17c0-3 2.5-5 5.5-5s5.5 2 5.5 5M13.500 9.500a2.500 2.500 0 1 0 0-5M15 12.5c2 .5 3.200 2.200 3.200 4.500" /></svg>
      </button>
      {ouvert && (
        <div className="voile" onClick={fermer}>
          <div className="boite" role="dialog" aria-modal="true" aria-label="Travailler à deux" onClick={(e) => e.stopPropagation()}>
            <h2>{invite ? 'Invitation' : 'Travailler à deux'}</h2>
            {invite ? (
              hote && (
                <>
                  <p>{hote.nom} t’invite à poser sur « {hote.titre} ».</p>
                  <label className="champ">Ton nom d’artiste<input value={nom} maxLength={40} onChange={(e) => setNom(e.target.value)} /></label>
                  <button className="bouton grand plein" onClick={() => { garderNom(); rejoindre(invite, hote); fermer(); }}>Rejoindre</button>
                </>
              )
            ) : salon ? (
              <>
                <p>{autre ? `Avec ${autre}. Vos pistes se retrouvent dans ce morceau.` : 'En attente de l’autre artiste : envoie-lui le lien.'}</p>
                <p className="petit lien-invite">{lien()}</p>
                <button className="bouton grand plein" onClick={envoyerLien}>Envoyer le lien</button>
                <button className="bouton clair grand plein" onClick={() => sync(true)}>Synchroniser maintenant</button>
                <p className="petit">Chacun modifie ses propres pistes. Le tempo et le titre sont ceux de la personne qui invite. Ne donne ce lien qu’à ton ou ta partenaire : qui l’a peut écouter le morceau.</p>
                <button className="lien" onClick={arreter}>Arrêter de travailler à deux</button>
              </>
            ) : (
              <>
                <p>Invite un artiste : chacun enregistre sur son téléphone, et vos pistes se retrouvent dans le même morceau.</p>
                <label className="champ">Ton nom d’artiste<input value={nom} maxLength={40} onChange={(e) => setNom(e.target.value)} /></label>
                <button className="bouton grand plein" onClick={creer}>Créer le lien d’invitation</button>
                <p className="petit">Tes pistes de ce morceau seront envoyées en ligne pour que l’autre les reçoive. Elles sont effacées après 60 jours sans activité.</p>
              </>
            )}
            <p className="petit" role="status">{etat}</p>
            <button className="bouton clair plein" onClick={fermer}>Fermer</button>
          </div>
        </div>
      )}
    </>
  );
}
