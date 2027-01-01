// Choix du micro et calage du casque. En Bluetooth, le micro du casque fait
// tomber tout le son en qualité appel : on garde le casque pour écouter et on
// enregistre avec le micro du téléphone.

export type Micro = { id: string; nom: string; sansFil: boolean; telephone: boolean };

const SANS_FIL = /bluetooth|airpods?|buds|beats|hands-?free|mains libres|\bbt\b|wireless|sans fil/i;
const TELEPHONE = /iphone|ipad|speakerphone|haut-parleur|built-?in|int[eé]gr[eé]|internal|interne|bottom|earpiece|[ée]couteur interne/i;

export const decrire = (d: { deviceId: string; label: string }): Micro => {
  const sansFil = SANS_FIL.test(d.label);
  return { id: d.deviceId, nom: d.label || 'Micro', sansFil, telephone: !sansFil && TELEPHONE.test(d.label) };
};

/** Micro à prendre à la place de l'actif, ou null si l'actif convient.
 *  iOS nomme le micro d'un casque comme l'appareil (« JBL de Sam ») : tout
 *  nom inconnu est remplacé dès qu'un micro de téléphone existe. Les micros
 *  filaires et interfaces USB, eux, sont gardés. */
export function remplacant(actif: Micro, tous: Micro[]): Micro | null {
  if (actif.telephone || /usb|wired|filaire|jack|lightning|headset microphone|interface/i.test(actif.nom)) return null;
  if (!actif.sansFil && /^(default|d[ée]faut|micro|microphone)?$/i.test(actif.nom.trim()) && !tous.some((m) => m.sansFil)) return null;
  return tous.find((m) => m.telephone && /speakerphone|haut-parleur|iphone|ipad/i.test(m.nom)) ?? tous.find((m) => m.telephone) ?? null;
}

export type Casque = 'filaire' | 'bluetooth' | 'aucun';

/** Bip de calage : balayage court, facile à reconnaître même mal entendu. */
export function bip(sr: number): Float32Array<ArrayBuffer> {
  const n = Math.round(sr * 0.03), x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    x[i] = Math.sin(2 * Math.PI * (1200 * t + (2600 / 0.06) * t * t)) * Math.sin((Math.PI * i) / n) ** 2;
  }
  return x;
}

/** Retard (s) entre les bips joués et leur retour au micro ; null si on ne les
 *  reconnaît pas avec certitude. `instants` : débuts des bips dans la prise. */
export function mesurerRetard(prise: Float32Array, sr: number, instants: number[], max = 0.7): number | null {
  const b = bip(sr), lags: number[] = [];
  let eb = 0;
  for (const v of b) eb += v * v;
  for (const t of instants) {
    const d0 = Math.round(t * sr), n = Math.min(Math.round(max * sr), prise.length - d0 - b.length);
    if (n < sr * 0.1) continue;
    let mieux = 0, ou = 0;
    for (let l = 0; l < n; l += 2) {
      let c = 0, e = 1e-9;
      for (let i = 0; i < b.length; i += 2) { const v = prise[d0 + l + i]; c += b[i] * v; e += v * v; }
      const s = Math.abs(c) / Math.sqrt((e * eb) / 2);
      if (s > mieux) { mieux = s; ou = l; }
    }
    if (mieux > 0.4) lags.push(ou / sr);
  }
  if (lags.length < 3) return null;
  lags.sort((a, c) => a - c);
  const m = lags[lags.length >> 1];
  return lags.filter((l) => Math.abs(l - m) < 0.012).length >= Math.max(3, instants.length * 0.5) ? m : null;
}
