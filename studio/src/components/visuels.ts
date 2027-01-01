// Décors animés calculés sur le téléphone : une solution sans visage, gratuite
// et illimitée, à côté de la vidéo IA.

export type Decor = 'ville' | 'vinyle' | 'fumee' | 'ondes' | 'ia';
export const DECORS: { slug: Decor; nom: string }[] = [
  { slug: 'ville', nom: 'Ville, 3 h' }, { slug: 'vinyle', nom: 'Vinyle' }, { slug: 'fumee', nom: 'Fumée rouge' }, { slug: 'ondes', nom: 'Ondes' },
];
export const L = 720;
export const H = 1280;

const alea = (n: number) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };

let logo: HTMLImageElement | undefined;

export function dessiner(g: CanvasRenderingContext2D, o: {
  decor: Decor; t: number; basse: number; spectre: Uint8Array; video?: HTMLVideoElement | null;
  titre: string; artiste: string; ligne: string; filigrane: boolean;
}) {
  const { t, basse } = o;
  g.globalAlpha = 1;
  g.fillStyle = '#14181a';
  g.fillRect(0, 0, L, H);

  if (o.decor === 'ia' && o.video && o.video.videoWidth) {
    const v = o.video;
    const e = Math.max(L / v.videoWidth, H / v.videoHeight) * (1 + basse * 0.05);
    g.drawImage(v, (L - v.videoWidth * e) / 2, (H - v.videoHeight * e) / 2, v.videoWidth * e, v.videoHeight * e);
  } else if (o.decor === 'ville') {
    const ciel = g.createLinearGradient(0, 0, 0, H);
    ciel.addColorStop(0, '#10202b'); ciel.addColorStop(0.7, '#7a4a35'); ciel.addColorStop(1, '#2a1714');
    g.fillStyle = ciel; g.fillRect(0, 0, L, H);
    g.fillStyle = '#e9d3a4'; g.beginPath(); g.arc(520, 330, 70 + basse * 10, 0, 7); g.fill();
    for (let c = 0; c < 3; c++) {
      const larg = 90 + c * 50, dec = (t * (6 + c * 14)) % larg;
      for (let i = -1; i < L / larg + 2; i++) {
        const k = i + Math.floor((t * (6 + c * 14)) / larg) + c * 100;
        const h = 300 + alea(k) * 330 - c * 70;
        const x = i * larg - dec, y = H - h;
        g.fillStyle = ['#3a3034', '#241f25', '#131215'][c];
        g.fillRect(x, y, larg + 1, h);
        if (c) for (let w = 0; w < 24; w++) {
          if (alea(k * 31 + w) < 0.62) continue;
          g.fillStyle = `rgba(240,196,110,${0.35 + 0.5 * basse * alea(w + k)})`;
          g.fillRect(x + 14 + (w % 3) * (larg / 3.4), y + 26 + Math.floor(w / 3) * 42, larg / 7, 17);
        }
      }
    }
  } else if (o.decor === 'vinyle') {
    g.fillStyle = '#b8402c'; g.fillRect(0, 0, L, H);
    g.save(); g.translate(L / 2, 560); g.scale(1 + basse * 0.03, 1 + basse * 0.03); g.rotate(t * 3.49);
    g.fillStyle = '#17191a'; g.beginPath(); g.arc(0, 0, 320, 0, 7); g.fill();
    g.lineWidth = 1.5;
    for (let r = 130; r < 312; r += 9) { g.strokeStyle = r % 27 ? '#2c3032' : '#43494b'; g.beginPath(); g.arc(0, 0, r, 0, 7); g.stroke(); }
    g.fillStyle = '#ffffff14';
    for (const a of [0.3, 3.44]) { g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 316, a, a + 0.35); g.fill(); }
    g.fillStyle = '#e9ddc3'; g.beginPath(); g.arc(0, 0, 112, 0, 7); g.fill();
    g.fillStyle = '#b8402c'; g.fillRect(-70, -52, 140, 12); g.fillRect(-45, 42, 90, 8);
    g.fillStyle = '#17191a'; g.beginPath(); g.arc(0, 0, 10, 0, 7); g.fill();
    g.restore();
  } else if (o.decor === 'fumee') {
    g.fillStyle = '#1b0b0a'; g.fillRect(0, 0, L, H);
    for (let i = 0; i < 26; i++) {
      const v = (t * (0.03 + alea(i) * 0.05) + alea(i + 9)) % 1;
      const x = L * alea(i + 40) + Math.sin(t * 0.5 + i) * 90, y = H * (1.15 - v * 1.3), r = 130 + v * 260 + basse * 50;
      const d = g.createRadialGradient(x, y, 0, x, y, r);
      d.addColorStop(0, `rgba(${170 + basse * 70},${36 + alea(i) * 30},28,${0.3 * Math.sin(v * Math.PI)})`); d.addColorStop(1, 'rgba(120,20,16,0)');
      g.fillStyle = d; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
  } else {
    g.fillStyle = '#b9c8a0'; g.fillRect(0, 0, L, H);
    g.strokeStyle = '#1f2b17';
    for (let l = 0; l < 34; l++) {
      g.lineWidth = 2 + basse * 3; g.beginPath();
      const y0 = 230 + l * 18;
      for (let x = 60; x <= L - 60; x += 8) {
        const env = Math.exp(-(((x - L / 2) / 150) ** 2));
        const s = o.spectre[(l * 2 + Math.floor(Math.abs(x - L / 2) / 14)) % 120] / 255;
        g.lineTo(x, y0 - env * s * (70 + 60 * Math.abs(Math.sin(x * 0.03 + l * 1.7 + t * 2))));
      }
      g.stroke();
    }
  }

  // Texte
  const sombre = o.decor === 'ondes';
  if (!sombre) {
    const bas = g.createLinearGradient(0, H - 520, 0, H);
    bas.addColorStop(0, 'rgba(15,12,12,0)'); bas.addColorStop(1, 'rgba(15,12,12,.82)');
    g.fillStyle = bas; g.fillRect(0, H - 520, L, 520);
  }
  g.fillStyle = sombre ? '#1f2b17' : '#f5f1e8';
  g.textAlign = 'left';
  const police = (px: number, gras: number) => { g.font = `${gras} ${px}px 'Archivo Variable', sans-serif`; };
  const lignes = (txt: string, max: number) => {
    const out: string[] = []; let l = '';
    for (const m of txt.split(/\s+/)) { if (l && g.measureText(`${l} ${m}`).width > max) { out.push(l); l = m; } else l = l ? `${l} ${m}` : m; }
    return l ? [...out, l].slice(0, 3) : out.slice(0, 3);
  };
  if (o.ligne) {
    police(50, 800);
    const ls = lignes(o.ligne, L - 110);
    ls.forEach((x, i) => g.fillText(x, 48, H - 330 - (ls.length - 1 - i) * 58));
  }
  police(38, 800); g.fillText(lignes(o.titre, L - 110)[0] ?? '', 48, H - 218);
  police(28, 500); g.fillText(o.artiste, 48, H - 176);
  if (o.filigrane) {
    logo ??= Object.assign(new Image(), { src: '/embleme.webp' });
    const pret = logo.complete && logo.naturalWidth > 0;
    if (pret) g.drawImage(logo, 44, 52, 64, 64);
    police(23, 700); g.globalAlpha = 0.85; g.fillText('Fait avec Cabine', pret ? 120 : 48, 92); g.globalAlpha = 1;
  }
}
