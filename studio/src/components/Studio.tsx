'use client';
import { useEffect, useRef, useState } from 'react';
import { BEATS, rendreBeat, type Beat } from '@/audio/beats';
import { mp3, wav } from '@/audio/encode';
import { engine } from '@/audio/engine';
import { sauverAudio, sauverMedia, supprimerProjet } from '@/audio/store';
import type { Gamme } from '@/audio/pitch';
import { GENRES, MASTERINGS, NOTES, PRESETS, getPreset } from '@/lib/presets';
import { aimanter, couper, decalerPiste, deplacer, dupliquer, effacer, finProjet, remplacer } from '@/lib/edition';
import { uid, type Track } from '@/lib/project';
import { message, temps, useApp } from './ctx';
import Pub from './Pub';
import Timeline from './Timeline';

// Gardé hors du composant : l'historique survit à un passage par un autre onglet.
type Historique = { avant: Track[][]; apres: Track[][]; cle: string; quand: number };
const historiques = new Map<string, Historique>();

function Reglage({ nom, v, min, max, pas, affiche, onChange }: { nom: string; v: number; min: number; max: number; pas: number; affiche: string; onChange: (v: number) => void }) {
  return (
    <label className="reglage">
      {nom}
      <input type="range" min={min} max={max} step={pas} value={v} onChange={(e) => onChange(+e.target.value)} />
      <output>{affiche}</output>
    </label>
  );
}

export default function Studio({ retirer }: { retirer: (id: string) => void }) {
  const { projet, modifier, plan, dire, aller } = useApp();
  const [etat, setEtat] = useState<'arret' | 'prepare' | 'joue' | 'rec'>('arret');
  const [choisie, setChoisie] = useState<string | null>(projet.pistes.find((t) => t.type === 'voix')?.id ?? null);
  const [presetVoix, setPresetVoix] = useState('trap');
  const [clipId, setClipId] = useState<string | null>(null);
  const [aimant, setAimant] = useState(false);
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

  useEffect(() => { setDecalage(Number(localStorage.getItem('cabine.decalage') ?? 0)); return () => { engine.finir(0); engine.arreter(); }; }, []);
  useEffect(() => { engine.reglerNiveaux(projet); }, [projet]);

  // Changer le son pendant la lecture la relance au même endroit.
  const son = JSON.stringify([projet.bpm, projet.tonique, projet.gamme, projet.mastering, projet.pistes.map((t) => [t.id, t.clips, t.preset, t.effets, t.autopitch])]);
  const sonAvant = useRef(son);
  useEffect(() => {
    if (sonAvant.current === son) return;
    sonAvant.current = son;
    if (etatRef.current !== 'joue') return;
    const t = setTimeout(() => {
      if (etatRef.current === 'joue') engine.jouer(projetRef.current, engine.position).catch((e) => dire(message(e)));
    }, 180);
    return () => clearTimeout(t);
  }, [son, dire]);

  useEffect(() => {
    let raf = 0;
    const boucle = () => {
      const pos = engine.position;
      if (horloge.current) horloge.current.textContent = temps(pos);
      if (etatRef.current === 'joue' && duree && pos > duree + 1.5) { engine.arreter(); engine.placer(0); setEtat('arret'); }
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
  const editer = (pistes: Track[], cle = '') => {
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
    modifier((p) => ({ ...p, pistes: cible }));
  };
  const majPiste = (id: string, x: Partial<Track>) => editer(projetRef.current.pistes.map((t) => (t.id === id ? { ...t, ...x } : t)), id + Object.keys(x));
  const place = () => {
    if (projet.pistes.length < plan.pistes) return true;
    dire(`Le forfait ${plan.nom} s’arrête à ${plan.pistes} pistes.`, plan.slug !== 'pro');
    return false;
  };

  const ajouter = async (b: AudioBuffer, t: Partial<Track> & Pick<Track, 'nom' | 'type'>, debut = 0) => {
    const audioId = uid();
    await sauverAudio({ id: audioId, sampleRate: b.sampleRate, canaux: Array.from({ length: Math.min(2, b.numberOfChannels) }, (_, i) => b.getChannelData(i).slice()) });
    const n: Track = { id: uid(), clips: [{ id: uid(), audioId, debut, de: 0, duree: b.duration }], volume: 0.8, pan: 0, muet: false, solo: false, preset: 'trap', effets: 1, autopitch: { actif: false, force: 1, vitesse: 15 }, ...t };
    return n;
  };
  const poserBeat = (beat: Beat) => place() && essayer(`Préparation de « ${beat.nom} »`, async () => {
    const t = await ajouter(await rendreBeat(beat), { nom: beat.nom, type: 'instru' });
    modifier((p) => ({ ...p, bpm: beat.bpm, tonique: beat.tonique, gamme: beat.gamme }));
    editer([t, ...projetRef.current.pistes]);
  });
  const importer = (f?: File) => f && place() && essayer('Import du fichier', async () => {
    const ctx = await engine.contexte();
    const b = await ctx.decodeAudioData(await f.arrayBuffer()).catch(() => { throw new Error('Ce fichier n’est pas lisible. Essaie un MP3, un WAV ou un M4A.'); });
    if (b.duration > 600) throw new Error('Le fichier dépasse 10 minutes.');
    const t = await ajouter(b, { nom: f.name.replace(/\.[^.]+$/, '').slice(0, 40), type: 'instru' });
    editer([t, ...projetRef.current.pistes]);
    dire('Instru ajoutée. Règle son tempo et sa tonalité pour que l’AutoPitch tombe juste.');
  });

  const lire = async () => {
    if (etat === 'joue' || etat === 'prepare') { engine.arreter(); return setEtat('arret'); }
    if (!projet.pistes.length) return dire('Choisis d’abord une instru.');
    setEtat('prepare');
    try { if (await engine.jouer(projet, engine.position >= duree ? 0 : engine.position)) setEtat('joue'); }
    catch (e) { setEtat('arret'); dire(message(e)); }
  };
  const depart = useRef(0);
  const enregistrer = async () => {
    if (rec) return stop();
    if (!place()) return;
    engine.arreter();
    depart.current = engine.position >= duree && duree > 0 ? 0 : engine.position;
    setEtat('prepare');
    try {
      await engine.enregistrer(projet, depart.current);
      setEtat('rec');
    } catch (e) { engine.arreter(); setEtat('arret'); dire(message(e)); }
  };
  const stop = () => essayer('Traitement de la voix', async () => {
    setEtat('arret');
    const prise = await engine.finir(decalage);
    engine.placer(depart.current);
    if (!prise) return dire('Prise trop courte, rien n’a été gardé.');
    const b = new AudioBuffer({ length: prise.canaux[0].length, sampleRate: prise.sampleRate });
    b.copyToChannel(prise.canaux[0] as Float32Array<ArrayBuffer>, 0);
    const pr = getPreset(presetVoix);
    const t = await ajouter(b, { nom: `Voix ${projet.pistes.filter((x) => x.type === 'voix').length + 1}`, type: 'voix', volume: 1, preset: pr.slug, autopitch: { ...pr.pitch } }, depart.current);
    editer([...projetRef.current.pistes, t]);
    setChoisie(t.id);
    setClipId(t.clips[0].id);
    await engine.buffers(t, projet);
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
    if (!r) return dire(piste ? `Place le trait rouge sur la partie de « ${piste.nom} » à couper.` : 'Touche d’abord la piste à couper.');
    editer(r);
    setClipId(id);
  };
  const doubler = () => { if (clip) { const id = uid(); editer(dupliquer(projet.pistes, clip.id, id)); setClipId(id); } };
  const effacerClip = () => { if (clip) { editer(effacer(projet.pistes, clip.id)); setClipId(null); } };
  const caler = (d: number) => {
    if (!piste) return;
    editer(clip ? deplacer(projet.pistes, clip.id, clip.debut + d) : projet.pistes.map((t) => (t.id === piste.id ? decalerPiste(t, d) : t)), `calage${clip?.id ?? piste.id}`);
  };
  const exporter = (format: 'mp3' | 'wav') => {
    if (format === 'wav' && !plan.wav) return dire('L’export WAV est dans les forfaits Studio et Pro.', true);
    engine.arreter(); setEtat('arret');
    return essayer('Mixage et mastering', async () => {
      const mix = await engine.mixer(projet);
      const blob = format === 'wav' ? wav(mix) : await mp3(mix, (x) => setTache(`Encodage MP3, ${Math.round(x * 100)} %`));
      await sauverMedia({ id: uid(), blob, titre: projet.nom, cree: Date.now() });
      aller('partage');
    });
  };
  const appliquerPreset = (slug: string) => {
    const p = getPreset(slug);
    if (!p.gratuit && !plan.tousPresets) return dire(`« ${p.nom} » est dans les forfaits Studio et Pro.`, true);
    setPresetVoix(slug);
    if (piste?.type === 'voix') majPiste(piste.id, { preset: slug, autopitch: { ...p.pitch } });
  };
  const placer = (pos: number) => {
    if (rec || etat === 'prepare') return;
    if (etat === 'joue') engine.jouer(projet, pos).catch((e) => dire(message(e)));
    else engine.placer(pos);
  };

  const presetActif = piste?.type === 'voix' ? piste.preset : presetVoix;
  const occupe = tache !== null;
  const vide = !projet.pistes.length && !rec;

  return (
    <>
      <section className="lcd" aria-label="Pistes">
        <div className="lcd-haut">
          <span className="lcd-temps" ref={horloge}>0:00.0</span>
          <span>{projet.bpm} BPM</span>
          <span>{projet.gamme === 'chromatique' ? 'Chromatique' : `${NOTES[projet.tonique]} ${projet.gamme.slice(0, -1)}`}</span>
        </div>
        <Timeline projet={projet} choisie={choisie} clipId={clipId} rec={rec} aimant={aimant} setAimant={setAimant}
          onChoisir={(t, c) => { setChoisie(t); setClipId(c); }} onPlacer={placer}
          onClip={(c) => editer(remplacer(projetRef.current.pistes, c))} />
      </section>
      {!vide && (
        <div className="outils" role="toolbar" aria-label="Montage">
          <button disabled={rec || !histo().avant.length} onClick={() => voyager('avant')}><svg viewBox="0 0 20 20" aria-hidden><path d="M8 4 3 9l5 5M3 9h9a5 5 0 0 1 0 8H9" /></svg>Annuler</button>
          <button disabled={rec || !histo().apres.length} onClick={() => voyager('apres')}><svg viewBox="0 0 20 20" aria-hidden><path d="m12 4 5 5-5 5M17 9H8a5 5 0 0 0 0 8h3" /></svg>Rétablir</button>
          <button disabled={rec || !piste} onClick={couperIci}><svg viewBox="0 0 20 20" aria-hidden><circle cx="5" cy="5" r="2.5" /><circle cx="5" cy="15" r="2.5" /><path d="m7 6.5 10 8M7 13.5l10-8" /></svg>Couper</button>
          <button disabled={rec || !clip} onClick={doubler}><svg viewBox="0 0 20 20" aria-hidden><path d="M3 3h10v10H3zM7 13v4h10V7h-4" /></svg>Dupliquer</button>
          <button disabled={rec || !clip} onClick={effacerClip}><svg viewBox="0 0 20 20" aria-hidden><path d="M3 5h14M8 5V3h4v2M5 5l1 12h8l1-12" /></svg>Effacer</button>
        </div>
      )}

      <div className="transport">
        <button className="touche" disabled={rec} onClick={() => { engine.arreter(); engine.placer(0); setEtat('arret'); }}>
          <svg viewBox="0 0 20 20" aria-hidden><path d="M3 3h3v14H3zM17 3v14L7 10z" /></svg>Début
        </button>
        <button className="touche" data-on={etat === 'joue'} disabled={rec || occupe} onClick={lire}>
          <svg viewBox="0 0 20 20" aria-hidden>{etat === 'joue' ? <path d="M4 4h12v12H4z" /> : <path d="M4 2v16l14-8z" />}</svg>{etat === 'joue' ? 'Stop' : 'Lire'}
        </button>
        <button className="touche rec" data-on={rec} disabled={occupe || etat === 'prepare'} onClick={enregistrer}>
          <svg viewBox="0 0 20 20" aria-hidden>{rec ? <path d="M4 4h12v12H4z" /> : <circle cx="10" cy="10" r="7" />}</svg>{rec ? 'Terminer' : 'Rec'}
        </button>
      </div>
      <p className="petit" role="status">
        {tache ? `${tache}…` : rec ? 'Quatre temps de décompte, puis c’est à toi.' : 'Mets un casque filaire : sans casque, l’instru repasse dans le micro. En Bluetooth, la voix se décale.'}
      </p>

      {vide && (
        <section className="bloc">
          <div className="tete-bloc"><h2>Choisis ton instru</h2></div>
          <div className="pads deux">
            {BEATS.map((b) => <button key={b.slug} className="pad" disabled={occupe} onClick={() => poserBeat(b)}>{b.nom}<small>{b.style}, {b.bpm} BPM</small></button>)}
          </div>
          <label className="bouton clair plein" style={{ marginTop: 10, cursor: 'pointer' }}>
            Importer la mienne
            <input type="file" accept="audio/*" hidden onChange={(e) => importer(e.target.files?.[0])} />
          </label>
        </section>
      )}

      {!vide && !rec && (piste?.type !== 'instru') && (
        <section className="bloc">
          <div className="tete-bloc"><h2>Presets de voix</h2><span className="petit">{piste ? piste.nom : 'prochaine prise'}</span></div>
          <div className="puces">
            {GENRES.map((g) => <button key={g.slug} className="puce" disabled={!g.disponible} aria-pressed={g.disponible}>{g.nom}{!g.disponible && ', bientôt'}</button>)}
          </div>
          <div className="pads bas">
            {PRESETS.map((p) => {
              const verrou = !p.gratuit && !plan.tousPresets;
              return <button key={p.slug} className="pad" data-verrou={verrou} aria-pressed={presetActif === p.slug} onClick={() => appliquerPreset(p.slug)}>{p.nom}{verrou && <small>Studio</small>}</button>;
            })}
          </div>
          <p className="petit" style={{ marginTop: 8 }}>{getPreset(presetActif).description}.</p>
        </section>
      )}

      {piste && !rec && (
        <section className="bloc">
          <div className="tete-bloc">
            <h2>{piste.nom}</h2>
            <span className="rangee">
              <button className="ms" aria-pressed={piste.muet} onClick={() => majPiste(piste.id, { muet: !piste.muet })}>Muet</button>
              <button className="ms" aria-pressed={piste.solo} onClick={() => majPiste(piste.id, { solo: !piste.solo })}>Solo</button>
            </span>
          </div>
          <Reglage nom="Volume" v={piste.volume} min={0} max={1.5} pas={0.01} affiche={`${Math.round(piste.volume * 100)} %`} onChange={(volume) => majPiste(piste.id, { volume })} />
          <Reglage nom="Balance" v={piste.pan} min={-1} max={1} pas={0.05} affiche={Math.abs(piste.pan) < 0.03 ? 'centre' : `${Math.round(Math.abs(piste.pan) * 100)} ${piste.pan < 0 ? 'G' : 'D'}`} onChange={(pan) => majPiste(piste.id, { pan })} />
          {piste.type === 'voix' && (
            <>
              <Reglage nom="Ambiance" v={piste.effets} min={0} max={1.5} pas={0.05} affiche={`${Math.round(piste.effets * 100)} %`} onChange={(effets) => majPiste(piste.id, { effets })} />
              <div className="rangee entre" style={{ marginTop: 12 }}>
                <h3>AutoPitch</h3>
                <button className="puce" aria-pressed={piste.autopitch.actif} onClick={() => majPiste(piste.id, { autopitch: { ...piste.autopitch, actif: !piste.autopitch.actif } })}>{piste.autopitch.actif ? 'Activé' : 'Désactivé'}</button>
              </div>
              {piste.autopitch.actif && (
                <>
                  <Reglage nom="Force" v={piste.autopitch.force} min={0} max={1} pas={0.05} affiche={`${Math.round(piste.autopitch.force * 100)} %`} onChange={(force) => majPiste(piste.id, { autopitch: { ...piste.autopitch, force } })} />
                  <Reglage nom="Souplesse" v={piste.autopitch.vitesse} min={0} max={150} pas={5} affiche={piste.autopitch.vitesse ? `${piste.autopitch.vitesse} ms` : 'robot'} onChange={(vitesse) => majPiste(piste.id, { autopitch: { ...piste.autopitch, vitesse } })} />
                </>
              )}
            </>
          )}
          <h3 style={{ margin: '14px 0 8px' }}>{clip && piste.clips.length > 1 ? 'Caler ce morceau' : 'Caler la piste'}</h3>
          <div className="pas">
            {([[-60 / projet.bpm, '− 1 temps'], [-0.01, '− 10 ms'], [0.01, '+ 10 ms'], [60 / projet.bpm, '+ 1 temps']] as const).map(([d, n]) => (
              <button key={n} onClick={() => caler(d)}>{n}</button>
            ))}
          </div>
          <div className="rangee" style={{ gap: 20, marginTop: 6 }}>
            <button className="lien" onClick={() => { const n = prompt('Nom de la piste', piste.nom)?.trim(); if (n) majPiste(piste.id, { nom: n.slice(0, 40) }); }}>Renommer</button>
            <button className="lien" onClick={() => supprimer(piste)}>Supprimer</button>
          </div>
        </section>
      )}

      {!vide && !rec && (
        <section className="bloc">
          <div className="tete-bloc"><h2>Mastering</h2></div>
          <div className="pads bas">
            {MASTERINGS.map((m) => {
              const verrou = !m.gratuit && !plan.tousPresets;
              return <button key={m.slug} className="pad" data-verrou={verrou} aria-pressed={projet.mastering === m.slug} onClick={() => (verrou ? dire(`Le mastering « ${m.nom} » est dans les forfaits Studio et Pro.`, true) : modifier((p) => ({ ...p, mastering: m.slug })))}>{m.nom}{verrou && <small>Studio</small>}</button>;
            })}
          </div>
          <div className="deux-champs" style={{ marginTop: 16 }}>
            <button className="bouton" disabled={occupe} onClick={() => exporter('mp3')}>Sortir en MP3</button>
            <button className="bouton clair" disabled={occupe} onClick={() => exporter('wav')}>Sortir en WAV</button>
          </div>
          <button className="bouton clair plein" style={{ marginTop: 8 }} onClick={() => aller('clip')}>Faire le clip sans visage</button>
        </section>
      )}
      {!rec && <Pub />}
      {rec && projet.paroles.trim() && <section className="bloc"><h2 style={{ marginBottom: 10 }}>Paroles</h2><p className="souffleur">{projet.paroles}</p></section>}

      <details hidden={rec}>
        <summary>Paroles</summary>
        <label className="champ">Une phrase par ligne. Elles peuvent s’afficher dans le clip.
          <textarea rows={8} value={projet.paroles} onChange={(e) => modifier((p) => ({ ...p, paroles: e.target.value }))} />
        </label>
      </details>
      <details hidden={rec}>
        <summary>Projet, tempo et tonalité</summary>
        <div className="deux-champs">
          <label className="champ">Titre<input value={projet.nom} maxLength={60} onChange={(e) => modifier((p) => ({ ...p, nom: e.target.value }))} /></label>
          <label className="champ">Artiste<input value={projet.artiste} maxLength={60} onChange={(e) => modifier((p) => ({ ...p, artiste: e.target.value }))} /></label>
          <label className="champ">Tempo (BPM)<input type="number" inputMode="numeric" min={50} max={220} key={projet.bpm} defaultValue={projet.bpm} onBlur={(e) => { const bpm = Math.max(50, Math.min(220, +e.target.value || 140)); e.target.value = String(bpm); modifier((p) => ({ ...p, bpm })); }} /></label>
          <label className="champ">Tonalité
            <select value={projet.tonique} onChange={(e) => modifier((p) => ({ ...p, tonique: +e.target.value }))}>{NOTES.map((n, i) => <option key={n} value={i}>{n}</option>)}</select>
          </label>
        </div>
        <label className="champ">Gamme
          <select value={projet.gamme} onChange={(e) => modifier((p) => ({ ...p, gamme: e.target.value as Gamme }))}>
            <option value="mineure">Mineure (la plus courante en rap)</option><option value="majeure">Majeure</option><option value="chromatique">Chromatique (toutes les notes)</option>
          </select>
        </label>
        <Reglage nom="Latence micro" v={decalage} min={-50} max={300} pas={5} affiche={`${decalage} ms`} onChange={(v) => { setDecalage(v); localStorage.setItem('cabine.decalage', String(v)); }} />
        <p className="petit">Si tes prises tombent toujours en retard sur l’instru, monte ce réglage.</p>
        {!vide && (
          <>
            <label className="lien" style={{ display: 'inline-flex', alignItems: 'center', cursor: 'pointer', marginRight: 20 }}>Importer une autre piste<input type="file" accept="audio/*" hidden onChange={(e) => importer(e.target.files?.[0])} /></label>
            <button className="lien" onClick={async () => { if (confirm(`Supprimer le projet « ${projet.nom} » et toutes ses prises ?`)) { engine.arreter(); await supprimerProjet(projet); retirer(projet.id); } }}>Supprimer le projet</button>
          </>
        )}
      </details>
    </>
  );
}
