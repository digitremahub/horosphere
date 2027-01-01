'use client';
import { useState } from 'react';
import { PLANS, type Plan } from '@/lib/plans';
import { PRESETS } from '@/lib/presets';
import { api, message, useApp } from './ctx';

const points = (p: Plan) => [
  `Pistes illimitées, ${p.projets === Infinity ? 'projets illimités' : `${p.projets} projets`}`,
  p.tousPresets ? 'Tous les presets et masterings' : `AutoPitch et ${PRESETS.filter((x) => x.gratuit).length} presets rap`,
  p.wav ? 'Export MP3 et WAV' : 'Export MP3',
  !p.clipsIA ? 'Visuels animés illimités, sans vidéo IA' : `${p.clipsIA} clips IA par mois, visuels animés illimités`,
  `Clips jusqu’à ${p.dureeClipMax === 180 ? '3 min' : `${p.dureeClipMax} s`}${p.filigrane ? ', avec la mention Cabine' : ', sans mention'}`,
  p.pubs ? 'Avec publicité, jamais pendant une prise' : 'Sans publicité',
];

function Connexion() {
  const { recharger, dire } = useApp();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [envoye, setEnvoye] = useState(false);
  const [attente, setAttente] = useState(false);
  const valider = async (e: React.FormEvent) => {
    e.preventDefault();
    setAttente(true);
    try {
      if (!envoye) { await api('/api/auth/code', { email }); setEnvoye(true); }
      else { await api('/api/auth/verify', { email, code }); await recharger(); dire('Te voilà connecté.'); }
    } catch (x) { dire(message(x)); } finally { setAttente(false); }
  };
  return (
    <form className="bloc" onSubmit={valider}>
      <h2>Connexion</h2>
      <p style={{ marginTop: 6 }}>{envoye ? `Entre le code à 6 chiffres envoyé à ${email}.` : 'Sans mot de passe : on t’envoie un code. Le studio marche aussi sans compte.'}</p>
      {envoye
        ? <label className="champ">Code<input key="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value)} /></label>
        : <label className="champ">E-mail<input key="mail" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>}
      <div className="rangee" style={{ marginTop: 12, gap: 18 }}>
        <button className="bouton" disabled={attente}>{envoye ? 'Me connecter' : 'Recevoir mon code'}</button>
        {envoye && <button type="button" className="lien" onClick={() => { setEnvoye(false); setCode(''); }}>Changer d’adresse</button>}
      </div>
    </form>
  );
}

export default function Forfaits() {
  const { moi, plan, recharger, dire } = useApp();
  const [attente, setAttente] = useState(false);
  const choisir = async (p: Plan) => {
    if (!moi.email) {
      dire(moi.configure.comptes ? 'Connecte-toi d’abord, juste au-dessus.' : 'Les abonnements ouvrent bientôt.');
      return document.querySelector('.vue')?.scrollTo({ top: 0, behavior: 'smooth' });
    }
    const change = plan.prixCentimes > 0;
    if (change && !confirm(p.slug === 'pro' ? 'Passer en Pro ? La différence au prorata du mois est débitée maintenant sur ta carte.' : 'Passer en Studio ? Le trop-payé est déduit de ta prochaine facture.')) return;
    setAttente(true);
    try {
      const r = await api<{ url?: string }>('/api/checkout', { plan: p.slug });
      if (r.url) location.href = r.url;
      else { dire('C’est fait. Ton forfait change dans quelques secondes.'); [2000, 6000].forEach((d) => setTimeout(recharger, d)); }
    } catch (e) { dire(message(e)); } finally { setAttente(false); }
  };
  const gerer = async () => { try { location.href = (await api<{ url: string }>('/api/portal', {})).url; } catch (e) { dire(message(e)); } };
  return (
    <>
      {moi.email ? (
        <section className="bloc">
          <h2>Ton compte</h2>
          <p style={{ marginTop: 6 }}>{moi.email}, forfait {plan.nom}.{plan.clipsIA > 0 && ` Clips IA utilisés ce mois-ci : ${moi.clipsUtilises} sur ${plan.clipsIA}.`}</p>
          <div className="rangee" style={{ gap: 20 }}>
            {plan.prixCentimes > 0 && <button className="lien" onClick={gerer}>Factures et résiliation</button>}
            <button className="lien" onClick={async () => { await api('/api/auth/logout', {}); recharger(); }}>Me déconnecter</button>
          </div>
        </section>
      ) : moi.configure.comptes && <Connexion />}
      {Object.values(PLANS).map((p) => (
        <section key={p.slug} className={`forfait ${p.slug === 'studio' ? 'fort' : ''}`}>
          <div className="rangee entre"><h2>{p.nom}</h2><span className="prix">{(p.prixCentimes / 100).toLocaleString('fr-FR', { minimumFractionDigits: p.prixCentimes ? 2 : 0 })} €{p.prixCentimes > 0 && <small> par mois</small>}</span></div>
          <ul>{points(p).map((x) => <li key={x}>{x}</li>)}</ul>
          {p.slug === plan.slug ? <p className="petit">C’est ton forfait.</p> : p.prixCentimes > 0 && <button className={`bouton plein ${p.slug === 'studio' ? '' : 'clair'}`} disabled={attente} onClick={() => choisir(p)}>Choisir {p.nom}</button>}
        </section>
      ))}
      <p className="petit" style={{ marginTop: 20 }}>Sans engagement : tu résilies depuis ton compte et tu gardes ton forfait jusqu’à la fin du mois payé. Tes projets restent sur ton téléphone.</p>
    </>
  );
}
