'use client';
import { useEffect, useRef, useState } from 'react';
import { engine } from '@/audio/engine';
import { sauverMedia } from '@/audio/store';
import { finProjet } from '@/lib/edition';
import { uid } from '@/lib/project';
import { api, message, remplir, useApp } from './ctx';
import Pub from './Pub';
import { DECORS, H, L, dessiner, type Decor } from './visuels';

const IDEES = [
  ['Parking', 'Silhouette en capuche dans un parking souterrain, néons froids, flaques au sol, travelling lent'],
  ['Toits', 'Silhouette de dos sur un toit d’immeuble au lever du jour, la ville en contrebas, vent dans la veste'],
  ['Berline', 'Intérieur d’une voiture la nuit, lumières de la ville qui défilent sur le tableau de bord, pluie sur la vitre'],
  ['Masque', 'Personnage au masque chromé, fumée, lumière rouge latérale, ralenti'],
  ['Animé', 'Style animation japonaise, silhouette qui marche sous un métro aérien au crépuscule, pluie'],
];
const FORMATS = ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];

export default function Clip() {
  const { projet, plan, moi, recharger, aller, dire } = useApp();
  const [decor, setDecor] = useState<Decor>('ville');
  const [prompt, setPrompt] = useState('');
  const [job, setJob] = useState<string | null>(null);
  const [video, setVideo] = useState<string | null>(null);
  const [debut, setDebut] = useState(0);
  const [duree, setDuree] = useState(30);
  const [avecParoles, setAvecParoles] = useState(true);
  const [progres, setProgres] = useState<number | null>(null);
  const [prepare, setPrepare] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const el = useRef<HTMLVideoElement>(null);
  const lecture = useRef<{ t0: number; ctx: AudioContext; an: AnalyserNode; arret: () => void } | null>(null);
  const vide = !projet.pistes.length;
  const total = finProjet(projet);
  const reste = Math.max(0, plan.clipsIA - moi.clipsUtilises);
  const fin = Math.min(duree, Math.max(1, total - debut));

  useEffect(() => { setJob(localStorage.getItem('cabine.clip')); return () => lecture.current?.arret(); }, []);

  // Suivi du rendu IA, y compris après fermeture de l'app.
  useEffect(() => {
    if (!job || video) return;
    let vivant = true;
    (async () => {
      while (vivant) {
        try {
          const { statut } = await api<{ statut: string }>(`/api/clip/${job}`);
          if (!vivant) return;
          if (statut === 'echec') {
            localStorage.removeItem('cabine.clip'); setJob(null); recharger();
            return dire('La vidéo IA a échoué. Elle n’est pas décomptée, tu peux réessayer.');
          }
          if (statut === 'pret') {
            const r = await fetch(`/api/clip/${job}/video`);
            if (!r.ok) throw new Error('La vidéo n’est plus disponible.');
            const url = URL.createObjectURL(await r.blob());
            if (!vivant) return URL.revokeObjectURL(url);
            setVideo(url); setDecor('ia');
            return;
          }
        } catch (e) {
          if (!vivant) return;
          localStorage.removeItem('cabine.clip'); setJob(null);
          return dire(message(e));
        }
        await new Promise((r) => setTimeout(r, 4000));
      }
    })();
    return () => { vivant = false; };
  }, [job, video, recharger, dire]);

  const etat = useRef({ decor, projet, plan, avecParoles, debut, fin });
  etat.current = { decor, projet, plan, avecParoles, debut, fin };
  useEffect(() => {
    let raf = 0, basse = 0;
    const spectre = new Uint8Array(512);
    const g = canvas.current?.getContext('2d');
    if (!g) return; // projet vide : pas d'aperçu
    const boucle = () => {
      const e = etat.current, l = lecture.current;
      let t = performance.now() / 1000;
      if (l) {
        t = Math.max(0, l.ctx.currentTime - l.t0);
        l.an.getByteFrequencyData(spectre);
        basse += ((spectre[1] + spectre[2] + spectre[3]) / 765 - basse) * 0.35;
      } else { spectre.forEach((_, i) => { spectre[i] = 90 + 70 * Math.sin(i * 0.4 + t * 2); }); basse = 0.35 + 0.2 * Math.sin(t * 4); }
      const lignes = e.avecParoles ? e.projet.paroles.split('\n').map((x) => x.trim()).filter(Boolean) : [];
      const ligne = lignes.length ? lignes[Math.min(lignes.length - 1, Math.floor(((l ? t : t % e.fin) / e.fin) * lignes.length))] : '';
      dessiner(g, { decor: e.decor, t, basse, spectre, video: el.current, titre: e.projet.nom, artiste: e.projet.artiste, ligne, filigrane: e.plan.filigrane });
      raf = requestAnimationFrame(boucle);
    };
    raf = requestAnimationFrame(boucle);
    return () => cancelAnimationFrame(raf);
  }, [vide]);

  const generer = async () => {
    if (!plan.clipsIA) return dire('La vidéo IA est dans les forfaits Studio et Pro.', true);
    try {
      const { id } = await api<{ id: string }>('/api/clip', { prompt });
      localStorage.setItem('cabine.clip', id);
      if (video) URL.revokeObjectURL(video);
      setVideo(null); setJob(id); recharger();
    } catch (e) { dire(message(e), reste === 0); }
  };

  const jouer = async (enregistre: boolean) => {
    if (lecture.current) return lecture.current.arret();
    if (enregistre && (typeof MediaRecorder === 'undefined' || !canvas.current!.captureStream)) return dire('Ce navigateur ne sait pas fabriquer de vidéo. Essaie Chrome ou Safari à jour.');
    setPrepare(true);
    let veille: WakeLockSentinel | undefined;
    try {
      const ctx = await engine.contexte();
      const mix = await engine.mixer(projet);
      await document.fonts.load("800 50px 'Archivo Variable'");
      const src = ctx.createBufferSource(), an = ctx.createAnalyser(), vol = ctx.createGain();
      src.buffer = mix; an.fftSize = 1024;
      src.connect(vol).connect(an).connect(ctx.destination);
      const t0 = ctx.currentTime + 0.1;
      vol.gain.setValueAtTime(1, t0 + Math.max(0, fin - 0.6));
      vol.gain.linearRampToValueAtTime(0, t0 + fin);
      const arret = () => { try { src.stop(); } catch { /* déjà finie */ } };
      let mr: MediaRecorder | undefined, annule = false;
      const morceaux: Blob[] = [];
      if (enregistre) {
        veille = await navigator.wakeLock?.request('screen').catch(() => undefined);
        const dest = ctx.createMediaStreamDestination();
        vol.connect(dest);
        const flux = new MediaStream([...canvas.current!.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()]);
        mr = new MediaRecorder(flux, { mimeType: FORMATS.find((f) => MediaRecorder.isTypeSupported(f)), videoBitsPerSecond: 6_000_000, audioBitsPerSecond: 192_000 });
        mr.ondataavailable = (e) => { if (e.data.size) morceaux.push(e.data); };
      }
      if (el.current) { el.current.currentTime = 0; el.current.play().catch(() => {}); }
      const termine = new Promise<void>((r) => { src.onended = () => r(); });
      lecture.current = { t0, ctx, an, arret: () => { annule = true; arret(); } };
      mr?.start(1000);
      src.start(t0, debut, fin);
      setProgres(0); setPrepare(false);
      const iv = setInterval(() => setProgres(Math.min(1, Math.max(0, ctx.currentTime - t0) / fin)), 200);
      // Une app en arrière-plan ne dessine plus : mieux vaut s'arrêter que livrer une image figée.
      let cache = false;
      const surVeille = () => { if (document.hidden && mr) { cache = annule = true; arret(); } };
      document.addEventListener('visibilitychange', surVeille);
      await termine;
      clearInterval(iv);
      document.removeEventListener('visibilitychange', surVeille);
      lecture.current = null;
      if (mr) {
        const arrete = new Promise((r) => { mr!.onstop = r; });
        mr.stop();
        await arrete;
        if (cache) dire('Clip interrompu : garde l’app à l’écran pendant la fabrication.');
        if (!annule) {
          await sauverMedia({ id: uid(), blob: new Blob(morceaux, { type: mr.mimeType.split(';')[0] }), titre: projet.nom, cree: Date.now(), h264: /avc1/.test(mr.mimeType) || !/vp9|av01|webm/.test(mr.mimeType) });
          aller('partage');
        }
      }
    } catch (e) { lecture.current = null; dire(message(e)); } finally { setProgres(null); setPrepare(false); veille?.release(); }
  };

  if (vide) {
    return <section className="bloc"><h2>Il te faut d’abord un son</h2><p style={{ margin: '10px 0 16px' }}>Pose une instru et une voix dans le studio. Le clip se cale ensuite sur ton mix.</p><button className="bouton" onClick={() => aller('studio')}>Ouvrir le studio</button></section>;
  }
  return (
    <>
      <canvas ref={canvas} width={L} height={H} className="ecran-clip" aria-label="Aperçu du clip" />
      {video && <video ref={el} src={video} muted loop playsInline autoPlay style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }} />}
      {progres !== null && <div className="jauge" style={{ marginTop: 12 }} role="progressbar" aria-valuenow={Math.round(progres * 100)}><i style={{ transform: `scaleX(${progres})` }} /></div>}
      <div className="deux-champs" style={{ marginTop: 14 }}>
        <button className="bouton clair" disabled={prepare} onClick={() => jouer(false)}>{progres !== null ? 'Arrêter' : 'Aperçu avec le son'}</button>
        <button className="bouton" disabled={prepare || progres !== null} onClick={() => jouer(true)}>{prepare ? 'Mixage…' : 'Créer le clip'}</button>
      </div>
      <p className="petit" style={{ marginTop: 8 }}>La fabrication dure le temps de l’extrait. Garde l’app à l’écran.</p>

      <section className="ia">
        <h2>Vidéo générée par IA</h2>
        <p className="petit" style={{ marginTop: 6 }}>
          {job && !video ? 'Ta vidéo se fabrique. Tu peux fermer l’app, elle t’attendra ici.' : !plan.clipsIA ? 'Décris un décor, l’IA le filme à ta place. Inclus dans les forfaits Studio (5 par mois) et Pro (12 par mois).' : `Décris un décor, l’IA le filme à ta place. ${reste > 1 ? `${reste} clips restants` : reste === 1 ? '1 clip restant' : 'Plus de clip disponible'} ce mois-ci.`}
        </p>
        <div className="puces" style={{ marginTop: 14 }}>{IDEES.map(([n, p]) => <button key={n} className="puce" onClick={() => setPrompt(p)}>{n}</button>)}</div>
        <label className="champ">Ta scène<textarea rows={3} maxLength={500} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Une silhouette marche sur les quais, brouillard, lampadaires orange" /></label>
        <button className="bouton plein" disabled={Boolean(job && !video) || prompt.trim().length < 5} onClick={generer}>{job && !video ? 'En fabrication…' : 'Générer la vidéo IA'}</button>
        <p className="petit" style={{ marginTop: 10 }}>TikTok, Instagram et YouTube demandent de signaler les images créées par IA au moment de publier.</p>
      </section>

      <section className="bloc">
        <div className="tete-bloc"><h2>Visuels animés</h2><span className="petit">gratuits, sans limite</span></div>
        <div className="pads deux bas">
          {video && <button className="pad" aria-pressed={decor === 'ia'} onClick={() => setDecor('ia')}>Ma vidéo IA</button>}
          {DECORS.map((d) => <button key={d.slug} className="pad" aria-pressed={decor === d.slug} onClick={() => setDecor(d.slug)}>{d.nom}</button>)}
        </div>
      </section>

      <section className="bloc">
        <div className="tete-bloc"><h2>Extrait</h2></div>
        <div className="puces">
          {[15, 30, 60, 180].map((d) => <button key={d} className="puce" disabled={progres !== null} aria-pressed={duree === d} onClick={() => (d > plan.dureeClipMax ? dire(`Le forfait ${plan.nom} va jusqu’à ${plan.dureeClipMax} s.`, true) : setDuree(d))}>{d === 180 ? '3 min' : `${d} s`}</button>)}
        </div>
        <label className="reglage">Départ<input type="range" disabled={progres !== null} min={0} max={Math.max(0, Math.floor(total - 5))} step={1} value={debut} style={remplir(debut, 0, Math.max(0, Math.floor(total - 5)))} onChange={(e) => setDebut(+e.target.value)} /><output>{Math.floor(debut / 60)}:{String(debut % 60).padStart(2, '0')}</output></label>
        {projet.paroles.trim()
          ? <button className="puce" aria-pressed={avecParoles} onClick={() => setAvecParoles(!avecParoles)}>{avecParoles ? 'Paroles affichées' : 'Paroles masquées'}</button>
          : <p className="petit">Écris tes paroles dans le studio pour les afficher, réparties sur la durée de l’extrait.</p>}
      </section>
      {progres === null && <Pub />}
    </>
  );
}
