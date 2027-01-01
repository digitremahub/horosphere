import { garderVoix, lireVoix } from './cache.ts';
import { debruiter, dosage, ouvrirProfond } from './profond.ts';
import { nettoyer, presence, type Propre } from './nettoyage.ts';
import { chargerRnnoise } from './rnnoise.ts';
import { corriger, type PitchOptions } from './pitch.ts';

type Demande = { id: number; audioId: string; x: Float32Array; sr: number; propre: Propre | null; pitch: PitchOptions | null };
// Régler l'AutoPitch ne doit pas relancer tout le nettoyage.
const faits = new Map<string, Float32Array>();

let modele: ReturnType<typeof chargerRnnoise> | undefined;
const separateur = () => (modele ??= fetch('/rnnoise.wasm').then(async (r) => {
  if (!r.ok) throw new Error(`rnnoise ${r.status}`);
  return chargerRnnoise(await r.arrayBuffer());
}));

const BUDGET = 90000;
let profond: ReturnType<typeof ouvrirProfond> | undefined;
/** Passage au réseau de neurones. null : indisponible ou trop lent, on garde le filtre simple. */
async function passer(audioId: string, x: Float32Array, porte: Float32Array, bruit: number): Promise<{ y: Float32Array | null; provisoire: boolean }> {
  const petit = (navigator as { deviceMemory?: number }).deviceMemory;
  if (petit && petit < 3) return { y: null, provisoire: false };
  const limite = Math.round(dosage(x, porte, bruit));
  if (limite < 1) return { y: x, provisoire: false };
  // Gardé à part : changer la netteté ou l'AutoPitch ne refait pas ce calcul.
  const la = await lireVoix(audioId + '~', String(limite));
  if (la) return { y: la, provisoire: false };
  try {
    const y = debruiter(await (profond ??= ouvrirProfond()), x, porte, limite, BUDGET);
    if (y) await garderVoix(audioId + '~', String(limite), y);
    return { y, provisoire: false };
  } catch { profond = undefined; return { y: null, provisoire: true }; }
}

async function traiter(e: MessageEvent<Demande>) {
  const { id, audioId, sr, propre, pitch } = e.data;
  let y = e.data.x, provisoire = false;
  if (propre) {
    const cle = audioId + JSON.stringify(propre);
    const deja = faits.get(cle);
    if (deja) y = deja;
    else {
      // Hors ligne au premier usage : nettoyage plus simple, et on réessaiera.
      const sep = propre.bruit > 0 && sr === 48000 ? await separateur().catch(() => { modele = undefined; return null; }) : null;
      const voix = sep?.(y);
      const p = voix ? await passer(audioId, y, presence(voix), propre.bruit) : { y: null, provisoire: propre.bruit > 0 };
      provisoire = p.provisoire;
      y = nettoyer(p.y ?? y, sr, propre, voix, !!p.y);
    }
    if (!deja && !provisoire) {
      faits.set(cle, y);
      if (faits.size > 1) faits.delete(faits.keys().next().value!);
    }
  }
  const r = pitch ? corriger(y, sr, pitch) : y.slice();
  (self as unknown as Worker).postMessage({ id, y: r, provisoire }, [r.buffer]);
}
// Une prise à la fois, et une erreur remonte à l'écran au lieu de bloquer.
let file = Promise.resolve();
self.onmessage = (e: MessageEvent<Demande>) => {
  file = file.then(() => traiter(e)).catch((err) => { (self as unknown as Worker).postMessage({ id: e.data.id, erreur: String(err) }); });
};
