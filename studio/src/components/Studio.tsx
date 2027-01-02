'use client';
import { lireSecours, siLibre, viderSecours } from '@/audio/secours';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { BEATS, rendreBeat, type Beat } from '@/audio/beats';
import { mp3, wav } from '@/audio/encode';
import { fichierProfond } from '@/audio/profond';
import { engine, reconstruire } from '@/audio/engine';
import { lireAudio, prisesPerdues, sauverAudio, sauverMedia, supprimerProjet } from '@/audio/store';
import type { Casque } from '@/audio/micro';
import { diagnostic, enTexte } from '@/audio/diagnostic';
import { FORCES, type Bilan } from '@/audio/mastering';
import { PROPRE } from '@/audio/nettoyage';
import type { Gamme } from '@/audio/pitch';
import { MASTERINGS, NOTES, FINITION, NEUTRE, PRESETS, RACK, getPreset, reglagesDe, retoucher, valeursDe, type Cle, type Molettes, type Finition, type MonPreset, type Reglages, type VoicePreset } from '@/lib/presets';
import { aimanter, boucleIci, calerBoucle, couper, decalerPiste, deplacer, dupliquer, effacer, finProjet, remplacer, nomPiste, pisteLibre } from '@/lib/edition';
import { proteger } from '@/lib/collab';
import { uid, type Boucle, type Clip, type Track } from '@/lib/project';
import { message, temps, useApp } from './ctx';
import Pub from './Pub';
import Timeline, { couleur } from './Timeline';
import Evolution from './Evolution';
import Molette from './Molette';
import { EVOLUTIFS, type CleEvo, type Evolutions } from '@/lib/evolution';

// Gardé hors du composant : l'historique survit à un passage par un autre onglet.
type Historique = { avant: Track[][]; apres: Track[][]; cle: string; quand: number };
const historiques = new Map<string, Historique>();

function Bascule({ nom, on, onChange }: { nom: string; on: boolean; onChange: (v: boolean) => void }) {
  return <div className="rangee entre"><h3>{nom}</h3><button className="bascule" role="switch" aria-checked={on} aria-label={nom} onClick={() => onChange(!on)} /></div>;
}
const Cadenas = () => <svg viewBox="0 0 12 12" aria-label="Forfait Studio"><path d="M2.5 5.5h7v5h-7zM4 5.5V3.8a2 2 0 0 1 4 0v1.7" /></svg>;
const pct = (v: number) => `${Math.round(v * 100)} %`;
type Etape = 'instru' | 'voix' | 'finir';
const ETAPES: [Etape, string][] = [['instru', 'Instru'], ['voix', 'Voix'], ['finir', 'Finir']];
const CASQUES = [['filaire', 'Filaire'], ['bluetooth', 'Bluetooth'], ['aucun', 'Sans casque']] as const;
type Son = Pick<Track, 'preset' | 'reglages' | 'effets' | 'autopitch' | 'propre'>;
/** Tout ce qui fait le son d'une voix, toujours dans le même ordre pour être comparable. */
const sonDe = (t?: Son): Son => ({
  preset: t?.preset ?? 'studio', reglages: t?.reglages, effets: t?.effets ?? 1,
  autopitch: t?.autopitch ?? { ...getPreset('studio').pitch }, propre: t?.propre ?? PROPRE,
});
const RACCOURCIS: [string, [string, string][]][] = [
  ['Lecture', [['Espace', 'Lire ou arrêter'], ['Maj Espace', 'Lire depuis le début'], ['Entrée', 'Revenir au début'], ['R', 'Enregistrer ou arrêter la prise'], ['C', 'Lecture en boucle'], ['M', 'Métronome']]],
  ['Morceaux', [['S', 'Couper au trait blanc'], ['Ctrl C', 'Copier'], ['Ctrl X', 'Couper et garder'], ['Ctrl V', 'Coller au trait blanc'], ['Alt glisser', 'Dupliquer'], ['Suppr', 'Effacer']]],
  ['Pistes', [['Maj M', 'Couper le son'], ['Maj S', 'Écouter seule'], ['Maj T', 'Ajouter une piste'], ['Maj D', 'Dupliquer la piste'], ['Maj Suppr', 'Supprimer la piste']]],
  ['Projet', [['Ctrl Z', 'Annuler'], ['Ctrl Maj Z', 'Rétablir'], ['Ctrl +', 'Zoomer'], ['Ctrl −', 'Dézoomer'], ['Ctrl /', 'Afficher cette liste']]],
];

const ORDINATEUR = '(min-width: 1000px)';
const ecouterLargeur = (f: () => void) => { const m = matchMedia(ORDINATEUR); m.addEventListener('change', f); return () => m.removeEventListener('change', f); };

type Onglet = 'instru' | 'micro' | 'paroles' | 'projet' | 'sortie' | 'clip' | 'piste' | 'mix' | 'voix' | 'fx' | 'evo';
const TITRES: Partial<Record<Onglet, string>> = { instru: 'Instrus', micro: 'Micro et casque', paroles: 'Paroles', projet: 'Projet', sortie: 'Exporter', clip: 'Morceau' };
const DE_PISTE: Onglet[] = ['mix', 'voix', 'fx', 'evo'];

const cote = (v: number) => (Math.abs(v) < 0.03 ? 'centre' : `${Math.round(Math.abs(v) * 100)} ${v < 0 ? 'G' : 'D'}`);
/** Molettes montrées directement dans la vue de toutes les pistes. */
const rapides = (...l: Cle[]) => RACK[0].molettes.filter((m) => l.includes(m.cle));
const RAPIDES = rapides('grave', 'aigu', 'echo', 'reverb'), TONS = rapides('grave', 'medium', 'aigu');
function MoletteDe({ m, v, defaut, piste, evolutions, ouvrir, onChange }: { m: Molettes; v: number; defaut: number; piste?: string; evolutions?: Evolutions; ouvrir?: (k: CleEvo) => void; onChange: (v: number) => void }) {
  const evo = EVOLUTIFS.find((x) => x.cle === m.cle)?.cle;
  const commun = { nom: m.nom, aria: piste && `${m.nom}, ${piste}`, evolue: evo && ouvrir && evolutions?.[evo]?.length ? () => ouvrir(evo) : undefined };
  if (m.choix) {
    const rang = (x: number) => Math.max(0, m.choix!.findIndex(([c]) => Math.abs(c - x) < 0.01));
    return <Molette {...commun} v={rang(v)} min={0} max={m.choix.length - 1} pas={1} defaut={rang(defaut)} affiche={m.choix[rang(v)][1]} onChange={(i) => onChange(m.choix![i][0])} />;
  }
  return <Molette {...commun} v={v} min={m.min} max={m.max} pas={m.pas} log={m.log} defaut={defaut} affiche={m.affiche(v)} onChange={onChange} />;
}

/** Tous les effets d'une piste, rangés par famille. */
function Rack({ base, reglages, rayon, choisir, evolutions, ouvrir, onChange }: { evolutions?: Evolutions; ouvrir?: (k: CleEvo) => void; base: VoicePreset; reglages?: Reglages; rayon: string; choisir: (r: string) => void; onChange: (r: Reglages) => void }) {
  const v = valeursDe(base, reglages), d = reglagesDe(base);
  // Transposer suit une seule voix : sur une instru entière, ça sonnerait faux.
  const familles = RACK.filter((x) => !base.neutre || x.slug !== 'hauteur'), ici = familles.find((x) => x.slug === rayon) ?? familles[0];
  const tourner = (k: Cle, x: number) => onChange(retoucher(base, reglages, k, x));
  const touche = (slug: string) => slug !== 'rapide' && RACK.find((x) => x.slug === slug)!.molettes.some((m) => reglages?.[m.cle] !== undefined);
  return (
    <>
      <div className="rack" role="group" aria-label="Effets">
        {familles.map((x) => <button key={x.slug} aria-pressed={ici.slug === x.slug} data-touche={touche(x.slug)} onClick={() => choisir(x.slug)}>{x.nom}</button>)}
      </div>
      <div className="molettes">
        {ici.molettes.map((m) => <MoletteDe key={ici.slug + m.cle} m={m} evolutions={evolutions} ouvrir={ouvrir} v={v[m.cle]} defaut={d[m.cle]} onChange={(x) => tourner(m.cle, x)} />)}
      </div>
      {ici.slug === 'delay' && <label className="reglage">Ping-pong<span className="petit">Alterne gauche et droite, au casque</span><button className="bascule" role="switch" aria-checked={v.pingpong > 0} aria-label="Ping-pong" onClick={() => tourner('pingpong', v.pingpong ? 0 : 1)} /></label>}
    </>
  );
}

const sec = (v: number) => `${v.toFixed(2).replace('.', ',')} s`;
const lu = (v: number) => v.toFixed(1).replace('.', ',').replace('-', '−');

export default function Studio({ retirer }: { retirer: (id: string) => void }) {
  const { projet, modifier, plan, dire, aller } = useApp();
  const [etat, setEtat] = useState<'arret' | 'prepare' | 'joue' | 'rec'>('arret');
  const [choisie, setChoisie] = useState<string | null>(projet.pistes.find((t) => t.type === 'voix' && !t.auteur)?.id ?? null);
  // Réglages de la prochaine prise : elle reprend les derniers utilisés.
  const [prochaine, setProchaine] = useState<Son>(() => sonDe(projet.pistes.findLast((t) => t.type === 'voix')));
  const [miens, setMiens] = useState<MonPreset[]>([]);
  const [casque, setCasque] = useState<Casque>('filaire');
  const [retard, setRetard] = useState<number | null>(null);
  const [evoCle, setEvoCle] = useState<CleEvo>('echo');
  const [rayon, setRayon] = useState('rapide');
  const [diag, setDiag] = useState<string | null>(null);
  const [bilan, setBilan] = useState<string | null>(null);
  const [cible, setCible] = useState<string | null>(null);
  const [master, setMaster] = useState<{ cle: string; bilan: Bilan } | null>(null);
  const [ecoute, setEcoute] = useState<'avant' | 'apres' | null>(null);
  const [clipId, setClipId] = useState<string | null>(null);
  const [aimant, setAimant] = useState(false);
  const [onglet, setOnglet] = useState<Onglet | null>(projet.pistes.length ? null : 'instru');
  /** Mode simple : ce qui est ouvert par-dessus la vue des pistes. */
  const [feuille, setFeuille] = useState<'piste' | 'paroles' | 'casque' | null>(null);
  const [avance, setAvance] = useState(() => localStorage.getItem('cabine.mode') === 'avance');
  const [etape, setEtape] = useState<Etape>(projet.pistes.length ? 'voix' : 'instru');
  const zoomer = useRef<(f: number) => void>(() => {});
  const duree = finProjet(projet);
  const [tache, setTache] = useState<string | null>(null);
  const [decalage, setDecalage] = useState(0);
  const horloge = useRef<HTMLSpanElement>(null);
  const projetRef = useRef(projet);
  projetRef.current = projet;
  const etatRef = useRef(etat);
  etatRef.current = etat;

  const piste = projet.pistes.find((t) => t.id === choisie);
  const rec = etat === 'rec';

  useEffect(() => { try { setMiens(JSON.parse(localStorage.getItem('cabine.presets') ?? '[]')); } catch { /* liste illisible : on repart de zéro */ } setCasque((localStorage.getItem('cabine.casque') as Casque | null) ?? (localStorage.getItem('cabine.sansCasque') === '1' ? 'aucun' : 'filaire')); setRetard(Number(localStorage.getItem('cabine.retard')) || null); setDecalage(Number(localStorage.getItem('cabine.decalage') ?? 0)); return () => { engine.finir(0); engine.arreter(); }; }, []);
  useEffect(() => { engine.reglerNiveaux(projet); }, [projet]);

  // Changer le son pendant la lecture la relance au même endroit.
  const signature = JSON.stringify([projet.bpm, projet.tonique, projet.gamme, projet.mastering, projet.finition, projet.pistes.map((t) => [t.id, t.clips, t.preset, t.effets, t.autopitch, t.propre, t.reglages, t.place, t.esquive, t.evolutions])]);
  const sonAvant = useRef(signature);
  useEffect(() => {
    if (sonAvant.current === signature) return;
    sonAvant.current = signature;
    if (etatRef.current !== 'joue') return;
    const t = setTimeout(() => {
      if (etatRef.current === 'joue') engine.jouer(projetRef.current, engine.position).catch((e) => dire(message(e)));
    }, 180);
    return () => clearTimeout(t);
  }, [signature, dire]);

  const boucle = projet.boucle, cleBoucle = boucle?.on ? `${boucle.de}|${boucle.a}` : '';
  const boucleAvant = useRef(cleBoucle);
  useEffect(() => {
    const [de, a] = cleBoucle.split('|').map(Number);
    engine.boucle = cleBoucle ? { de, a } : null;
    if (boucleAvant.current === cleBoucle) return;
    boucleAvant.current = cleBoucle;
    if (etatRef.current === 'joue') engine.jouer(projetRef.current, engine.position).catch((e) => dire(message(e)));
  }, [cleBoucle, dire]);
  useEffect(() => () => { engine.boucle = null; }, []);
  const [metro, setMetro] = useState(() => localStorage.getItem('cabine.metro') === '1');
  useEffect(() => { engine.metronome = metro; localStorage.setItem('cabine.metro', metro ? '1' : '0'); }, [metro]);

  const grand = useSyncExternalStore(ecouterLargeur, () => matchMedia(ORDINATEUR).matches, () => false);
  // Le modèle de voix (12 Mo) arrive pendant qu'on choisit son instru, pas après la prise.
  useEffect(() => {
    if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
    const t = setTimeout(() => { fichierProfond(120000).catch(() => {}); }, 2500);
    return () => clearTimeout(t);
  }, []);
  // Clavier d'ordinateur : les raccourcis habituels d'un logiciel de son.
  const [aide, setAide] = useState(false);
  const copie = useRef<{ clip: Clip; piste: string; type: Track['type'] } | null>(null);
  const clavier = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    const f = (e: KeyboardEvent) => clavier.current(e);
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, []);

  // Tout se prépare pendant que l'écran est au repos : l'appui sur Lire ou Rec est immédiat.
  useEffect(() => {
    let encore = true;
    const t = setTimeout(() => { if (etatRef.current === 'arret') engine.prechauffer(projetRef.current, () => encore).catch(() => {}); }, 400);
    return () => { encore = false; clearTimeout(t); };
  }, [signature]);

  useEffect(() => {
    let raf = 0;
    const boucle = () => {
      const pos = engine.position;
      if (horloge.current) horloge.current.textContent = temps(pos);
      if (etatRef.current === 'joue' && duree && !engine.enBoucle && pos > duree + 1.5) { engine.arreter(); engine.placer(0); setEtat('arret'); }
      raf = requestAnimationFrame(boucle);
    };
    raf = requestAnimationFrame(boucle);
    return () => cancelAnimationFrame(raf);
  }, [duree]);

  const essayer = async (nom: string | null, f: () => Promise<void>) => {
    setTache(nom);
    try { await f(); } catch (e) { dire(message(e)); } finally { setTache(null); }
  };
  const histo = () => {
    let h = historiques.get(projet.id);
    if (!h) historiques.set(projet.id, (h = { avant: [], apres: [], cle: '', quand: 0 }));
    return h;
  };
  /** Toute modification des pistes passe ici, donc s'annule. `cle` regroupe
   *  les mouvements continus d'un même curseur. */
  const protege = (pistes: Track[]) => {
    const r = proteger(projetRef.current.pistes, pistes);
    if (r.refuse) dire('Cette piste est à l’autre artiste : tu peux seulement régler son volume ou la couper.');
    return r.pistes;
  };
  const editer = (voulu: Track[], cle = '') => {
    const pistes = protege(voulu);
    const h = histo();
    if (!cle || h.cle !== cle || Date.now() - h.quand > 900) h.avant = [...h.avant.slice(-49), projetRef.current.pistes];
    h.apres = [];
    h.cle = cle;
    h.quand = Date.now();
    modifier((p) => ({ ...p, pistes }));
  };
  const voyager = (sens: 'avant' | 'apres') => {
    const h = histo();
    const cible = h[sens].pop();
    if (!cible) return;
    h[sens === 'avant' ? 'apres' : 'avant'].push(projet.pistes);
    h.cle = '';
    modifier((p) => ({ ...p, pistes: protege(cible) }));
  };
  const majPiste = (id: string, x: Partial<Track>) => editer(projetRef.current.pistes.map((t) => (t.id === id ? { ...t, ...x } : t)), id + Object.keys(x));
  const ajouter = async (b: AudioBuffer, t: Partial<Track> & Pick<Track, 'nom' | 'type'>, debut = 0) => {
    const audioId = uid();
    await sauverAudio({ id: audioId, sampleRate: b.sampleRate, canaux: Array.from({ length: Math.min(2, b.numberOfChannels) }, (_, i) => b.getChannelData(i)) });
    const n: Track = { id: uid(), clips: [{ id: uid(), audioId, debut, de: 0, duree: b.duration }], volume: 0.8, pan: 0, muet: false, solo: false, preset: 'studio', effets: 1, autopitch: { actif: false, force: 1, vitesse: 15 }, ...t };
    return n;
  };
  const nomNeuf = () => nomPiste(projetRef.current.pistes);
  const renommer = (t: Track) => { const n = prompt('Nom de la piste', t.nom)?.trim(); if (n) majPiste(t.id, { nom: n.slice(0, 40) }); };
  const ouvrirEvo = (id: string, k: CleEvo) => { setChoisie(id); setClipId(null); setEvoCle(k); setOnglet('evo'); };
  const pisteVide = () => {
    const t: Track = { id: uid(), nom: nomNeuf(), type: 'voix', clips: [], volume: 1, pan: 0, muet: false, solo: false, ...prochaine };
    editer([...projetRef.current.pistes, t]);
    setChoisie(t.id);
    setClipId(null);
    setOnglet('piste');
  };
  /** Pose une voix dans la piste vide prévue, ou dans une nouvelle. */
  const poserVoix = (t: Track, libre: Track | undefined) => {
    const l = projetRef.current.pistes;
    const fini = libre ? { ...libre, clips: t.clips, ...(t.nom ? { nom: t.nom } : {}) } : { ...t, nom: t.nom || nomNeuf() };
    editer(libre ? l.map((x) => (x.id === libre.id ? fini : x)) : [...l, fini]);
    setChoisie(fini.id);
    setClipId(fini.clips[0].id);
    setOnglet(null);
    setFeuille(null);
    return fini;
  };
  /** En mode simple, l'instru choisie se fait entendre aussitôt. */
  const faireEcouter = async () => {
    if (avance) return;
    await new Promise((res) => setTimeout(res, 30));
    if (await engine.jouer(projetRef.current, 0)) setEtat('joue');
  };
  const maison = (t: Track) => t.type === 'instru' && BEATS.some((b) => b.nom === (t.source ?? t.nom));
  const poserBeat = (beat: Beat) => essayer(`Préparation de « ${beat.nom} »`, async () => {
    const avant = projetRef.current.pistes.find(maison);
    if (!avance) { engine.arreter(); setEtat('arret'); }
    const t = await ajouter(await rendreBeat(beat), { nom: avant && avant.nom !== avant.source && avant.source ? avant.nom : nomNeuf(), source: beat.nom, type: 'instru' });
    modifier((p) => ({ ...p, bpm: beat.bpm, tonique: beat.tonique, gamme: beat.gamme }));
    // Essayer une autre instru maison remplace la précédente.
    editer([t, ...projetRef.current.pistes.filter((x) => !maison(x))]);
    setOnglet(null);
    await faireEcouter();
  });
  const importer = (f: File | undefined, type: 'instru' | 'voix') => f && essayer('Import du fichier', async () => {
    const ctx = await engine.contexte();
    const b = await ctx.decodeAudioData(await f.arrayBuffer()).catch(() => { throw new Error('Ce fichier n’est pas lisible. Essaie un MP3, un WAV ou un M4A.'); });
    if (b.duration > 600) throw new Error('Le fichier dépasse 10 minutes.');
    const t = await ajouter(b, { nom: type === 'voix' ? '' : nomNeuf(), type, ...(type === 'voix' ? { ...prochaine, volume: 1 } : { source: f.name.replace(/\.[^.]+$/, '').slice(0, 40) }) });
    if (type === 'voix') { poserVoix(t, pisteLibre(projetRef.current.pistes, choisie)); return dire('Voix ajoutée, avec le preset choisi.'); }
    // La piste vide qu'on vient d'ouvrir laisse sa place au son importé.
    const vierge = onglet === 'piste' && piste && !piste.clips.length ? piste.id : null;
    editer([t, ...projetRef.current.pistes.filter((x) => x.id !== vierge)]);
    setChoisie(t.id);
    setClipId(t.clips[0].id);
    setOnglet(null);
    if (!avance) { engine.arreter(); setEtat('arret'); return faireEcouter(); }
    dire('Instru ajoutée. Règle son tempo et sa tonalité pour que l’AutoPitch tombe juste.');
  });

  const lire = async () => {
    if (etat === 'joue' || etat === 'prepare') { engine.arreter(); return setEtat('arret'); }
    if (!duree) return dire('Choisis d’abord une instru, ou enregistre une voix.');
    const pos = engine.position, b = projet.boucle;
    const depuis = b?.on ? (pos < b.de || pos >= b.a - 0.02 ? b.de : pos) : pos >= duree ? 0 : pos;
    setEcoute(null);
    setEtat('prepare');
    try { if (await engine.jouer(projet, depuis)) setEtat('joue'); }
    catch (e) { setEtat('arret'); dire(message(e)); }
  };
  const depart = useRef(0);
  const aRefaire = useRef<{ piste: string; clip: string } | null>(null);
  const enregistrer = async (o: { de?: number; refait?: { piste: string; clip: string } } = {}) => {
    if (rec) return stop();
    engine.arreter();
    depart.current = o.de ?? (engine.position >= duree && duree > 0 ? 0 : engine.position);
    engine.placer(depart.current);
    aRefaire.current = o.refait ?? null;
    setEtat('prepare');
    setEcoute(null);
    setCible(o.refait?.piste ?? pisteLibre(projet.pistes, choisie)?.id ?? null);
    try {
      await engine.enregistrer(o.refait ? { ...projet, pistes: effacer(projet.pistes, o.refait.clip) } : projet, depart.current, casque, decalage, casque === 'bluetooth' && retard ? retard : undefined);
      setEtat('rec');
    } catch (e) { engine.arreter(); setEtat('arret'); dire(message(e)); }
  };
  const stop = () => essayer('Traitement de la voix', async () => {
    setEtat('arret');
    const prise = await engine.finir(decalage);
    engine.placer(depart.current);
    if (!prise) { viderSecours().catch(() => {}); return dire('Prise trop courte, rien n’a été gardé.'); }
    const b = new AudioBuffer({ length: prise.canaux[0].length, sampleRate: prise.sampleRate });
    b.copyToChannel(prise.canaux[0] as Float32Array<ArrayBuffer>, 0);
    const pic = prise.canaux[0].reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    if (pic > 0.985) dire('Ta voix sature le micro. Recule un peu et refais la prise, le nettoyage ne peut pas le réparer.');
    else if (prise.etroit) dire('Ton téléphone a gardé le micro du casque, en qualité appel : le son est étouffé. Essaie un casque filaire, ou éteins le Bluetooth et choisis « Sans casque ».');
    else if (pic < 0.03) dire('La prise est très faible. Rapproche-toi du micro, à une main de distance.');
    if (engine.casqueSansFil && casque === 'filaire') {
      setCasque('bluetooth');
      localStorage.setItem('cabine.casque', 'bluetooth');
      if (!prise.etroit) dire(`Casque Bluetooth détecté : règle son retard dans « ${avance ? 'Micro' : 'Casque'} », sinon ta voix tombera à côté de l’instru.`);
    }
    setBilan(`Dernière prise : ${prise.micro.nom}, ${prise.etroit ? 'qualité appel' : 'pleine qualité'}${engine.incidents.length ? `. Coupures : ${engine.incidents.slice(0, 6).join(', ')}` : ''}`);
    // Dit tout de suite, avec l'heure : c'est ce qu'il faut rapporter pour trouver la cause.
    // Passer sur une autre application pour lire son texte n'est pas une coupure.
    const coupures = engine.incidents.filter((i) => !i.startsWith('app en arrière-plan'));
    if (coupures.length) dire(`Coupure pendant la prise : ${coupures.slice(0, 3).join(', ')}. Ce qui a été capté est gardé.`);
    const t = await ajouter(b, { nom: '', type: 'voix', volume: 1, ...prochaine }, depart.current);
    viderSecours().catch(() => {});
    const r = aRefaire.current, ancienne = r && projetRef.current.pistes.find((x) => x.id === r.piste && x.clips.some((c) => c.id === r.clip));
    const fini = ancienne ? poserVoix({ ...t, nom: '', clips: ancienne.clips.map((c) => (c.id === r.clip ? t.clips[0] : c)) }, ancienne) : poserVoix(t, projetRef.current.pistes.find((x) => x.id === cible && !x.clips.length));
    setClipId(avance ? fini.clips[0].id : null);
    await regler(fini.id);
    // On réécoute tout de suite le résultat, depuis le début de la prise.
    setEcoute(null);
    if (await engine.jouer(projetRef.current, depart.current)) setEtat('joue');
  });
  const stopRef = useRef(stop);
  stopRef.current = stop;
  useEffect(() => {
    engine.surPerte = () => { if (etatRef.current === 'rec') void stopRef.current(); };
    return () => { engine.surPerte = undefined; };
  }, []);

  // Rien ne doit couper une prise : ni la veille, ni le bouton retour, ni un rechargement.
  const enPrise = etat === 'rec' || etat === 'prepare';
  const retour = useRef(false);
  useEffect(() => {
    if (!enPrise) return;
    let fini = false, veille: WakeLockSentinel | undefined;
    const eveiller = async () => {
      if (document.hidden) return;
      try {
        const v = await navigator.wakeLock.request('screen');
        if (fini) void v.release(); else veille = v;
      } catch { if (!fini) dire('Ton téléphone refuse de garder l’écran allumé (économie d’énergie ?). Touche l’écran de temps en temps pendant la prise.'); }
    };
    void eveiller();
    if (!retour.current) { history.pushState(history.state, ''); retour.current = true; }
    const arriere = () => { history.pushState(history.state, ''); dire('Prise en cours : touche le bouton rouge pour la terminer.'); };
    const quitter = (e: BeforeUnloadEvent) => e.preventDefault();
    document.addEventListener('visibilitychange', eveiller);
    window.addEventListener('popstate', arriere);
    window.addEventListener('beforeunload', quitter);
    return () => {
      fini = true;
      void veille?.release();
      document.removeEventListener('visibilitychange', eveiller);
      window.removeEventListener('popstate', arriere);
      window.removeEventListener('beforeunload', quitter);
    };
  }, [enPrise, dire]);

  // La page est morte pendant une prise : on ramène ce qui avait été capté.
  const secouru = useRef(false);
  useEffect(() => {
    if (secouru.current || engine.enPrise) return;
    secouru.current = true;
    siLibre(async () => {
      const s = await lireSecours();
      if (!s) return;
      const canaux = reconstruire(s.morceaux, s.entete);
      if (canaux) {
        const b = new AudioBuffer({ length: canaux[0].length, sampleRate: s.entete.sampleRate });
        b.copyToChannel(canaux[0] as Float32Array<ArrayBuffer>, 0);
        poserVoix(await ajouter(b, { nom: '', type: 'voix', volume: 1, ...prochaine }, s.entete.de), undefined);
        if (!avance) setEtape('voix');
        dire('Ta dernière prise avait été interrompue. Elle est récupérée.');
      }
      await viderSecours();
    }).catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /** Dose la voix et l'instru. Rend faux si rien à doser (pas d'instru sous la voix). */
  const regler = async (id: string) => {
    setTache('Réglage de ta voix');
    // Laisse React enregistrer la piste qu'on vient de poser.
    await new Promise((res) => setTimeout(res, 30));
    const b = await engine.equilibrer(projetRef.current, id);
    if (!b) { const t = projetRef.current.pistes.find((x) => x.id === id); if (t) await engine.buffers(t, projetRef.current); return false; }
    editer(projetRef.current.pistes.map((t) => (t.id === id ? { ...t, volume: b.voix }
      : t.type === 'instru' ? { ...t, volume: Math.round(t.volume * b.instru * 100) / 100, place: b.place ?? t.place } : t)));
    return true;
  };
  const reglerPiste = (id: string) => essayer('Réglage de ta voix', async () => {
    if (!(await regler(id))) return dire('Il faut une instru sous cette voix pour régler leur équilibre.');
    dire('Voix réglée devant l’instru. « Annuler » revient en arrière.');
  });
  // Prises présentes sur le téléphone mais rattachées à aucun projet.
  const [perdues, setPerdues] = useState<string[]>([]);
  useEffect(() => { if (onglet === 'projet') prisesPerdues().then(setPerdues, () => {}); }, [onglet]);
  const ramener = () => essayer('Récupération des prises', async () => {
    const ici = new Set(projetRef.current.pistes.flatMap((t) => t.clips.map((c) => c.audioId)));
    const l: Track[] = [];
    for (const id of perdues) {
      const a = ici.has(id) ? undefined : await lireAudio(id);
      if (!a) continue;
      l.push({ id: uid(), nom: `Retrouvée ${l.length + 1}`, type: a.canaux.length > 1 ? 'instru' : 'voix', clips: [{ id: uid(), audioId: id, debut: 0, de: 0, duree: a.canaux[0].length / a.sampleRate }], volume: 1, pan: 0, muet: true, solo: false, ...prochaine, ...(a.canaux.length > 1 ? { reglages: undefined } : {}) });
    }
    setPerdues([]);
    if (!l.length) return dire('Ces prises sont déjà dans ton projet.');
    editer([...projetRef.current.pistes, ...l]);
    setOnglet(null);
    dire(`${l.length} ${l.length > 1 ? 'prises ramenées' : 'prise ramenée'}, en muet. Ouvre les réglages d’une piste pour l’écouter.`);
  });
  const brutDe = (t: Track) => engine.brut((t.clips.find((c) => c.id === clipId) ?? t.clips[0]).audioId);
  /** La prise entière, telle que le micro l'a captée. MP3 mono : environ 1 Mo par minute. */
  const sortirBrute = (t: Track) => essayer('Préparation de la prise', async () => {
    const b = await brutDe(t), mono = new AudioBuffer({ length: b.length, sampleRate: b.sampleRate });
    mono.copyToChannel(b.getChannelData(0), 0);
    const f = new File([await mp3(mono, (x) => setTache(`Encodage MP3, ${Math.round(x * 100)} %`), 128)], `${t.nom.replace(/[\\/:*?"<>|]/g, '')} brute.mp3`, { type: 'audio/mpeg' });
    const telecharger = () => {
      const a = document.createElement('a'), url = URL.createObjectURL(f);
      a.href = url; a.download = f.name; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      dire(`Prise complète téléchargée, ${(f.size / 1e6).toFixed(1).replace('.', ',')} Mo.`);
    };
    if (!navigator.canShare?.({ files: [f] })) return telecharger();
    try { await navigator.share({ files: [f] }); }
    catch (e) { if (!(e instanceof DOMException && e.name === 'AbortError')) telecharger(); }
  });
  const diagnostiquer = (t: Track) => essayer('Analyse de la voix', async () => {
    const b = await brutDe(t);
    await new Promise((res) => setTimeout(res, 30)); // laisse le message s'afficher
    const d = diagnostic(b.getChannelData(0).subarray(0, 120 * b.sampleRate), b.sampleRate);
    if (!d) return dire('Cette prise est trop courte ou silencieuse pour être analysée.');
    setDiag(enTexte(t.nom, d, [`${casque}${casque === 'bluetooth' && retard ? ` ${Math.round(retard * 1000)} ms` : ''}${bilan ? `, ${bilan}` : ''}`, /\(([^)]*)\)/.exec(navigator.userAgent)?.[1] ?? '']));
  });
  const reglerRetard = () => essayer('Écoute des bips, ne bouge pas', async () => {
    setEtat('arret');
    const s = await engine.calibrer();
    if (s === null) return dire('Bips non reconnus. Monte le volume, colle bien l’écouteur au micro du téléphone et recommence.');
    setRetard(s);
    localStorage.setItem('cabine.retard', String(s));
    dire(`Retard du casque : ${Math.round(s * 1000)} ms. Tes prises seront calées dessus.`);
  });
  const supprimer = (t: Track) => {
    editer(projet.pistes.filter((x) => x.id !== t.id));
    setChoisie(null);
    dire(`« ${t.nom} » supprimée. « Annuler » la ramène.`);
  };
  const clip = piste?.clips.find((c) => c.id === clipId);
  const couperIci = () => {
    const pos = aimant ? aimanter(engine.position, projet.bpm) : engine.position;
    const dedans = (c: { debut: number; duree: number }) => pos > c.debut && pos < c.debut + c.duree;
    const cible = clip && dedans(clip) ? clip : piste?.clips.find(dedans);
    const id = uid();
    const r = cible && couper(projet.pistes, cible.id, pos, id);
    if (!r) return dire(piste ? `Place le trait blanc sur la partie de « ${piste.nom} » à couper.` : 'Touche d’abord la piste à couper.');
    editer(r);
    setClipId(id);
  };
  const majClip = (x: Partial<Clip>) => { if (clip) editer(remplacer(projetRef.current.pistes, { ...clip, ...x }), `morceau${clip.id}${Object.keys(x)}`); };
  const refaire = (nom: string, o: { envers?: boolean; vitesse?: number }) => {
    if (!clip) return;
    return essayer(nom, async () => {
      const b = await engine.refaire(clip, o), audioId = uid();
      await sauverAudio({ id: audioId, sampleRate: b.sampleRate, canaux: Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i)) });
      editer(remplacer(projetRef.current.pistes, { ...clip, audioId, de: 0, duree: b.duration }));
    });
  };
  const finition = { ...FINITION, ...projet.finition };
  const finir = (x: Partial<Finition>) => modifier((p) => ({ ...p, finition: { ...FINITION, ...p.finition, ...x } }));
  const doubler = () => { if (clip) { const id = uid(); editer(dupliquer(projet.pistes, clip.id, id)); setClipId(id); } };
  const pisteNue = piste && !piste.clips.length;
  const effacerClip = () => { if (clip) { editer(effacer(projet.pistes, clip.id)); setClipId(null); } else if (pisteNue) supprimer(piste); };
  const caler = (d: number) => {
    if (!piste) return;
    editer(clip ? deplacer(projet.pistes, clip.id, clip.debut + d) : projet.pistes.map((t) => (t.id === piste.id ? decalerPiste(t, d) : t)), `calage${clip?.id ?? piste.id}`);
  };
  const exporter = (format: 'mp3' | 'leger' | 'wav') => {
    if (format === 'wav' && !plan.wav) return dire('L’export WAV est dans les forfaits Studio et Pro.', true);
    engine.arreter(); setEtat('arret');
    return essayer('Mixage et mastering', async () => {
      const mix = await engine.mixer(projet);
      const blob = format === 'wav' ? wav(mix) : await mp3(mix, (x) => setTache(`Encodage MP3, ${Math.round(x * 100)} %`), format === 'leger' ? 128 : 256);
      await sauverMedia({ id: uid(), blob, titre: projet.nom, cree: Date.now() });
      aller('partage');
    });
  };
  const auto = projet.mastering in FORCES;
  const aJour = auto && master?.cle === engine.cleMaster(projet);
  const masteriser = () => essayer('Mastering en cours', async () => {
    engine.arreter(); setEtat('arret'); setEcoute(null);
    const p = projetRef.current;
    const { bilan: b } = await engine.masteriser(p);
    setMaster({ cle: engine.cleMaster(p), bilan: b });
  });
  const comparer = async (v: 'avant' | 'apres') => {
    if (etat === 'joue' && ecoute === v) { engine.arreter(); setEcoute(null); return setEtat('arret'); }
    const pos = engine.position >= duree ? 0 : engine.position;
    try {
      const ok = v === 'avant' ? await engine.jouer({ ...projet, mastering: 'naturel' }, pos) : await engine.jouer(projet, pos, 0, (await engine.masteriser(projet)).son, pos);
      if (ok) { setEcoute(v); setEtat('joue'); }
    } catch (e) { dire(message(e)); }
  };
  // Sans piste de voix choisie, on règle la dernière : ça s'entend toujours.
  const voix = piste?.type === 'voix' ? piste : projet.pistes.findLast((t) => t.type === 'voix' && !t.auteur);
  const son = voix ? sonDe(voix) : prochaine;
  const base = getPreset(son.preset);
  const retouche = Object.keys(son.reglages ?? {}).length > 0;
  const regle = (x: Partial<Son>) => {
    setProchaine({ ...son, ...x });
    if (voix) majPiste(voix.id, x);
  };
  const verrouille = (slug: string) => !getPreset(slug).gratuit && !plan.tousPresets;
  const appliquerPreset = (slug: string) => {
    const p = getPreset(slug);
    if (verrouille(slug)) return dire(`« ${p.nom} » est dans les forfaits Studio et Pro.`, true);
    // « Original » coupe le nettoyage ; en sortir le remet, sinon on garde celui de la piste.
    const avant = { ...PROPRE, ...son.propre }, net = p.brut ? { ...avant, actif: false } : getPreset(son.preset).brut ? { ...avant, actif: true } : son.propre;
    regle({ preset: slug, autopitch: { ...p.pitch }, reglages: undefined, effets: 1, propre: net });
  };
  const garderMiens = (l: MonPreset[]) => { setMiens(l); localStorage.setItem('cabine.presets', JSON.stringify(l)); };
  const enregistrerPreset = () => {
    const nom = prompt('Nom de ton preset', 'Ma voix')?.trim().slice(0, 24);
    if (!nom) return;
    garderMiens([...miens.filter((m) => m.nom !== nom), { id: uid(), nom, ...son }]);
    dire(`« ${nom} » est dans tes presets, pour tous tes projets.`);
  };
  const memeSon = (m: MonPreset) => JSON.stringify(sonDe(m)) === JSON.stringify(son);
  const placer = (pos: number) => {
    if (rec || etat === 'prepare') return;
    if (etat === 'joue') engine.jouer(projet, pos).catch((e) => dire(message(e)));
    else engine.placer(pos);
  };

  const occupe = tache !== null;
  const mettreCasque = (k: Casque) => { setCasque(k); localStorage.setItem('cabine.casque', k); };
  const changerMode = (v: boolean) => { localStorage.setItem('cabine.mode', v ? 'avance' : 'simple'); setAvance(v); setClipId(null); setFeuille(null); if (v) setOnglet(projet.pistes.length ? null : 'instru'); else setEtape(projet.pistes.length ? 'voix' : 'instru'); };
  const allerA = (e: Etape) => { engine.arreter(); engine.placer(0); setEtat('arret'); setClipId(null); setFeuille(null); setEtape(e); };
  const reglerLa = (id: string) => { setChoisie(id); setClipId(null); if (avance) setOnglet('mix'); else setFeuille('piste'); };
  const vide = !duree && !rec;

  const propre = { ...PROPRE, ...son.propre };
  const mien = miens.find(memeSon);
  const info = tache ? `${tache}…`
    : rec ? 'Quatre temps de décompte, puis c’est à toi.'
    : clip ? 'Appui long pour le déplacer.'
    : vide ? 'Choisis une instru, mets ton casque, pose ta voix.'
    : casque === 'bluetooth' ? (retard ? 'Bluetooth : chante dans le micro du téléphone.' : 'Bluetooth : règle d’abord le retard, dans « Micro ».')
    : 'Casque Bluetooth ? Indique-le dans « Micro ».';

  const touches = (
    <>
          <button className="rond" aria-label="Revenir au début" disabled={rec} onClick={() => { engine.arreter(); engine.placer(0); setEtat('arret'); }}><svg viewBox="0 0 20 20" aria-hidden><path d="M3 3h3v14H3zM17 3v14L7 10z" /></svg></button>
          <button className="rond rec" data-on={rec} aria-label={rec ? 'Terminer la prise' : 'Enregistrer'} disabled={occupe || etat === 'prepare'} onClick={() => enregistrer()}><i /></button>
          <button className="rond lire" aria-label={etat === 'joue' ? 'Arrêter' : 'Lire'} disabled={rec || occupe} onClick={lire}><svg viewBox="0 0 20 20" aria-hidden>{etat === 'joue' ? <path d="M4 4h12v12H4z" /> : <path d="M5 2v16l13-8z" />}</svg></button>
    </>
  );
  const poserBoucle = (b: Boucle) => modifier((p) => ({ ...p, boucle: b }));
  const timeline = (
      <Timeline projet={projet} choisie={choisie} clipId={clipId} rec={rec} cible={rec ? cible : null} aimant={aimant} zoomRef={zoomer}
        onChoisir={(t, c) => { setChoisie(t); setClipId(c); }} onPlacer={placer}
        onClip={(c) => editer(remplacer(projetRef.current.pistes, c))}
        onBoucle={poserBoucle}
        onCopie={(c) => { const n = { ...c, id: uid() }; editer(projetRef.current.pistes.map((t) => (t.clips.some((x) => x.id === c.id) ? { ...t, clips: [...t.clips, n] } : t))); setClipId(n.id); }} onRegler={reglerLa}>
        {avance && !rec && <button className="ajout" aria-pressed={onglet === 'piste'} onClick={() => pisteVide()}><svg viewBox="0 0 20 20" aria-hidden><path d="M10 4v12M4 10h12" /></svg>Ajouter une piste</button>}
      </Timeline>
  );
  const basculerBoucle = () => {
    if (boucle?.on) return poserBoucle({ ...boucle, on: false });
    const z = clip ? calerBoucle(clip.debut, clip.debut + clip.duree, projet.bpm) : boucle ?? boucleIci(Math.min(engine.position, Math.max(0, duree - 0.1)), projet.bpm);
    poserBoucle({ ...z, on: true });
    if (!boucle) dire('Le passage jaune en haut tourne en boucle. Tire ses bords pour le changer.');
  };
  const basculerMetro = () => {
    if (!metro && casque === 'aucun') dire('Sans casque, le micro entendra aussi le métronome.');
    setMetro(!metro);
  };
  const rythme = (
    <span className="retours">
        <button aria-label="Lecture en boucle" aria-pressed={!!boucle?.on} disabled={rec || vide} onClick={basculerBoucle}><svg viewBox="0 0 20 20" aria-hidden><path d="M4 9V8a3 3 0 0 1 3-3h9M13 2l3 3-3 3M16 11v1a3 3 0 0 1-3 3H4M7 18l-3-3 3-3" /></svg></button>
        <button aria-label="Métronome" aria-pressed={metro} onClick={basculerMetro}><svg viewBox="0 0 20 20" aria-hidden><path d="M7.5 3h5L16 17H4zM5 13h10M10 13l5-8" /></svg></button>
    </span>
  );
  const retours = (
    <span className="retours">
        <button aria-label="Annuler" disabled={rec || !histo().avant.length} onClick={() => voyager('avant')}><svg viewBox="0 0 20 20" aria-hidden><path d="M8 4 3 9l5 5M3 9h9a5 5 0 0 1 0 8H9" /></svg></button>
        <button aria-label="Rétablir" disabled={rec || !histo().apres.length} onClick={() => voyager('apres')}><svg viewBox="0 0 20 20" aria-hidden><path d="m12 4 5 5-5 5M17 9H8a5 5 0 0 0 0 8h3" /></svg></button>
    </span>
  );
  const montage = clip && !rec && (
    <div className="outils" role="toolbar" aria-label="Montage">
        <button disabled={rec || !piste} onClick={couperIci}><svg viewBox="0 0 20 20" aria-hidden><circle cx="5" cy="5" r="2.5" /><circle cx="5" cy="15" r="2.5" /><path d="m7 6.5 10 8M7 13.5l10-8" /></svg>Couper</button>
        <button disabled={rec || !clip} onClick={doubler}><svg viewBox="0 0 20 20" aria-hidden><path d="M3 3h10v10H3zM7 13v4h10V7h-4" /></svg>Dupliquer</button>
        <button disabled={rec || (!clip && !pisteNue)} onClick={effacerClip}><svg viewBox="0 0 20 20" aria-hidden><path d="M3 5h14M8 5V3h4v2M5 5l1 12h8l1-12" /></svg>Effacer</button>
        {avance && (
          <>
        <button aria-pressed={aimant} disabled={rec} onClick={() => setAimant(!aimant)}><svg viewBox="0 0 20 20" aria-hidden><path d="M4 3h4v7a2 2 0 0 0 4 0V3h4v7a6 6 0 0 1-12 0zM4 7h4M12 7h4" /></svg>Aimant</button>
        <button aria-label="Dézoomer" onClick={() => zoomer.current(1 / 1.6)}><svg viewBox="0 0 20 20" aria-hidden><circle cx="9" cy="9" r="6" /><path d="m14 14 4 4M6.5 9h5" /></svg>Zoom −</button>
        <button aria-label="Zoomer" onClick={() => zoomer.current(1.6)}><svg viewBox="0 0 20 20" aria-hidden><circle cx="9" cy="9" r="6" /><path d="m14 14 4 4M6.5 9h5M9 6.5v5" /></svg>Zoom +</button>
        <button onClick={() => setOnglet('clip')}><svg viewBox="0 0 20 20" aria-hidden><path d="M3 6h7M14 6h3M3 14h3M10 14h7" /><circle cx="12" cy="6" r="2" /><circle cx="8" cy="14" r="2" /></svg>Régler</button>
          </>
        )}
    </div>
  );
  /** Dans le bandeau, la piste touchée devient celle que les réglages affichent. */
  const suivie = piste ?? voix ?? projet.pistes[0];
  const viser = (id: string | null, c: string | null) => {
    const t = projet.pistes.find((x) => x.id === (id ?? suivie?.id));
    if (!t) return;
    setChoisie(t.id);
    setClipId(c);
    if (onglet === 'voix' || onglet === 'fx') setOnglet(t.type === 'instru' ? 'fx' : 'voix');
  };
  const bandeau = !rec && projet.pistes.some((t) => t.clips.length) && (
    <>
      <Timeline bandeau projet={projet} choisie={suivie?.id ?? null} clipId={clipId} rec={false} cible={null} aimant={aimant} zoomRef={zoomer}
        onChoisir={viser} onPlacer={placer}
        onClip={(c) => editer(remplacer(projetRef.current.pistes, c))}
        onBoucle={poserBoucle}
        onCopie={(c) => { const n = { ...c, id: uid() }; editer(projetRef.current.pistes.map((t) => (t.clips.some((x) => x.id === c.id) ? { ...t, clips: [...t.clips, n] } : t))); setClipId(n.id); }} />
      {montage}
    </>
  );
  const prises = projet.pistes.filter((t) => t.type === 'voix' && t.clips.length), instru = projet.pistes.find((t) => t.type === 'instru');
  const derniere = voix?.clips.length && !voix.auteur ? voix : prises.findLast((t) => !t.auteur), finVoix = prises.length ? Math.max(...prises.flatMap((t) => t.clips.map((c) => c.debut + c.duree))) : 0;
  const ouverts = PRESETS.filter((p) => !verrouille(p.slug)), fermes = PRESETS.length - ouverts.length;
  const vuePistes = !avance && !rec && etape === 'voix' && prises.length > 0 && !feuille;
  const champParoles = <textarea className="texte" aria-label="Paroles" rows={9} placeholder="Une phrase par ligne. Elles s’affichent pendant que tu enregistres." value={projet.paroles} onChange={(e) => modifier((p) => ({ ...p, paroles: e.target.value }))} />;
  const paroles = (
    <details className="pli">
      <summary>Mes paroles<span>{projet.paroles.trim() ? 'Écrites' : 'Facultatif'}</span></summary>
      {champParoles}
    </details>
  );
  const ecouteAvec = (
    <>
      <div className="pads">
        {CASQUES.map(([k, n]) => <button key={k} className="pad" aria-pressed={casque === k} onClick={() => mettreCasque(k)}>{n}</button>)}
      </div>
      <p className="petit" style={{ marginTop: 6 }}>{casque === 'bluetooth' ? 'Chante dans le micro du téléphone, pas dans celui du casque.' : casque === 'aucun' ? 'Ça marche, mais la voix est plus propre avec un casque.' : 'Le meilleur choix pour une voix propre.'}</p>
      {casque === 'bluetooth' && !retard && (
        <div className="conseil">
          <p>À faire une seule fois : colle un écouteur contre le micro, en bas du téléphone, monte le volume et lance les bips.</p>
          <button className="bouton plein" disabled={occupe} onClick={reglerRetard}>Régler mon casque</button>
        </div>
      )}
    </>
  );

  const dupliquerPiste = (t: Track) => {
    const n: Track = { ...t, id: uid(), nom: nomNeuf(), clips: t.clips.map((c) => ({ ...c, id: uid() })) };
    editer(projet.pistes.flatMap((x) => (x.id === t.id ? [x, n] : [x])));
    setChoisie(n.id);
    setClipId(null);
  };
  const coller = () => {
    const c = copie.current;
    if (!c) return;
    // Dans la piste choisie si elle est du même type, sinon là d'où vient le morceau.
    const va = piste?.type === c.type ? piste : projet.pistes.find((t) => t.id === c.piste);
    if (!va) return dire('Choisis une piste où coller le morceau.');
    const n = { ...c.clip, id: uid(), debut: aimant ? aimanter(engine.position, projet.bpm) : engine.position };
    editer(projet.pistes.map((t) => (t.id === va.id ? { ...t, clips: [...t.clips, n] } : t)));
    setChoisie(va.id);
    setClipId(n.id);
  };
  // Mêmes touches que BandLab : help.bandlab.com, « Studio Keyboard Shortcuts ».
  clavier.current = (e) => {
    const el = e.target as HTMLElement;
    if (e.repeat || el.closest('input, textarea, select, [contenteditable]')) return;
    const k = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey, maj = e.shiftKey;
    const fait = (f: () => unknown) => { e.preventDefault(); void f(); };
    if (ctrl && k === '/') return fait(() => setAide((v) => !v));
    if (k === 'escape') return setAide(false);
    if (ctrl && k === 's') return fait(() => dire('Ton projet est déjà enregistré sur cet appareil.'));
    if (e.altKey || occupe || etat === 'prepare') return;
    if (k === ' ' || k === 'enter') {
      if (el.matches('button:focus-visible, summary:focus-visible')) return; // navigation au clavier : la touche appuie sur le bouton
      return fait(() => {
        if (rec) return k === ' ' && stop();
        if (k === ' ' && !maj) return lire();
        placer(0);
        if (k === ' ' && etat !== 'joue') return lire();
      });
    }
    if (k === 'r' && !ctrl && !maj) { if (avance || etape === 'voix') fait(() => (rec ? stop() : enregistrer())); return; }
    if (rec || !(avance || vuePistes)) return;
    if (ctrl) {
      if (k === 'z') fait(() => voyager(maj ? 'apres' : 'avant'));
      else if (k === 'y') fait(() => voyager('apres'));
      else if ((k === 'c' || k === 'x') && clip && piste && !getSelection()?.toString()) fait(() => { copie.current = { clip, piste: piste.id, type: piste.type }; if (k === 'x') effacerClip(); });
      else if (k === 'v' && copie.current) fait(coller);
      else if (k === '+' || k === '=') fait(() => zoomer.current(1.6));
      else if (k === '-') fait(() => zoomer.current(1 / 1.6));
    } else if (maj) {
      if (k === 't' && avance) fait(pisteVide);
      else if (!piste) return;
      else if (k === 'm') fait(() => majPiste(piste.id, { muet: !piste.muet }));
      else if (k === 's') fait(() => majPiste(piste.id, { solo: !piste.solo }));
      else if (k === 'd') fait(() => dupliquerPiste(piste));
      else if (k === 'delete' || k === 'backspace') fait(() => supprimer(piste));
    } else if (k === 's') fait(couperIci);
    else if (k === 'c' && !vide) fait(basculerBoucle);
    else if (k === 'm') fait(basculerMetro);
    else if ((k === 'delete' || k === 'backspace') && clip) fait(effacerClip);
  };
  const panneauAide = aide && (
    <aside className="aide" aria-label="Raccourcis clavier">
      <div className="tete-reglage"><h2>Raccourcis clavier</h2><button className="retour" onClick={() => setAide(false)}>Fermer</button></div>
      {RACCOURCIS.map(([titre, l]) => (
        <dl key={titre}><h3>{titre}</h3>{l.map(([t, quoi]) => <div key={t}><dt>{quoi}</dt><dd>{t.split(' ').map((x) => <kbd key={x}>{x}</kbd>)}</dd></div>)}</dl>
      ))}
      <p className="petit">Sur Mac, Cmd remplace Ctrl.</p>
    </aside>
  );
  const boutonAide = grand && <button aria-pressed={aide} onClick={() => setAide(!aide)}>Raccourcis</button>;

  if (!avance) return (
    <>
      {panneauAide}
      <ol className="etapes">
        {ETAPES.map(([k, n], i) => {
          const fait = k === 'instru' ? !!instru : k === 'voix' ? prises.length > 0 : false;
          return <li key={k}><button aria-current={etape === k ? 'step' : undefined} disabled={rec || occupe || (k === 'finir' && vide)} onClick={() => allerA(k)}><i data-fait={fait && etape !== k}>{fait && etape !== k ? <svg viewBox="0 0 12 12" aria-label="Fait"><path d="m2.5 6.5 2.5 2.5 4.5-5.5" /></svg> : i + 1}</i>{n}</button></li>;
        })}
      </ol>
      {rec || (etape === 'voix' && prises.length > 0 && !feuille) ? timeline : bandeau}
      {vuePistes && montage}

      <div className={vuePistes || rec ? 'panneau simple bas' : 'panneau simple'} key={rec ? 'rec' : etape + feuille}>
        {rec ? (
          <p className="souffleur">{projet.paroles.trim() || <span className="petit">Chante ou rappe maintenant. Touche le bouton rouge quand tu as fini.</span>}</p>
        ) : etape === 'instru' ? (
          <>
            <h2>Choisis une instru</h2>
            <p className="petit">Touche pour écouter. Tu peux en changer quand tu veux.</p>
            <div className="instrus">
              {BEATS.map((b) => {
                const on = projet.pistes.some((t) => maison(t) && (t.source ?? t.nom) === b.nom);
                return <button key={b.slug} disabled={occupe} aria-pressed={on} onClick={() => (on ? lire() : poserBeat(b))}><svg viewBox="0 0 20 20" aria-hidden>{on && etat === 'joue' ? <path d="M4 4h4v12H4zM12 4h4v12h-4z" /> : <path d="M5 2v16l13-8z" />}</svg><span>{b.nom}<small>{b.style}</small></span></button>;
              })}
              <label data-on={!!instru && !maison(instru)}><svg viewBox="0 0 20 20" aria-hidden className="trait"><path d="M10 13V3M6 7l4-4 4 4M3 13v4h14v-4" /></svg><span>Mon instru<small>{instru && !maison(instru) ? instru.source ?? instru.nom : 'Un fichier de ton appareil'}</small></span><input type="file" accept="audio/*" hidden onChange={(e) => { importer(e.target.files?.[0], 'instru'); e.target.value = ''; }} /></label>
            </div>
          </>
        ) : etape === 'voix' && !prises.length ? (
          <>
            <h2>Enregistre ta voix</h2>
            <p className="petit">Touche le bouton rouge. Après un décompte de quatre temps, c’est à toi.</p>
            <h3 style={{ margin: '16px 0 7px' }}>Tu écoutes avec quoi ?</h3>
            {ecouteAvec}
            {(!instru || metro) && <div style={{ marginTop: 14 }}><Bascule nom="Métronome pendant la prise" on={metro} onChange={basculerMetro} /></div>}
            {paroles}
          </>
        ) : etape === 'voix' && feuille ? (
          <>
            <div className="tete-reglage">
              <button className="retour" onClick={() => setFeuille(null)}><svg viewBox="0 0 20 20" aria-hidden><path d="m12 4-6 6 6 6" /></svg>Pistes</button>
              <h2>{feuille === 'piste' ? piste?.nom : feuille === 'paroles' ? 'Mes paroles' : 'Mon casque'}</h2>
              {feuille === 'piste' && piste && <button className="mini" onClick={() => renommer(piste)}>Renommer</button>}
            </div>
            {feuille === 'paroles' ? champParoles : feuille === 'casque' ? ecouteAvec : piste && (
              <>
                {piste.type === 'voix' && (
                  <>
                    <h3 style={{ marginBottom: 7 }}>Le son de ta voix</h3>
                    <div className="pads">
                      {ouverts.map((p) => <button key={p.slug} className="pad" disabled={occupe} aria-pressed={son.preset === p.slug && !mien} onClick={() => appliquerPreset(p.slug)}>{p.nom}</button>)}
                    </div>
                    <p className="petit" style={{ marginTop: 6 }}>{getPreset(son.preset).description}.</p>
                    {fermes > 0 && <button className="lien" style={{ marginTop: 2 }} onClick={() => aller('forfaits')}>{fermes} autres sons avec le forfait Studio</button>}
                  </>
                )}
                {piste.auteur && <p className="petit">Piste de l’autre artiste : tu règles seulement ce que tu entends (volume, balance, couper, écouter seule).</p>}
                <div className="molettes trois">
                  <Molette nom="Volume" v={piste.volume} min={0} max={1.5} pas={0.01} defaut={piste.type === 'instru' ? 0.8 : 1} affiche={pct(piste.volume)} onChange={(volume) => majPiste(piste.id, { volume })} />
                  {piste.type === 'voix' && <Molette nom="Effets" v={son.effets} min={0} max={1.5} pas={0.05} defaut={1} affiche={pct(son.effets)} onChange={(effets) => regle({ effets })} />}
                </div>
                <div className="pads deux">
                  {piste.type === 'instru' ? <button className="pad" onClick={() => allerA('instru')}>Changer d’instru</button> : <button className="pad" disabled={occupe} onClick={() => { const c = piste.clips.at(-1); setFeuille(null); enregistrer(c ? { de: c.debut, refait: { piste: piste.id, clip: c.id } } : { de: 0 }); }}>Refaire la prise</button>}
                  <button className="pad" onClick={() => { supprimer(piste); setFeuille(null); }}>Supprimer la piste</button>
                </div>
              </>
            )}
          </>
        ) : etape === 'voix' ? (
          <>
            <div className="suites">
              {derniere && <button disabled={occupe} onClick={() => { const c = derniere.clips.at(-1)!; enregistrer({ de: c.debut, refait: { piste: derniere.id, clip: c.id } }); }}>Refaire<small>{prises.length > 1 ? derniere.nom : 'Remplace la prise'}</small></button>}
              <button disabled={occupe} onClick={() => enregistrer({ de: finVoix })}>Continuer<small>Juste après ta voix</small></button>
              <button disabled={occupe} onClick={() => enregistrer({ de: 0 })}>Ajouter<small>Une voix par-dessus</small></button>
            </div>
            <div className="acces">
              {retours}
              {rythme}
              <button onClick={() => setFeuille('paroles')}>Paroles</button>
              <button onClick={() => setFeuille('casque')}>Casque</button>
              {boutonAide}
              <button aria-label="Mode avancé" onClick={() => changerMode(true)}>{grand ? 'Mode avancé' : 'Avancé'}</button>
            </div>
          </>
        ) : (
          <>
            <h2>Ton son est prêt</h2>
            <p className="petit">{auto ? 'Le volume et l’équilibre final se règlent tout seuls.' : 'Donne-lui un titre et partage-le.'}</p>
            <div className="deux-champs" style={{ marginTop: 6 }}>
              <label className="champ">Titre<input value={projet.nom} maxLength={60} onFocus={(e) => e.target.select()} onChange={(e) => modifier((p) => ({ ...p, nom: e.target.value }))} /></label>
              <label className="champ">Artiste<input value={projet.artiste} maxLength={60} placeholder="Ton nom" onChange={(e) => modifier((p) => ({ ...p, artiste: e.target.value }))} /></label>
            </div>
            <button className="bouton plein grand" disabled={occupe || vide} onClick={() => exporter('mp3')}>Enregistrer et partager</button>
            <button className="bouton clair plein grand" disabled={occupe || vide} onClick={() => aller('clip')}>Faire un clip sans visage</button>
            <Pub />
          </>
        )}
        {!rec && !vuePistes && !(feuille && feuille !== 'piste') && <button className="mode" onClick={() => { const ici = feuille === 'piste' && piste; changerMode(true); if (ici) setOnglet('mix'); }}>{feuille === 'piste' ? 'Tous les réglages' : 'Mode avancé'}<small>{feuille === 'piste' ? 'Égaliseur, compresseur, delay, évolution' : 'Pistes, effets, montage, master'}</small></button>}
      </div>

      <p className="etat-simple" role="status">{tache || rec ? info : ''}</p>
      <div className="transport bas">
        <span className="temps" ref={horloge}>0:00.0</span>
        <div className="touches" data-etape={rec ? 'voix' : etape}>{touches}</div>
        {rec ? <span /> : etape === 'instru' ? <button className="sortir" disabled={occupe} onClick={() => allerA('voix')}>{instru ? 'Suivant' : 'Sans instru'}</button>
          : etape === 'voix' ? <button className="sortir" disabled={occupe || !prises.length} onClick={() => allerA('finir')}>Suivant</button> : <span />}
      </div>
    </>
  );

  const dePiste = !!onglet && !!piste && DE_PISTE.includes(onglet);
  const ouverte = !rec && !!onglet && onglet !== 'piste' && (dePiste || !DE_PISTE.includes(onglet));
  return (
    <>
      {/* Sur téléphone, ces blocs n'existent pas pour la mise en page ; sur ordinateur, ce sont deux colonnes. */}
      {panneauAide}
      <div className="atelier">
      <div className="gauche">
      {(!ouverte || grand) && (
        <>
          {timeline}
          {montage}
        </>
      )}
      {ouverte && !grand && bandeau}
      {(!ouverte || grand) && !(onglet === 'piste' && !rec && !grand) && (rec ? (
        <div className="panneau bas"><p className="souffleur">{projet.paroles.trim() || <span className="petit">Écris tes paroles dans « Paroles » : elles s’affichent ici pendant la prise.</span>}</p></div>
      ) : (
        <div className="panneau bas">
          <div className="acces">
            {retours}
            {rythme}
            <button onClick={() => setOnglet('instru')}>Instrus</button>
            <button onClick={() => setOnglet('micro')}>Micro</button>
            <button onClick={() => setOnglet('paroles')}>Paroles</button>
            {boutonAide}
            <button aria-label="Mode simple" onClick={() => changerMode(false)}>{grand ? 'Mode simple' : 'Simple'}</button>
          </div>
        </div>
      ))}
      </div>
      {(ouverte || (onglet === 'piste' && !rec)) && (
      <div className="droite">
      {ouverte && (
        <div className="tete-reglage">
          <button className="retour" onClick={() => setOnglet(null)}><svg viewBox="0 0 20 20" aria-hidden><path d="m12 4-6 6 6 6" /></svg>{grand ? 'Fermer' : 'Pistes'}</button>
          {dePiste ? (
            <select aria-label="Piste réglée" value={piste.id} style={{ color: couleur(piste, projet.pistes.indexOf(piste)) }} onChange={(e) => { const t = projet.pistes.find((x) => x.id === e.target.value)!; setChoisie(t.id); setClipId(null); if (onglet === 'voix' || onglet === 'fx') setOnglet(t.type === 'instru' ? 'fx' : 'voix'); }}>{projet.pistes.map((t) => <option key={t.id} value={t.id}>{t.nom}</option>)}</select>
          ) : <h2>{TITRES[onglet]}</h2>}
          {!grand && retours}
        </div>
      )}
      {ouverte && dePiste && (
        <div className="onglets" role="tablist">
          {([['mix', 'Volume'], [piste.type === 'instru' ? 'fx' : 'voix', 'Effets'], ['evo', 'Évolution']] as const).map(([k, n]) => <button key={k} role="tab" aria-selected={onglet === k} onClick={() => setOnglet(k)}>{n}</button>)}
        </div>
      )}
      {(ouverte || (onglet === 'piste' && !rec)) && (
          <div className={onglet === 'piste' ? 'panneau bas' : 'panneau'} role="tabpanel" key={onglet}>
            {dePiste && piste.auteur && <p className="petit">Piste de l’autre artiste : tu règles seulement ce que tu entends (volume, balance, couper, écouter seule).</p>}
          {onglet === 'piste' && (
              <>
                <div className="rangee entre" style={{ marginBottom: 7 }}><h3>{pisteNue ? `« ${piste.nom} » est prête` : 'Nouvelle piste'}</h3><span className="rangee">{pisteNue && <button className="mini" onClick={() => { supprimer(piste); setOnglet(null); }}>Supprimer</button>}<button className="mini" onClick={() => setOnglet(null)}>Fermer</button></span></div>
                {pisteNue && <label className="champ" style={{ margin: '0 0 10px' }}>Nom de la piste<input key={piste.id} defaultValue={piste.nom} maxLength={40} enterKeyHint="done" onFocus={(e) => e.target.select()} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} onChange={(e) => { const nom = e.target.value.trim(); if (nom) majPiste(piste.id, { nom }); }} /></label>}
                <div className="pads deux">
                  <button className="pad" disabled={occupe || etat === 'prepare'} onClick={() => enregistrer()}>Enregistrer dessus</button>
                  <button className="pad" onClick={() => setOnglet('instru')}>Choisir une instru</button>
                  <label className="pad">Importer une voix<input type="file" accept="audio/*" hidden onChange={(e) => { importer(e.target.files?.[0], 'voix'); e.target.value = ''; }} /></label>
                  <label className="pad">Importer un son<input type="file" accept="audio/*" hidden onChange={(e) => { importer(e.target.files?.[0], 'instru'); e.target.value = ''; }} /></label>
                </div>
                <p className="petit" style={{ marginTop: 8 }}>La prise démarre au trait blanc.</p>
              </>
            )}

            {onglet === 'instru' && (
              <>
                <div className="pads deux">
                  {BEATS.map((b) => <button key={b.slug} className="pad" disabled={occupe} aria-pressed={projet.pistes.some((t) => maison(t) && (t.source ?? t.nom) === b.nom)} onClick={() => poserBeat(b)}>{b.nom}<small>{b.style} {b.bpm}</small></button>)}
                </div>
                <label className="bouton clair plein" style={{ marginTop: 8 }}>Importer un son<input type="file" accept="audio/*" hidden onChange={(e) => { importer(e.target.files?.[0], 'instru'); e.target.value = ''; }} /></label>
              </>
            )}

            {onglet === 'micro' && (
              <>
                <section className="groupe">
                  <div className="pads">
                    {CASQUES.map(([k, n]) => <button key={k} className="pad" aria-pressed={casque === k} onClick={() => mettreCasque(k)}>{n}</button>)}
                  </div>
                  <p className="petit" style={{ marginTop: 6 }}>{casque === 'bluetooth' ? 'Chante dans le micro du téléphone, à une main de distance. Le casque sert seulement à écouter : son micro est en qualité appel.' : casque === 'aucun' ? 'L’instru du haut-parleur est retirée du micro. La voix est moins riche qu’avec un casque.' : 'La meilleure qualité, sans retard.'}</p>
                  {casque === 'bluetooth' && (
                    <>
                      <p className="petit" style={{ margin: '8px 0 6px' }}><strong>{retard ? `Retard réglé : ${Math.round(retard * 1000)} ms.` : 'À faire une fois : régler le retard.'}</strong> Monte le volume, colle un écouteur contre le micro en bas du téléphone, puis lance les bips.</p>
                      <button className="bouton clair plein" disabled={occupe} onClick={reglerRetard}>{retard ? 'Refaire le réglage' : 'Régler le retard du casque'}</button>
                    </>
                  )}
                  {bilan && <p className="petit" style={{ marginTop: 8 }}>{bilan}.</p>}
                  {voix && voix.clips.length > 0 && (
                    <>
                      <div className="pads deux" style={{ marginTop: 8 }}>
                        <button className="pad" disabled={occupe} onClick={() => diagnostiquer(voix)}>Diagnostic</button>
                        <button className="pad" disabled={occupe} onClick={() => sortirBrute(voix)}>Sortir la prise brute</button>
                      </div>
                      {diag && (
                        <>
                          <pre className="diag">{diag}</pre>
                          <button className="bouton plein" onClick={() => navigator.clipboard.writeText(diag).then(() => dire('Diagnostic copié. Colle-le où tu veux.'), () => dire('Copie refusée : appuie longuement sur le texte pour le sélectionner.'))}>Copier le diagnostic</button>
                        </>
                      )}
                    </>
                  )}
                </section>
              </>
            )}

            {onglet === 'voix' && (
              <>
                <details className="pli" open>
                  <summary>Preset<span>{mien?.nom ?? getPreset(son.preset).nom}</span></summary>
                  <div className="pli-corps">
                  <div className="pads">
                    {PRESETS.map((p) => {
                      const verrou = verrouille(p.slug);
                      return <button key={p.slug} className="pad" data-verrou={verrou} aria-pressed={son.preset === p.slug && !mien} onClick={() => appliquerPreset(p.slug)}>{p.nom}{verrou && <Cadenas />}</button>;
                    })}
                  </div>
                  {miens.length > 0 && (
                    <>
                      <p className="petit" style={{ margin: '9px 0 5px' }}>Mes presets</p>
                      <div className="pads">
                        {miens.map((m) => <button key={m.id} className="pad" data-verrou={verrouille(m.preset)} aria-pressed={m === mien} onClick={() => (verrouille(m.preset) ? dire(`« ${m.nom} » utilise un preset des forfaits Studio et Pro.`, true) : regle(sonDe(m)))}>{m.nom}</button>)}
                      </div>
                    </>
                  )}
                  <p className="petit" style={{ marginTop: 6 }}>{mien ? `Ton preset, sur la base de ${getPreset(son.preset).nom}` : getPreset(son.preset).description}.</p>
                  {voix && voix.clips.length > 0 && <button className="bouton clair plein" style={{ marginTop: 10 }} disabled={occupe} onClick={() => reglerPiste(voix.id)}>Régler automatiquement</button>}
                  </div>
                </details>
                <details className="pli">
                  <summary>Réglages détaillés<span>{retouche ? 'Modifiés' : 'D’origine'}</span></summary>
                  <div className="pli-corps">
                  <div className="rangee entre">
                    <span className="petit">À partir de {mien?.nom ?? getPreset(son.preset).nom}</span>
                    {retouche && !mien && <button className="mini" onClick={() => regle({ reglages: undefined })}>Réinitialiser</button>}
                    {mien && <button className="mini" onClick={() => { if (confirm(`Supprimer ton preset « ${mien.nom} » ? Tes pistes gardent leur son.`)) garderMiens(miens.filter((m) => m !== mien)); }}>Supprimer</button>}
                  </div>
                  <Rack base={base} evolutions={voix?.evolutions} ouvrir={(k) => voix && ouvrirEvo(voix.id, k)} reglages={son.reglages} rayon={rayon} choisir={setRayon} onChange={(reglages) => regle({ reglages })} />
                  {!mien && <button className="bouton clair plein" style={{ marginTop: 6 }} onClick={enregistrerPreset}>Enregistrer dans mes presets</button>}
                  </div>
                </details>
                <details className="pli">
                  <summary>Nettoyage<span>{propre.actif ? 'Activé' : 'Coupé'}</span></summary>
                  <div className="pli-corps">
                  <Bascule nom="Nettoyage de la voix" on={propre.actif} onChange={(actif) => regle({ propre: { ...propre, actif } })} />
                  {propre.actif && (
                    <>
                      <div className="molettes cinq">
                      <Molette nom="Netteté" v={propre.nettete ?? 0} min={0} max={1} pas={0.05} defaut={PROPRE.nettete ?? 0} affiche={pct(propre.nettete ?? 0)} onChange={(nettete) => regle({ propre: { ...propre, nettete } })} />
                      <Molette nom="Anti-bruit" v={propre.bruit} min={0} max={1} pas={0.05} defaut={PROPRE.bruit ?? 0} affiche={pct(propre.bruit)} onChange={(bruit) => regle({ propre: { ...propre, bruit } })} />
                      <Molette nom="Anti « s »" v={propre.sifflantes} min={0} max={1} pas={0.05} defaut={PROPRE.sifflantes ?? 0} affiche={pct(propre.sifflantes)} onChange={(sifflantes) => regle({ propre: { ...propre, sifflantes } })} />
                      <Molette nom="Anti-écho" v={propre.piece ?? 0} min={0} max={1} pas={0.05} defaut={PROPRE.piece ?? 0} affiche={pct(propre.piece ?? 0)} onChange={(piece) => regle({ propre: { ...propre, piece } })} />
                      <Molette nom="Timbre studio" v={propre.timbre ?? 0} min={0} max={1} pas={0.05} defaut={PROPRE.timbre ?? 0} affiche={pct(propre.timbre ?? 0)} onChange={(timbre) => regle({ propre: { ...propre, timbre } })} />
                      </div>
                      <label className="reglage">Volume<span className="petit">Égalise les phrases faibles et fortes</span><button className="bascule" role="switch" aria-checked={propre.niveau} aria-label="Volume régulier" onClick={() => regle({ propre: { ...propre, niveau: !propre.niveau } })} /></label>
                    </>
                  )}
                  </div>
                </details>
                <details className="pli">
                  <summary>AutoPitch<span>{son.autopitch.actif ? 'Activé' : 'Coupé'}</span></summary>
                  <div className="pli-corps">
                  <Bascule nom="AutoPitch" on={son.autopitch.actif} onChange={(actif) => regle({ autopitch: { ...son.autopitch, actif } })} />
                  {son.autopitch.actif && (
                    <>
                      <div className="molettes">
                      <Molette nom="Force" v={son.autopitch.force} min={0} max={1} pas={0.05} defaut={getPreset(son.preset).pitch.force} affiche={pct(son.autopitch.force)} onChange={(force) => regle({ autopitch: { ...son.autopitch, force } })} />
                      <Molette nom="Souplesse" v={son.autopitch.vitesse} min={0} max={150} pas={5} defaut={getPreset(son.preset).pitch.vitesse} affiche={son.autopitch.vitesse ? `${son.autopitch.vitesse} ms` : 'robot'} onChange={(vitesse) => regle({ autopitch: { ...son.autopitch, vitesse } })} />
                      </div>
                    </>
                  )}
                  </div>
                </details>
              </>
            )}

            {onglet === 'mix' && piste && (() => {
              const t = piste, inst = t.type === 'instru', b = inst ? NEUTRE : getPreset(t.preset), v = valeursDe(b, t.reglages), d = reglagesDe(b);
              return (
                <>
                  <div className="molettes">
                    <Molette nom="Volume" evolue={t.evolutions?.volume?.length ? () => ouvrirEvo(t.id, 'volume') : undefined} v={t.volume} min={0} max={1.5} pas={0.01} defaut={inst ? 0.8 : 1} affiche={pct(t.volume)} onChange={(volume) => majPiste(t.id, { volume })} />
                    <Molette nom="Balance" evolue={t.evolutions?.pan?.length ? () => ouvrirEvo(t.id, 'pan') : undefined} v={t.pan} min={-1} max={1} pas={0.05} defaut={0} affiche={cote(t.pan)} onChange={(pan) => majPiste(t.id, { pan })} />
                    {(inst ? TONS : RAPIDES).map((m) => <MoletteDe key={m.cle} m={m} evolutions={t.evolutions} ouvrir={(k) => ouvrirEvo(t.id, k)} v={v[m.cle]} defaut={d[m.cle]} onChange={(x) => majPiste(t.id, { reglages: retoucher(b, t.reglages, m.cle, x) })} />)}
                  </div>
                  <div className="pads deux" style={{ marginTop: 14 }}>
                    <button className="pad" aria-pressed={t.muet} onClick={() => majPiste(t.id, { muet: !t.muet })}>Couper le son</button>
                    <button className="pad" aria-pressed={t.solo} onClick={() => majPiste(t.id, { solo: !t.solo })}>Écouter seule</button>
                  </div>
                  {t.clips.length > 0 && (
                    <section className="groupe">
                      <h3 style={{ marginBottom: 7 }}>Recaler la piste</h3>
                      <div className="pas" role="group" aria-label={`Caler ${t.nom}`}>
                        {([[-60 / projet.bpm, '− 1 temps'], [-0.01, '− 10 ms'], [0.01, '+ 10 ms'], [60 / projet.bpm, '+ 1 temps']] as const).map(([x, n]) => <button key={n} onClick={() => caler(x)}>{n}</button>)}
                      </div>
                    </section>
                  )}
                  <div className="pads deux groupe">
                    <button className="pad" onClick={() => renommer(t)}>Renommer</button>
                    <button className="pad" onClick={() => { supprimer(t); setOnglet(null); }}>Supprimer la piste</button>
                  </div>
                </>
              );
            })()}

            {onglet === 'clip' && (clip && piste ? (
              <>
                <h3 style={{ marginBottom: 8 }}>Morceau de {piste.nom}</h3>
                <div className="molettes">
                  <Molette nom="Volume" v={clip.gain ?? 1} min={0} max={2} pas={0.02} defaut={1} affiche={pct(clip.gain ?? 1)} onChange={(gain) => majClip({ gain })} />
                  <Molette nom="Fondu entrée" v={clip.fi ?? 0} min={0} max={Math.min(10, clip.duree)} pas={0.05} defaut={0} affiche={sec(clip.fi ?? 0)} onChange={(fi) => majClip({ fi })} />
                  <Molette nom="Fondu sortie" v={clip.fo ?? 0} min={0} max={Math.min(10, clip.duree)} pas={0.05} defaut={0} affiche={sec(clip.fo ?? 0)} onChange={(fo) => majClip({ fo })} />
                </div>
                <p className="petit" style={{ margin: '12px 0 5px' }}>Vitesse : la hauteur change avec, comme une bande</p>
                <div className="pas">
                  {([[0.5, '÷ 2'], [0.95, '− 5 %'], [1.05, '+ 5 %'], [2, '× 2']] as const).map(([v, n]) => <button key={n} disabled={occupe} onClick={() => refaire('Changement de vitesse', { vitesse: v })}>{n}</button>)}
                </div>
                <button className="bouton clair plein" style={{ marginTop: 8 }} disabled={occupe} onClick={() => refaire('Inversion', { envers: true })}>Jouer à l’envers</button>
              </>
            ) : <p className="petit">Touche un morceau dans la timeline pour le régler.</p>)}

            {onglet === 'fx' && piste?.type === 'instru' && (
              <>
                <div className="rangee entre" style={{ marginBottom: 6 }}>
                  <h3>Son de {piste.nom}</h3>
                  {piste.reglages && <button className="mini" onClick={() => majPiste(piste.id, { reglages: undefined })}>Réinitialiser</button>}
                </div>
                <Rack base={NEUTRE} evolutions={piste.evolutions} ouvrir={(k) => ouvrirEvo(piste.id, k)} reglages={piste.reglages} rayon={rayon} choisir={setRayon} onChange={(reglages) => majPiste(piste.id, { reglages })} />
                <section className="groupe">
                  <h3 style={{ marginBottom: 6 }}>Laisser passer la voix</h3>
                  <div className="molettes">
                    <Molette nom="Place voix" v={piste.place ?? 0} min={0} max={6} pas={0.5} defaut={0} affiche={`${String(piste.place ?? 0).replace('.', ',')} dB`} onChange={(place) => majPiste(piste.id, { place })} />
                    <Molette nom="Esquive" v={piste.esquive ?? 0} min={0} max={18} pas={0.5} defaut={0} affiche={`${String(piste.esquive ?? 0).replace('.', ',')} dB`} onChange={(esquive) => majPiste(piste.id, { esquive })} />
                  </div>
                  <p className="petit" style={{ marginTop: 6 }}>Esquive baisse l’instru seulement pendant que tu chantes.</p>
                </section>
              </>
            )}

            {onglet === 'evo' && (projet.pistes.length && duree ? (() => {
              const t = piste ?? voix ?? projet.pistes[0];
              return <Evolution projet={projet} piste={t} cle={evoCle} duree={duree} onCle={setEvoCle}
                onChange={(pts, geste) => { const { [evoCle]: _, ...reste } = t.evolutions ?? {}; const e: Evolutions = pts?.length ? { ...reste, [evoCle]: pts } : reste;
                  editer(projetRef.current.pistes.map((x) => (x.id === t.id ? { ...x, evolutions: Object.keys(e).length ? e : undefined } : x)), `evo${t.id}${evoCle}${geste}`); }} />;
            })() : <p className="petit">Ajoute d’abord une instru ou une prise. Tu pourras ensuite faire changer ses réglages au fil du morceau.</p>)}

            {onglet === 'paroles' && (
              <label className="champ" style={{ marginTop: 0 }}>Une phrase par ligne. Elles s’affichent pendant la prise et dans le clip.
                <textarea rows={9} value={projet.paroles} onChange={(e) => modifier((p) => ({ ...p, paroles: e.target.value }))} />
              </label>
            )}

            {onglet === 'projet' && (
              <>
                <div className="deux-champs">
                  <label className="champ" style={{ marginTop: 0 }}>Titre<input value={projet.nom} maxLength={60} onChange={(e) => modifier((p) => ({ ...p, nom: e.target.value }))} /></label>
                  <label className="champ" style={{ marginTop: 0 }}>Artiste<input value={projet.artiste} maxLength={60} onChange={(e) => modifier((p) => ({ ...p, artiste: e.target.value }))} /></label>
                </div>
                <div className="deux-champs" style={{ gridTemplateColumns: '1fr 1fr 1.6fr' }}>
                  <label className="champ">BPM<input type="number" inputMode="numeric" min={50} max={220} key={projet.bpm} defaultValue={projet.bpm} onBlur={(e) => { const bpm = Math.max(50, Math.min(220, +e.target.value || 140)); e.target.value = String(bpm); modifier((p) => ({ ...p, bpm })); }} /></label>
                  <label className="champ">Tonalité<select value={projet.tonique} onChange={(e) => modifier((p) => ({ ...p, tonique: +e.target.value }))}>{NOTES.map((n, i) => <option key={n} value={i}>{n}</option>)}</select></label>
                  <label className="champ">Gamme<select value={projet.gamme} onChange={(e) => modifier((p) => ({ ...p, gamme: e.target.value as Gamme }))}><option value="mineure">Mineure</option><option value="majeure">Majeure</option><option value="chromatique">Chromatique</option></select></label>
                </div>
                <Molette nom="Latence" v={decalage} min={-50} max={300} pas={5} defaut={0} affiche={`${decalage} ms`} onChange={(v) => { setDecalage(v); localStorage.setItem('cabine.decalage', String(v)); }} />
                <p className="petit">Si tes prises tombent toujours en retard sur l’instru, monte la latence.</p>
                {perdues.length > 0 && (
                  <section className="groupe">
                    <h3>Prises à récupérer</h3>
                    <p className="petit" style={{ margin: '5px 0 8px' }}>{perdues.length > 1 ? `${perdues.length} sons sont encore sur ce téléphone sans être dans un projet.` : 'Un son est encore sur ce téléphone sans être dans un projet.'} Ils sont gardés 30 jours, 3 pour les instrus.</p>
                    <button className="bouton plein" disabled={occupe} onClick={ramener}>Ramener dans ce projet</button>
                  </section>
                )}
                {!vide && <button className="lien" onClick={async () => { if (confirm(`Supprimer le projet « ${projet.nom} » et toutes ses prises ?`)) { engine.arreter(); await supprimerProjet(projet); retirer(projet.id); } }}>Supprimer le projet</button>}
              </>
            )}

            {onglet === 'sortie' && (
              <>
                <h3 style={{ marginBottom: 7 }}>Mastering auto</h3>
                <div className="pads">
                  {Object.entries(FORCES).map(([slug, f]) => {
                    const verrou = !f.gratuit && !plan.tousPresets;
                    return <button key={slug} className="pad" data-verrou={verrou} aria-pressed={projet.mastering === slug} onClick={() => (verrou ? dire(`Le mastering auto « ${f.nom} » est dans les forfaits Studio et Pro.`, true) : modifier((p) => ({ ...p, mastering: slug, finition: p.finition && { ...p.finition, lufs: undefined } })))}>{f.nom}{verrou && <Cadenas />}</button>;
                  })}
                </div>
                <p className="petit" style={{ margin: '6px 0 8px' }}>Analyse ton morceau, rééquilibre les fréquences, resserre le mix et règle le volume final.</p>
                {auto && !aJour && <button className="bouton clair plein" disabled={occupe} onClick={masteriser}>{master ? 'Refaire le mastering' : 'Masteriser'}</button>}
                {aJour && (
                  <>
                    <div className="pads deux">
                      <button className="pad" disabled={occupe} aria-pressed={etat === 'joue' && ecoute === 'avant'} onClick={() => comparer('avant')}>Écouter avant</button>
                      <button className="pad" disabled={occupe} aria-pressed={etat === 'joue' && ecoute === 'apres'} onClick={() => comparer('apres')}>Écouter après</button>
                    </div>
                    <p className="petit" style={{ marginTop: 6 }}>Volume : {lu(master.bilan.avant)} → <strong>{lu(master.bilan.apres)} LUFS</strong>. {master.bilan.eq.length ? `${master.bilan.eq.map((e) => `${e.nom} ${e.db > 0 ? '+' : '−'}${lu(Math.abs(e.db))}`).join(', ')} dB.` : 'Ton équilibre était déjà bon.'}</p>
                  </>
                )}
                <h3 style={{ margin: '14px 0 7px' }}>Mastering simple</h3>
                <div className="pads">
                  {MASTERINGS.map((m) => {
                    const verrou = !m.gratuit && !plan.tousPresets;
                    return <button key={m.slug} className="pad" data-verrou={verrou} aria-pressed={projet.mastering === m.slug} onClick={() => (verrou ? dire(`Le mastering « ${m.nom} » est dans les forfaits Studio et Pro.`, true) : modifier((p) => ({ ...p, mastering: m.slug })))}>{m.nom}{verrou && <Cadenas />}</button>;
                  })}
                </div>
                <div className="rangee entre" style={{ margin: '14px 0 6px' }}>
                  <h3>Régler le master</h3>
                  {projet.finition && <button className="mini" onClick={() => modifier((p) => ({ ...p, finition: undefined }))}>Réinitialiser</button>}
                </div>
                <div className="molettes">
                  {([['grave', 'Graves'], ['medium', 'Médiums'], ['aigu', 'Aigus']] as const).map(([k, n]) => <Molette key={k} nom={n} v={finition[k]} min={-6} max={6} pas={0.5} defaut={0} affiche={`${finition[k] > 0 ? '+' : ''}${String(finition[k]).replace('.', ',').replace('-', '−')} dB`} onChange={(v) => finir({ [k]: v })} />)}
                  <Molette nom="Compression" v={finition.comp} min={0} max={1} pas={0.05} defaut={0.5} affiche={pct(finition.comp)} onChange={(comp) => finir({ comp })} />
                  <Molette nom="Largeur" v={finition.largeur} min={0} max={2} pas={0.05} defaut={1} affiche={finition.largeur ? pct(finition.largeur) : 'mono'} onChange={(largeur) => finir({ largeur })} />
                  {auto && plan.tousPresets && <Molette nom="Volume visé" v={finition.lufs ?? FORCES[projet.mastering].lufs} min={-18} max={-7} pas={0.5} defaut={FORCES[projet.mastering].lufs} affiche={`${lu(finition.lufs ?? FORCES[projet.mastering].lufs)} LUFS`} onChange={(lufs) => finir({ lufs })} />}
                </div>
                <div className="deux-champs" style={{ marginTop: 12 }}>
                  <button className="bouton" disabled={occupe} onClick={() => exporter('mp3')}>Sortir en MP3</button>
                  <button className="bouton clair" disabled={occupe} onClick={() => exporter('wav')}>Sortir en WAV</button>
                </div>
                <button className="bouton clair plein" style={{ marginTop: 8 }} disabled={occupe} onClick={() => exporter('leger')}>MP3 léger, morceau complet ({(duree * 0.016).toFixed(1).replace('.', ',')} Mo)</button>
                <button className="bouton clair plein" style={{ marginTop: 8 }} onClick={() => aller('clip')}>Faire le clip sans visage</button>
                <Pub />
              </>
            )}
          </div>
      )}
      </div>
      )}
      </div>
      <p className="etat-simple" role="status">{tache || rec || (casque === 'bluetooth' && !retard) ? info : ''}</p>
      <div className="transport">
        <div>
          <span className="temps" ref={horloge}>0:00.0</span>
          <button className="tempo" disabled={rec} onClick={() => setOnglet('projet')}>{projet.bpm} BPM, {projet.gamme === 'chromatique' ? 'chromatique' : `${NOTES[projet.tonique]} ${projet.gamme.slice(0, -1)}`}</button>
        </div>
        <div className="touches">{touches}</div>
        <button className="sortir" disabled={vide || rec} onClick={() => setOnglet('sortie')}>Exporter</button>
      </div>
    </>
  );
}
