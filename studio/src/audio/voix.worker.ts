import { nettoyer, type Propre } from './nettoyage.ts';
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

async function traiter(e: MessageEvent<Demande>) {
  const { id, audioId, sr, propre, pitch } = e.data;
  let y = e.data.x;
  if (propre) {
    const cle = audioId + JSON.stringify(propre);
    const deja = faits.get(cle);
    if (deja) y = deja;
    else {
      // Hors ligne au premier usage : nettoyage plus simple, et on réessaiera.
      const sep = propre.bruit > 0 && sr === 48000 ? await separateur().catch(() => { modele = undefined; return null; }) : null;
      y = nettoyer(y, sr, propre, sep?.(y));
    }
    if (!deja) {
      faits.set(cle, y);
      if (faits.size > 4) faits.delete(faits.keys().next().value!);
    }
  }
  const r = pitch ? corriger(y, sr, pitch) : y.slice();
  (self as unknown as Worker).postMessage({ id, y: r }, [r.buffer]);
}
// Une prise à la fois, et une erreur remonte à l'écran au lieu de bloquer.
let file = Promise.resolve();
self.onmessage = (e: MessageEvent<Demande>) => {
  file = file.then(() => traiter(e)).catch((err) => { (self as unknown as Worker).postMessage({ id: e.data.id, erreur: String(err) }); });
};
