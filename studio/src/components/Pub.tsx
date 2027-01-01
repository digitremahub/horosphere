'use client';
import { useEffect, useRef } from 'react';
import { useApp } from './ctx';

const CLIENT = process.env.NEXT_PUBLIC_ADSENSE_CLIENT;
const SLOT = process.env.NEXT_PUBLIC_ADSENSE_SLOT;

/** Une annonce, uniquement en gratuit. Jamais pendant une prise de voix. */
export default function Pub() {
  const { plan, aller } = useApp();
  const pret = useRef(false);
  useEffect(() => {
    if (!plan.pubs || !CLIENT || !SLOT || pret.current) return;
    pret.current = true;
    if (!document.getElementById('adsense')) {
      const s = document.createElement('script');
      s.id = 'adsense'; s.async = true; s.crossOrigin = 'anonymous';
      s.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${CLIENT}`;
      document.head.append(s);
    }
    const w = window as unknown as { adsbygoogle?: object[] };
    (w.adsbygoogle ??= []).push({});
  }, [plan.pubs]);
  if (!plan.pubs) return null;
  return (
    <aside className="pub" aria-label="Publicité">
      <p className="petit">Publicité</p>
      {CLIENT && SLOT ? (
        <ins className="adsbygoogle" style={{ display: 'block' }} data-ad-client={CLIENT} data-ad-slot={SLOT} data-ad-format="auto" data-full-width-responsive="true" />
      ) : (
        <div className="rangee entre">
          <p><b>Studio, 4,99 € par mois.</b> Sans pub, tous les presets, 5 clips IA.</p>
          <button className="lien" onClick={() => aller('forfaits')}>Voir</button>
        </div>
      )}
    </aside>
  );
}
