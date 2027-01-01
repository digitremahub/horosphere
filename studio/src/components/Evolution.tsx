'use client';
import { useEffect, useRef, useState } from 'react';
import { engine } from '@/audio/engine';
import { aimanter } from '@/lib/edition';
import { EVOLUTIFS, ajouterPassage, ajouterPoint, de01, deplacerPoint, en01, evolutif, retirerPoint, valeurA, valeurFixe, type CleEvo, type Point } from '@/lib/evolution';
import { uid, type Project, type Track } from '@/lib/project';
import Molette from './Molette';

const H = 132, BORD = 12, HAUT = 20;

export default function Evolution({ projet, piste, cle, duree, onPiste, onCle, onChange }: {
  projet: Project; piste: Track; cle: CleEvo; duree: number; onPiste: (id: string) => void; onCle: (c: CleEvo) => void; onChange: (pts: Point[] | undefined, geste: string) => void;
}) {
  const m = evolutif(cle), pts = piste.evolutions?.[cle] ?? [], fixe = valeurFixe(piste, cle);
  const [choisi, setChoisi] = useState<number | null>(null);
  const [W, setW] = useState(340);
  const cadre = useRef<HTMLDivElement>(null), trait = useRef<SVGLineElement>(null), geste = useRef<{ i: number; x: number; y: number; bouge: boolean } | null>(null);
  const total = Math.max(duree, 4), noire = 60 / projet.bpm, mesure = noire * 4;
  const x = (t: number) => BORD + (t / total) * (W - 2 * BORD), y = (v: number) => HAUT + (1 - en01(m, v)) * (H - HAUT - BORD);
  const point = choisi !== null ? pts[choisi] : undefined;

  useEffect(() => { setChoisi(null); }, [cle, piste.id]);
  useEffect(() => {
    const o = new ResizeObserver(([e]) => setW(e.contentRect.width));
    o.observe(cadre.current!);
    let raf = 0;
    const suivre = () => { const px = String(x(Math.min(total, engine.position))); trait.current?.setAttribute('x1', px); trait.current?.setAttribute('x2', px); raf = requestAnimationFrame(suivre); };
    raf = requestAnimationFrame(suivre);
    return () => { o.disconnect(); cancelAnimationFrame(raf); };
  });

  const poser = (t: number, v: number) => {
    const n = ajouterPoint(pts, { t, v });
    setChoisi(n.findIndex((p) => p.t === t && !p.g));
    onChange(n, 'point');
  };
  const passage = () => {
    const a = Math.min(Math.round(engine.position / mesure) * mesure, Math.max(0, total - mesure)), b = Math.min(total, a + 8 * mesure);
    const ici = en01(m, pts.length ? valeurA(pts, a, m) : fixe), g = uid();
    const n = ajouterPassage(pts, a, b, de01(m, ici > 0.6 ? ici - 0.4 : ici + 0.4), fixe, g, m);
    setChoisi(n.findIndex((p) => p.g === g) + 1);
    onChange(n, 'passage');
  };
  const lire = (e: React.PointerEvent) => {
    const r = cadre.current!.getBoundingClientRect();
    return { px: e.clientX - r.left, py: e.clientY - r.top };
  };
  const temps = (px: number) => Math.min(total, aimanter(((px - BORD) / (W - 2 * BORD)) * total, projet.bpm));
  const valeur = (py: number) => de01(m, 1 - (py - HAUT) / (H - HAUT - BORD));
  const lieu = (t: number) => { const n = Math.round(t / noire); return `${Math.floor(n / 4) + 1}.${(n % 4) + 1}`; };
  const ligne = pts.length ? `M${x(0)} ${y(pts[0].v)}${pts.map((p) => `L${x(Math.min(total, p.t))} ${y(p.v)}`).join('')}L${x(total)} ${y(pts[pts.length - 1].v)}` : `M${x(0)} ${y(fixe)}L${x(total)} ${y(fixe)}`;
  const pasMesures = [1, 2, 4, 8, 16, 32, 64].find((n) => (n * mesure * (W - 2 * BORD)) / total > 34) ?? 128;

  return (
    <div className="evolution">
      <div className="deux-champs">
        <label className="champ">Piste<select value={piste.id} onChange={(e) => onPiste(e.target.value)}>{projet.pistes.map((t) => <option key={t.id} value={t.id}>{t.nom}</option>)}</select></label>
        <label className="champ">Réglage<select value={cle} onChange={(e) => onCle(e.target.value as CleEvo)}>{EVOLUTIFS.map((k) => <option key={k.cle} value={k.cle}>{k.nom}{piste.evolutions?.[k.cle]?.length ? ' •' : ''}</option>)}</select></label>
      </div>
      <div className="courbe" ref={cadre} role="group" aria-label={`Évolution : ${m.nom}, ${piste.nom}`}
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          const { px, py } = lire(e);
          let i = -1, mieux = 24;
          pts.forEach((p, k) => {
            // Le pied d'un passage est collé à son début : on attrape le plateau.
            const d = Math.hypot(x(p.t) - px, y(p.v) - py);
            if (d < mieux - (p.g ? 0 : 0.01)) { mieux = d; i = k; }
          });
          if (i >= 0) setChoisi(i);
          geste.current = { i, x: px, y: py, bouge: false };
        }}
        onPointerMove={(e) => {
          const g = geste.current;
          if (!g) return;
          const { px, py } = lire(e);
          if (!g.bouge && Math.hypot(px - g.x, py - g.y) < 6) return;
          g.bouge = true;
          if (g.i >= 0 && pts[g.i]) onChange(deplacerPoint(pts, g.i, temps(px), valeur(py)), `glisse${g.i}`);
        }}
        onPointerUp={(e) => {
          const g = geste.current;
          geste.current = null;
          if (g && !g.bouge && g.i < 0) { const { px, py } = lire(e); poser(temps(px), valeur(py)); }
        }}
        onPointerCancel={() => { geste.current = null; }}>
        <svg width={W} height={H} aria-hidden>
          {piste.clips.map((c) => <rect key={c.id} x={x(c.debut)} y={HAUT} width={Math.max(2, x(c.debut + c.duree) - x(c.debut))} height={H - HAUT - BORD} className="zone" />)}
          {Array.from({ length: Math.floor(total / (mesure * pasMesures)) + 1 }, (_, i) => i * pasMesures).map((n) => <g key={n}><line x1={x(n * mesure)} x2={x(n * mesure)} y1={0} y2={H} className="barre" /><text x={x(n * mesure) + 3} y={10}>{n + 1}</text></g>)}
          <path d={ligne} className="ligne" data-vide={!pts.length} />
          <line ref={trait} y1={0} y2={H} className="lecture" />
          {pts.map((p, i) => <circle key={i} cx={x(Math.min(total, p.t))} cy={y(p.v)} r={i === choisi ? 8 : 5.5} data-choisi={i === choisi} />)}
        </svg>
      </div>
      {!pts.length && <p className="petit" style={{ marginTop: 6 }}>{m.nom} ne change pas ({m.affiche(fixe)}). Touche la ligne pour poser un point, ou ajoute un passage.</p>}
      <div className="pads deux" style={{ marginTop: 8 }}>
        <button className="pad" onClick={passage}>Ajouter un passage</button>
        <button className="pad" onClick={() => { const t = Math.min(total, engine.position); poser(t, pts.length ? +valeurA(pts, t, m).toFixed(3) : fixe); }}>Point au trait blanc</button>
      </div>
      {point && choisi !== null && (
        <div className="point">
          <div className="molettes">
            <Molette nom="Valeur" v={point.v} min={m.min} max={m.max} pas={m.pas} log={m.log} defaut={fixe} affiche={m.affiche(+point.v.toFixed(m.pas < 1 ? 2 : 0))} onChange={(v) => onChange(deplacerPoint(pts, choisi, point.t, v), `valeur${choisi}`)} />
            <Molette nom="Mesure" v={point.t / noire} min={0} max={Math.ceil(total / noire)} pas={1} defaut={Math.round(point.t / noire)} affiche={lieu(point.t)} onChange={(n) => onChange(deplacerPoint(pts, choisi, Math.min(total, n * noire), point.v), `temps${choisi}`)} />
          </div>
          <button className="mini" onClick={() => { onChange(retirerPoint(pts, choisi), 'retire'); setChoisi(null); }}>{point.g ? 'Retirer le passage' : 'Retirer le point'}</button>
        </div>
      )}
      {pts.length > 0 && <button className="bouton clair plein" style={{ marginTop: 10 }} onClick={() => { onChange(undefined, 'efface'); setChoisi(null); }}>Ne plus faire évoluer {m.nom.toLowerCase()}</button>}
    </div>
  );
}
