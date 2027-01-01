'use client';
import { useEffect, useState } from 'react';
import { listerMedias, type Media } from '@/audio/store';
import { message, useApp } from './ctx';
import Pub from './Pub';

const RESEAUX: [string, string, 'video' | 'tous'][] = [
  ['TikTok', 'https://www.tiktok.com/upload', 'video'],
  ['Instagram', 'https://www.instagram.com/', 'video'],
  ['YouTube', 'https://www.youtube.com/upload', 'video'],
  ['Facebook', 'https://www.facebook.com/reels/create', 'video'],
  ['X', 'https://x.com/compose/post', 'video'],
  ['SoundCloud', 'https://soundcloud.com/upload', 'tous'],
];
const EXT: Record<string, string> = { 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'video/mp4': 'mp4', 'video/webm': 'webm' };

function Fichier({ m, legende }: { m: Media; legende: string }) {
  const { dire } = useApp();
  const [url, setUrl] = useState('');
  useEffect(() => { const u = URL.createObjectURL(m.blob); setUrl(u); return () => URL.revokeObjectURL(u); }, [m.blob]);
  const ext = EXT[m.blob.type] ?? 'bin';
  const video = m.blob.type.startsWith('video');
  const nom = `${m.titre.replace(/[\\/:*?"<>|]/g, '').trim() || 'morceau'}.${ext}`;
  const telecharger = () => { const a = document.createElement('a'); a.href = url; a.download = nom; a.click(); };
  const partager = async () => {
    const data = { files: [new File([m.blob], nom, { type: m.blob.type })], text: legende };
    if (!navigator.canShare?.(data)) { telecharger(); return dire('Fichier téléchargé. Ce navigateur n’ouvre pas le menu de partage.'); }
    try { await navigator.share(data); } catch (e) { if (!(e instanceof DOMException && e.name === 'AbortError')) dire(message(e)); }
  };
  const vers = (n: string, lien: string) => {
    window.open(lien, '_blank', 'noopener');
    telecharger();
    navigator.clipboard?.writeText(legende).then(
      () => dire(`Fichier téléchargé et légende copiée. Ajoute-les dans ${n}.`),
      () => dire(`Fichier téléchargé. Ajoute-le dans ${n}.`));
  };
  return (
    <article className="fichier">
      <div className="rangee entre"><h3>{m.titre}</h3><span className="petit">{ext.toUpperCase()}, {(m.blob.size / 1e6).toFixed(1).replace('.', ',')} Mo</span></div>
      {url && (video ? <video src={url} controls playsInline /> : <audio src={url} controls />)}
      <div className="deux-champs">
        <button className="bouton" onClick={partager}>Partager</button>
        <button className="bouton clair" onClick={telecharger}>Télécharger</button>
      </div>
      {video && !m.h264 && <p className="petit" style={{ marginTop: 8 }}>Ce navigateur n’encode pas en H.264 : Instagram peut refuser ce fichier. YouTube l’accepte. Pour Instagram, fabrique le clip avec Safari ou Chrome à jour.</p>}
      <div className="reseaux">{RESEAUX.filter((r) => video || r[2] === 'tous').map(([n, l]) => <button key={n} onClick={() => vers(n, l)}>{n}</button>)}</div>
    </article>
  );
}

export default function Partage() {
  const { projet, aller, dire } = useApp();
  const [medias, setMedias] = useState<Media[] | null>(null);
  const [legende, setLegende] = useState(`${projet.nom}${projet.artiste ? `, ${projet.artiste}` : ''}\n#rap #rapfr #freestyle #newmusic`);
  useEffect(() => { listerMedias().then(setMedias, (e) => dire(message(e))); }, [dire]);
  if (medias && !medias.length) {
    return <section className="bloc"><h2>Rien à partager pour l’instant</h2><p style={{ margin: '10px 0 16px' }}>Sors ton morceau en MP3 ou crée un clip : il arrive ici, prêt pour TikTok, Instagram et YouTube.</p><button className="bouton" onClick={() => aller('studio')}>Ouvrir le studio</button></section>;
  }
  return (
    <section className="bloc">
      <h2>Publie ton son</h2>
      <p style={{ marginTop: 6 }}>« Partager » ouvre les applis de ton téléphone, avec le fichier déjà joint.</p>
      <label className="champ">Légende<textarea rows={3} style={{ minHeight: 80 }} value={legende} onChange={(e) => setLegende(e.target.value)} /></label>
      <div style={{ marginTop: 20 }}>{medias?.map((m) => <Fichier key={m.id} m={m} legende={legende} />)}</div>
      <Pub />
    </section>
  );
}
