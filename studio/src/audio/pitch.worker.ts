import { corriger, type PitchOptions } from './pitch.ts';

self.onmessage = (e: MessageEvent<{ id: number; x: Float32Array; sr: number; o: PitchOptions }>) => {
  const { id, x, sr, o } = e.data;
  const y = corriger(x, sr, o);
  (self as unknown as Worker).postMessage({ id, y }, [y.buffer]);
};
