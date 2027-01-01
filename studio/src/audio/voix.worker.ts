import { nettoyer, type Propre } from './nettoyage.ts';
import { corriger, type PitchOptions } from './pitch.ts';

type Demande = { id: number; audioId: string; x: Float32Array; sr: number; propre: Propre | null; pitch: PitchOptions | null };
// Régler l'AutoPitch ne doit pas relancer tout le nettoyage.
const faits = new Map<string, Float32Array>();

self.onmessage = (e: MessageEvent<Demande>) => {
  const { id, audioId, sr, propre, pitch } = e.data;
  let y = e.data.x;
  if (propre) {
    const cle = audioId + JSON.stringify(propre);
    const deja = faits.get(cle);
    y = deja ?? nettoyer(y, sr, propre);
    if (!deja) {
      faits.set(cle, y);
      if (faits.size > 4) faits.delete(faits.keys().next().value!);
    }
  }
  const r = pitch ? corriger(y, sr, pitch) : y.slice();
  (self as unknown as Worker).postMessage({ id, y: r }, [r.buffer]);
};
