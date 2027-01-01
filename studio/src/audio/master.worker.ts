import { masteriser } from './mastering.ts';

self.onmessage = (e: MessageEvent<{ g: Float32Array; d: Float32Array; sr: number; cible: number }>) => {
  const moi = self as unknown as Worker;
  try {
    const r = masteriser(e.data.g, e.data.d, e.data.sr, e.data.cible);
    moi.postMessage(r, [r.g.buffer, r.d.buffer]);
  } catch (err) { moi.postMessage({ erreur: String(err) }); }
};
