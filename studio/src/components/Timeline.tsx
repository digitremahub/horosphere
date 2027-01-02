'use client';
import { useEffect, useRef, useState } from 'react';
import { engine } from '@/audio/engine';
import { aimanter, finProjet, niveauClip, rogner } from '@/lib/edition';
import type { Boucle, Clip, Project, Track } from '@/lib/project';

const REGLE = 22;
const RANG_MIN = 28, RANG_MAX = 54, PIED = 46, BANDEAU = 232;
const COULEURS = ['#f59ab5', '#8fd3b6', '#93b9f0', '#f08a5d', '#c9b6f2', '#e6d36a'];
export const couleur = (t: Track, i: number) => (t.type === 'instru' ? '#e9d5bf' : COULEURS[i % COULEURS.length]);
const APPUI = 320; // ms avant qu'un doigt posé attrape un morceau
const PAR_S = 200; // pics précalculés par seconde
const ZOOM_MAX = 400;

const pics = new Map<string, Float32Array | null>();
const sources = new Map<string, number>();
// Une prise à la fois : tout lire d'un coup faisait déborder la mémoire du téléphone.
let file: Promise<unknown> = Promise.resolve();
function picsDe(id: string, garder: boolean, pret: () => void): Float32Array | null {
  const p = pics.get(id);
  if (p !== undefined) return p;
  pics.set(id, null);
  file = file.then(() => engine.brut(id, garder)).then((b) => {
    const x = b.getChannelData(0), n = Math.ceil(b.duration * PAR_S), out = new Float32Array(n), pas = b.sampleRate / PAR_S;
    for (let i = 0; i < n; i++) {
      let m = 0;
      for (let k = Math.floor(i * pas), f = Math.min(x.length, Math.floor((i + 1) * pas)); k < f; k += 3) m = Math.max(m, Math.abs(x[k]));
      out[i] = m;
    }
    sources.set(id, b.duration);
    pics.set(id, out);
    pret();
  }).catch(() => { pics.delete(id); });
  return null;
}

type Geste =
  | { mode: 'lecture'; pos: number }
  | { mode: 'boucle'; bord: 'de' | 'a'; de: number; a: number }
  | { mode: 'deplace'; origine: Clip; clip: Clip; prise: number }
  | { mode: 'rogne'; origine: Clip; clip: Clip; bord: 'gauche' | 'droite' };

export default function Timeline(props: {
  projet: Project; choisie: string | null; clipId: string | null; rec: boolean; cible: string | null; aimant: boolean;
  zoomRef: React.RefObject<(f: number) => void>; onChoisir: (piste: string | null, clip: string | null) => void;
  onPlacer: (pos: number) => void; onClip: (c: Clip) => void; onCopie: (c: Clip) => void; onBoucle?: (b: Boucle) => void;
  /** Ouvre tous les réglages d'une piste. */ onRegler?: (piste: string) => void;
  /** Sous la dernière piste. */ children?: React.ReactNode;
  /** Toutes les pistes en lignes fines, pour les garder sous la main sur les écrans de réglage. */ bandeau?: boolean;
}) {
  const { projet, choisie, rec, cible, bandeau } = props;
  const cadre = useRef<HTMLDivElement>(null);
  const enPlus = (rec && !cible) || !projet.pistes.length;
  const defile = useRef<HTMLDivElement>(null);
  const toile = useRef<HTMLCanvasElement>(null);
  const etat = useRef(props);
  etat.current = props;
  const [zoom, setZoom] = useState(1);
  const [large, setLarge] = useState(300);
  const total = Math.max(20, finProjet(projet) + 4);
  const pps = Math.min(Math.max(ZOOM_MAX, large / total), (large / total) * zoom);
  const [hauteur, setHauteur] = useState(0);
  const rangs = projet.pistes.length + (enPlus ? 1 : 0);
  // Les rangées rétrécissent pour que toutes les pistes tiennent d'un coup d'œil.
  // En bandeau, les lignes s'affinent pour que tout tienne ; au-delà d'une dizaine, on fait défiler.
  const rangH = bandeau ? Math.round(Math.max(20, Math.min(34, (BANDEAU - REGLE) / rangs)))
    : Math.round(Math.max(RANG_MIN, Math.min(RANG_MAX, (hauteur - REGLE - (props.children ? PIED : 0)) / rangs)));
  const vue = useRef({ pps, total, rang: rangH });
  const ancre = useRef<{ t: number; x: number } | null>(null);
  const haut = REGLE + rangs * rangH;

  // Garde le même instant sous les doigts quand l'échelle change.
  if (vue.current.pps !== pps || vue.current.total !== total || vue.current.rang !== rangH) vue.current = { pps, total, rang: rangH };
  useEffect(() => {
    if (ancre.current && defile.current) defile.current.scrollLeft = ancre.current.t * pps - ancre.current.x;
    ancre.current = null;
  }, [pps]);
  const zoomer = (f: number, x?: number) => {
    const d = defile.current!;
    const tete = engine.position * pps - d.scrollLeft;
    const cx = x ?? (tete >= 0 && tete <= large ? tete : large / 2);
    ancre.current ??= { t: (d.scrollLeft + cx) / pps, x: cx };
    setZoom((z) => Math.max(1, Math.min((ZOOM_MAX * total) / large, z * f)));
  };
  const zoomerRef = useRef(zoomer);
  zoomerRef.current = zoomer;
  props.zoomRef.current = zoomer;

  useEffect(() => {
    const o = new ResizeObserver(([e]) => setLarge(Math.max(50, e.contentRect.width)));
    o.observe(defile.current!);
    const v = new ResizeObserver(([e]) => setHauteur(e.contentRect.height));
    v.observe(cadre.current!);
    return () => { o.disconnect(); v.disconnect(); };
  }, []);

  // Une piste ajoutée, choisie ou en cours de prise doit toujours se voir.
  const rang = rec ? (cible ? projet.pistes.findIndex((t) => t.id === cible) : projet.pistes.length) : projet.pistes.findIndex((t) => t.id === choisie);
  useEffect(() => {
    const b = cadre.current!;
    if (rang < 0) return;
    const y = REGLE + rang * rangH;
    if (y < b.scrollTop) b.scrollTop = rang ? y - 8 : 0;
    else if (y + rangH > b.scrollTop + b.clientHeight) b.scrollTop = y + rangH - b.clientHeight + 8;
  }, [rang, rangs, rangH]);
  useEffect(() => {
    const d = defile.current!, k = projet.pistes.flatMap((t) => t.clips).find((x) => x.id === props.clipId);
    if (!k) return;
    const a = k.debut * vue.current.pps - d.scrollLeft, b = a + k.duree * vue.current.pps;
    if (b < 20 || a > d.clientWidth - 20) d.scrollLeft = Math.max(0, k.debut * vue.current.pps - 30);
  }, [props.clipId]);

  useEffect(() => {
    const d = defile.current!, c = toile.current!, g = c.getContext('2d')!;
    let geste: Geste | null = null, minuteur: ReturnType<typeof setTimeout> | undefined;
    let appui: { x: number; y: number; t: number; id: number; bouge: boolean } | null = null;
    let dernierX = 0, sale = true, signature = '', avaitTete = true, pince = 0, raf = 0;
    const niveaux: [number, number][] = [];
    const micro = new Float32Array(512);

    const instant = (clientX: number) => (clientX - d.getBoundingClientRect().left + d.scrollLeft) / vue.current.pps;
    const viser = (clientX: number, clientY: number) => {
      const r = d.getBoundingClientRect(), t = instant(clientX), i = Math.floor((clientY - r.top - REGLE) / vue.current.rang);
      const piste = clientY - r.top < REGLE ? undefined : etat.current.projet.pistes[i];
      // Le dernier dessiné est au-dessus : on cherche depuis la fin.
      const clip = piste && [...piste.clips].reverse().find((x) => t >= x.debut && t <= x.debut + x.duree);
      return { t, piste, clip, regle: clientY - r.top < REGLE };
    };
    const suivre = (clientX: number) => {
      if (!geste) return;
      const { aimant: a, projet: p } = etat.current;
      const t = instant(clientX);
      const cale = (s: number) => (a ? aimanter(s, p.bpm) : s);
      if (geste.mode === 'lecture') geste.pos = Math.max(0, Math.min(vue.current.total, t));
      else if (geste.mode === 'boucle') {
        const noire = 60 / p.bpm, x = Math.round(t / noire) * noire;
        if (geste.bord === 'de') geste.de = Math.max(0, Math.min(x, geste.a - 2 * noire)); else geste.a = Math.max(x, geste.de + 2 * noire);
      }
      else if (geste.mode === 'deplace') geste.clip = { ...geste.origine, debut: Math.max(0, cale(t - geste.prise)) };
      else geste.clip = rogner(geste.origine, geste.bord, cale(t), sources.get(geste.origine.audioId) ?? geste.origine.de + geste.origine.duree);
      sale = true;
    };
    const attraper = (clip: Clip, t: number) => {
      geste = { mode: 'deplace', origine: clip, clip, prise: t - clip.debut };
      const piste = etat.current.projet.pistes.find((x) => x.clips.includes(clip));
      etat.current.onChoisir(piste?.id ?? null, clip.id);
      navigator.vibrate?.(15);
      sale = true;
    };

    const bas = (e: PointerEvent) => {
      if (!e.isPrimary || e.button || etat.current.rec) return;
      const v = viser(e.clientX, e.clientY);
      appui = { x: e.clientX, y: e.clientY, t: e.timeStamp, id: e.pointerId, bouge: false };
      dernierX = e.clientX;
      if (e.pointerType === 'mouse') d.setPointerCapture(e.pointerId);
      const b = etat.current.projet.boucle;
      if (v.regle && b?.on) {
        const k = vue.current.pps, e1 = Math.abs(v.t - b.de) * k, e2 = Math.abs(v.t - b.a) * k;
        if (Math.min(e1, e2) < 16) { geste = { mode: 'boucle', bord: e1 < e2 ? 'de' : 'a', de: b.de, a: b.a }; sale = true; return; }
      }
      if (v.regle) { geste = { mode: 'lecture', pos: v.t }; sale = true; return; }
      const choisi = v.piste?.clips.find((x) => x.id === etat.current.clipId);
      if (choisi) {
        const { pps: k } = vue.current, dedans = Math.min(14, (choisi.duree * k) / 4);
        const g1 = (v.t - choisi.debut) * k, g2 = (v.t - choisi.debut - choisi.duree) * k;
        const bord = g1 > -18 && g1 < dedans ? 'gauche' : g2 < 18 && g2 > -dedans ? 'droite' : null;
        if (bord) { geste = { mode: 'rogne', origine: choisi, clip: choisi, bord }; sale = true; return; }
      }
      if (v.clip) {
        const cible = v.clip;
        minuteur = setTimeout(() => { if (appui && !appui.bouge) attraper(cible, v.t); }, APPUI);
      }
    };
    const glisse = (e: PointerEvent) => {
      if (!appui || e.pointerId !== appui.id) return;
      dernierX = e.clientX;
      if (!geste && Math.hypot(e.clientX - appui.x, e.clientY - appui.y) > 8) {
        clearTimeout(minuteur);
        // À la souris, pas de défilement au doigt à protéger : on attrape tout de suite.
        if (e.pointerType === 'mouse' && !appui.bouge) { const v = viser(appui.x, appui.y); if (v.clip) attraper(v.clip, v.t); }
        appui.bouge = true;
      }
      suivre(e.clientX);
    };
    const fin = (e: PointerEvent) => {
      if (!appui || e.pointerId !== appui.id) return;
      clearTimeout(minuteur);
      const fini = geste, tape = !geste && !appui.bouge;
      const { x, y } = appui;
      geste = null; appui = null; sale = true;
      if (e.type === 'pointercancel') return;
      if (fini?.mode === 'lecture') etat.current.onPlacer(fini.pos);
      else if (fini?.mode === 'boucle') etat.current.onBoucle?.({ de: fini.de, a: fini.a, on: true });
      else if (fini?.mode === 'deplace' && e.altKey && fini.clip.debut !== fini.origine.debut) etat.current.onCopie(fini.clip);
      else if (fini && (fini.clip.debut !== fini.origine.debut || fini.clip.duree !== fini.origine.duree)) etat.current.onClip(fini.clip);
      else if (tape) {
        const v = viser(x, y);
        etat.current.onChoisir(v.piste?.id ?? null, v.clip?.id ?? null);
        etat.current.onPlacer(Math.max(0, v.t));
      }
    };
    const ecart = (e: TouchEvent) => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    const touche = (e: TouchEvent) => {
      if (e.touches.length === 2) { clearTimeout(minuteur); geste = null; appui = null; pince = ecart(e); sale = true; }
    };
    // Tant qu'on tient un morceau, la page ne doit pas défiler sous le doigt.
    const toucheGlisse = (e: TouchEvent) => {
      if (e.touches.length === 2 && pince) {
        e.preventDefault();
        const n = ecart(e);
        if (Math.abs(n / pince - 1) > 0.02) {
          zoomerRef.current(n / pince, (e.touches[0].clientX + e.touches[1].clientX) / 2 - d.getBoundingClientRect().left);
          pince = n;
        }
      } else if (geste) e.preventDefault();
    };
    const toucheFin = () => { pince = 0; };
    const menu = (e: Event) => e.preventDefault();

    const dessiner = () => {
      const { projet: p, rec: enPrise, clipId } = etat.current, { pps: k, total: tt } = vue.current;
      const W = d.clientWidth, H = c.clientHeight, px = window.devicePixelRatio || 1;
      // Morceau tenu près d'un bord de l'écran : la timeline avance.
      if (geste && geste.mode !== 'lecture') {
        const x = dernierX - d.getBoundingClientRect().left;
        const v = x > W - 28 ? 5 : x < 28 && d.scrollLeft > 0 ? -5 : 0;
        if (v) { d.scrollLeft += v; suivre(dernierX); }
      }
      const pos = geste?.mode === 'lecture' ? geste.pos : engine.position;
      if (enPrise && engine.entree) {
        engine.entree.getFloatTimeDomainData(micro);
        const v = micro.reduce((m, x) => Math.max(m, Math.abs(x)), 0), dernier = niveaux.at(-1);
        if (dernier && pos - dernier[0] < 0.05) dernier[1] = Math.max(dernier[1], v); else niveaux.push([pos, v]);
      } else if (niveaux.length) niveaux.length = 0;
      let xt = pos * k - d.scrollLeft;
      if (engine.joue && avaitTete && xt > W - 2) { d.scrollLeft += W * 0.8; xt = pos * k - d.scrollLeft; }
      avaitTete = xt >= 0 && xt <= W;
      const s = `${pos}|${d.scrollLeft}|${k}|${tt}|${W}|${H}|${clipId}|${enPrise}|${px}`;
      if (!sale && s === signature) return;
      sale = false; signature = s;
      if (c.width !== Math.round(W * px) || c.height !== Math.round(H * px)) { c.width = Math.round(W * px); c.height = Math.round(H * px); }
      g.setTransform(px, 0, 0, px, 0, 0);
      g.clearRect(0, 0, W, H);
      const sl = d.scrollLeft;

      // Règle en mesures et grille en temps
      const noire = 60 / p.bpm;
      let saut = 1;
      while (saut * 4 * noire * k < 38) saut *= 2;
      g.font = "600 11px 'Archivo Variable', sans-serif";
      for (let m = Math.floor(sl / k / (4 * noire) / saut) * saut; m * 4 * noire * k - sl < W; m += saut) {
        const x = m * 4 * noire * k - sl;
        g.fillStyle = '#50232e'; g.fillRect(x, 0, 1, H);
        g.fillStyle = '#d8b3ae'; g.fillText(String(m + 1), x + 4, 14);
      }
      if (noire * k > 16) {
        g.fillStyle = '#50232e66';
        const pas = noire * k > 90 ? noire / 4 : noire;
        for (let i = Math.floor(sl / k / pas); i * pas * k - sl < W; i++) g.fillRect(i * pas * k - sl, REGLE, 1, H);
      }

      const bo = geste?.mode === 'boucle' ? geste : p.boucle?.on ? p.boucle : null;
      if (bo && !enPrise) {
        const x1 = bo.de * k - sl, x2 = bo.a * k - sl;
        g.fillStyle = '#f5b83d40'; g.fillRect(x1, 0, x2 - x1, REGLE);
        g.fillStyle = '#f5b83d'; g.fillRect(x1, REGLE - 2, x2 - x1, 2);
        g.beginPath(); g.roundRect(x1 - 2, 2, 5, REGLE - 4, 2); g.roundRect(x2 - 3, 2, 5, REGLE - 4, 2); g.fill();
      }

      p.pistes.forEach((t, i) => {
        const y = REGLE + i * vue.current.rang;
        g.fillStyle = t.id === etat.current.choisie ? '#3a1720' : i % 2 ? '#2b0f16' : '#22090f00'; g.globalAlpha = 0.7; g.fillRect(0, y, W, vue.current.rang); g.globalAlpha = 1;
        const efface = t.muet || (p.pistes.some((o) => o.solo) && !t.solo);
        for (const brut of t.clips) {
          const tenu = geste && 'origine' in geste && geste.origine.id === brut.id;
          const cl = tenu ? (geste as { clip: Clip }).clip : brut;
          const x0 = cl.debut * k - sl, w = cl.duree * k;
          if (x0 > W || x0 + w < 0) continue;
          const sel = cl.id === clipId, hy = y + 2 - (tenu ? 2 : 0), hh = vue.current.rang - 4;
          g.globalAlpha = efface ? 0.3 : 1;
          g.fillStyle = couleur(t, i);
          g.beginPath(); g.roundRect(x0 + 0.5, hy, Math.max(2, w - 1), hh, 5); g.fill();
          const pk = picsDe(cl.audioId, t.type === 'instru', () => { sale = true; });
          if (pk) {
            g.fillStyle = '#22090fc8';
            const pas = 3;
            for (let x = Math.max(0, Math.ceil(-x0 / pas) * pas); x < w - 2 && x0 + x < W; x += pas) {
              const a = Math.floor((cl.de + x / k) * PAR_S), b = Math.max(a + 1, Math.floor((cl.de + (x + pas) / k) * PAR_S));
              let m = 0;
              for (let n = a; n < b && n < pk.length; n++) m = Math.max(m, pk[n]);
              const h = Math.max(1, Math.min(1, m * 1.3 * niveauClip(cl, x / k)) * (hh - 8));
              g.fillRect(x0 + x + 1, hy + (hh - h) / 2, 2, h);
            }
          }
          if (sel) { g.strokeStyle = '#fbeee2'; g.lineWidth = 2; g.beginPath(); g.roundRect(x0 + 1, hy, Math.max(2, w - 2), hh, 5); g.stroke(); }
          if (sel && w > 44) { // poignées pour rogner
            g.fillStyle = '#fbeee2';
            g.beginPath(); g.roundRect(x0, hy, 8, hh, 5); g.roundRect(x0 + w - 8, hy, 8, hh, 5); g.fill();
            g.fillStyle = '#22090f'; g.fillRect(x0 + 3.5, hy + hh / 2 - 6, 1.5, 12); g.fillRect(x0 + w - 4.5, hy + hh / 2 - 6, 1.5, 12);
          }
          g.globalAlpha = 1;
          if (tenu && geste && 'origine' in geste) {
            const o = geste.origine;
            const e = geste.mode === 'deplace' ? cl.debut - o.debut : cl.duree - o.duree;
            const txt = `${e < 0 ? '−' : '+'} ${Math.abs(e) < 1 ? `${Math.round(Math.abs(e) * 1000)} ms` : `${Math.abs(e).toFixed(2).replace('.', ',')} s`}`;
            const lw = g.measureText(txt).width + 12, lx = Math.max(2, Math.min(W - lw - 2, x0));
            g.fillStyle = '#ff4b33'; g.fillRect(lx, 2, lw, 18);
            g.fillStyle = '#22090f'; g.fillText(txt, lx + 6, 15);
          }
        }
      });
      if (!enPrise) p.pistes.forEach((t, i) => {
        if (t.clips.length) return;
        const sy = REGLE + i * vue.current.rang;
        g.strokeStyle = couleur(t, i); g.globalAlpha = 0.6; g.setLineDash([5, 4]); g.lineWidth = 1;
        g.beginPath(); g.roundRect(3, sy + 3, W - 8, vue.current.rang - 6, 5); g.stroke();
        g.setLineDash([]); g.globalAlpha = 1;
        g.fillStyle = '#d8b3ae'; g.fillText('Vide, prête à enregistrer', 14, sy + vue.current.rang / 2 + 4);
      });
      const ici = p.pistes.findIndex((t) => t.id === etat.current.cible);
      const y = REGLE + (ici < 0 ? p.pistes.length : ici) * vue.current.rang;
      if (enPrise) {
        g.fillStyle = '#ff4b33';
        // Une barre par colonne visible : le dessin ne doit pas coûter plus cher à la
        // fin du morceau qu'au début, sinon le téléphone sature et ferme la page.
        const barre = (x: number, v: number) => { const h = Math.max(1, Math.min(1, v * 1.3) * (vue.current.rang - 12)); g.fillRect(x, y + (vue.current.rang - h) / 2, 2, h); };
        let col = -Infinity, haut = 0;
        for (const [t, v] of niveaux) {
          const x = Math.floor((t * k - sl) / 3) * 3;
          if (x < -3 || x > W) continue;
          if (x !== col) { if (col > -Infinity) barre(col, haut); col = x; haut = v; } else haut = Math.max(haut, v);
        }
        if (col > -Infinity) barre(col, haut);
      } else if (!p.pistes.length) { g.fillStyle = '#d8b3ae'; g.fillText('Ta première piste arrive ici', 12, y + vue.current.rang / 2 + 4); }
      g.fillStyle = '#fbeee2';
      g.fillRect(xt - 1, 0, 2, H);
      g.beginPath(); g.moveTo(xt - 6, 0); g.lineTo(xt + 6, 0); g.lineTo(xt, 9); g.fill();
    };
    const boucle = () => { dessiner(); raf = requestAnimationFrame(boucle); };
    raf = requestAnimationFrame(boucle);
    redessiner.current = () => { sale = true; };

    d.addEventListener('pointerdown', bas);
    d.addEventListener('pointermove', glisse);
    d.addEventListener('pointerup', fin);
    d.addEventListener('pointercancel', fin);
    d.addEventListener('touchstart', touche, { passive: true });
    d.addEventListener('touchmove', toucheGlisse, { passive: false });
    d.addEventListener('touchend', toucheFin);
    d.addEventListener('contextmenu', menu);
    return () => {
      cancelAnimationFrame(raf); clearTimeout(minuteur);
      d.removeEventListener('pointerdown', bas);
      d.removeEventListener('pointermove', glisse);
      d.removeEventListener('pointerup', fin);
      d.removeEventListener('pointercancel', fin);
      d.removeEventListener('touchstart', touche);
      d.removeEventListener('touchmove', toucheGlisse);
      d.removeEventListener('touchend', toucheFin);
      d.removeEventListener('contextmenu', menu);
    };
  }, []);
  const redessiner = useRef(() => {});
  useEffect(() => { redessiner.current(); }, [projet, choisie, large, haut]);

  return (
    <div className={bandeau ? 'tl mini' : 'tl'} ref={cadre} style={bandeau ? { height: REGLE + rangs * rangH } : undefined}>
      <div className="tl-noms" data-serre={rangH < 36} style={{ '--rang': `${rangH}px` } as React.CSSProperties}>
        {projet.pistes.map((t, i) => (
          <div key={t.id} className="piste-ligne" data-choisie={t.id === choisie} style={{ '--c': couleur(t, i) } as React.CSSProperties}>
          <button className="piste-nom" data-muette={t.muet} aria-pressed={t.id === choisie} onClick={() => props.onChoisir(t.id === choisie ? null : t.id, null)}>
            <i /><span><span>{t.nom}</span><small>{t.auteur ? (t.type === 'instru' ? 'Instru partagée' : 'Autre artiste') : t.type === 'instru' ? t.source ?? 'Instru' : 'Voix'}</small></span>
          </button>
          {props.onRegler && !rec && <button className="piste-regler" aria-label={`Réglages, ${t.nom}`} onClick={() => props.onRegler!(t.id)}><svg viewBox="0 0 20 20" aria-hidden><path d="M3 6h7M14 6h3M3 14h3M10 14h7" /><circle cx="12" cy="6" r="2" /><circle cx="8" cy="14" r="2" /></svg></button>}
          </div>
        ))}
        {enPlus && <div className="piste-nom" style={{ '--c': rec ? '#ff4b33' : '#50232e' } as React.CSSProperties}><i /><span>{rec ? 'Prise' : 'Piste 1'}</span></div>}
      </div>
      <div className="tl-defile" ref={defile}>
        <canvas ref={toile} style={{ width: large, height: haut }} role="img" aria-label="Morceaux sur la timeline. Appui long pour déplacer." />
        <div style={{ width: total * pps, height: 0 }} />
      </div>
      {props.children && <div className="tl-pied">{props.children}</div>}
    </div>
  );
}
