'use client';
import { useRef, useState } from 'react';

const COURSE = 170; // pixels de doigt pour aller du minimum au maximum
const ARC = 'M7.98 32.02A17 17 0 1 1 32.02 32.02';

/** Bouton rotatif : glisser vers le haut ou la droite monte la valeur, double
 *  appui remet `defaut`. Un vrai curseur invisible garde clavier et lecteur d'écran. */
export default function Molette({ nom, aria, v, min, max, pas, log, defaut, affiche, onChange, evolue }: {
  nom: string; aria?: string; v: number; min: number; max: number; pas: number; /** Échelle logarithmique : fréquences, temps. */ log?: boolean; defaut: number; affiche: string; onChange: (v: number) => void;
  /** Le réglage change au fil du morceau : la molette ouvre sa courbe. */ evolue?: () => void;
}) {
  const geste = useRef<{ x: number; y: number; v: number; bouge: boolean; dernier: number } | null>(null);
  const tap = useRef(0);
  const [tient, setTient] = useState(false);
  const en01 = (x: number) => Math.max(0, Math.min(1, log ? Math.log(x / min) / Math.log(max / min) : (x - min) / (max - min)));
  const part = (x: number) => en01(x) * 270;
  const a = part(v), zero = min < 0 && min === -max ? 135 : 0;
  /** De la position (0 à 1) à la valeur, arrondie au pas ou à deux chiffres utiles. */
  const poser = (p: number) => {
    const q = Math.max(0, Math.min(1, p));
    if (q === 1) return max;
    const x = log ? min * (max / min) ** q : min + q * (max - min);
    const u = log ? Math.max(pas, 10 ** (Math.floor(Math.log10(x)) - 1)) : pas;
    return +Math.max(min, Math.min(max, log ? Math.round(x / u) * u : min + Math.round((x - min) / u) * u)).toFixed(4);
  };
  const fin = (e: React.PointerEvent) => {
    const g = geste.current;
    geste.current = null;
    setTient(false);
    if (!g || g.bouge || e.type === 'pointercancel') { tap.current = 0; return; }
    if (e.timeStamp - tap.current < 350) { tap.current = 0; if (v !== defaut) onChange(defaut); } else tap.current = e.timeStamp;
  };
  if (evolue) return (
    <button className="molette" aria-label={`${aria ?? nom}, évolue. Ouvrir la courbe`} onClick={evolue}>
      <span className="molette-nom">{nom}</span>
      <span className="cadran"><svg viewBox="0 0 40 40" aria-hidden><circle cx="20" cy="20" r="18.5" /><path d="M8 26c5 0 5-12 11-12s5 9 13 9" className="valeur-arc" /></svg></span>
      <strong>évolue</strong>
    </button>
  );
  return (
    <div className="molette" data-tient={tient}>
      <span className="molette-nom">{nom}</span>
      <div className="cadran"
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          geste.current = { x: e.clientX, y: e.clientY, v, bouge: false, dernier: v };
          setTient(true);
        }}
        onPointerMove={(e) => {
          const g = geste.current;
          if (!g) return;
          let d = e.clientX - g.x - (e.clientY - g.y);
          if (!g.bouge) {
            if (Math.hypot(e.clientX - g.x, e.clientY - g.y) < 5) return;
            g.bouge = true; g.x = e.clientX; g.y = e.clientY; d = 0;
          }
          const n = poser(en01(g.v) + d / COURSE);
          if (n !== g.dernier) { g.dernier = n; onChange(n); }
        }}
        onPointerUp={fin} onPointerCancel={fin}>
        <input type="range" aria-label={aria ?? nom} aria-valuetext={affiche} min={min} max={max} step={pas} value={v} onChange={(e) => onChange(+e.target.value)} />
        <svg viewBox="0 0 40 40" aria-hidden>
          <path d={ARC} pathLength={270} className="piste-arc" />
          {Math.abs(a - zero) > 0.5 && <path d={ARC} pathLength={270} className="valeur-arc" strokeDasharray={`${Math.abs(a - zero)} 400`} strokeDashoffset={-Math.min(a, zero)} />}
          <circle cx="20" cy="20" r="12.5" />
          <path d="M20 9.5v6" className="repere" transform={`rotate(${a - 135} 20 20)`} />
        </svg>
      </div>
      <output>{affiche}</output>
    </div>
  );
}
