import { Mp3Encoder } from '@breezystack/lamejs';

const pcm16 = (f: Float32Array) => {
  const o = new Int16Array(f.length);
  for (let i = 0; i < f.length; i++) o[i] = Math.max(-1, Math.min(1, f[i])) * 32767;
  return o;
};

export function wav(b: AudioBuffer): Blob {
  const g = pcm16(b.getChannelData(0)), d = pcm16(b.getChannelData(1));
  const v = new DataView(new ArrayBuffer(44 + g.length * 4));
  const txt = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  txt(0, 'RIFF'); v.setUint32(4, 36 + g.length * 4, true); txt(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
  v.setUint32(24, b.sampleRate, true); v.setUint32(28, b.sampleRate * 4, true);
  v.setUint16(32, 4, true); v.setUint16(34, 16, true); txt(36, 'data'); v.setUint32(40, g.length * 4, true);
  for (let i = 0; i < g.length; i++) { v.setInt16(44 + i * 4, g[i], true); v.setInt16(46 + i * 4, d[i], true); }
  return new Blob([v.buffer as ArrayBuffer], { type: 'audio/wav' });
}

export async function mp3(b: AudioBuffer, progres?: (p: number) => void, debit = 256): Promise<Blob> {
  const stereo = b.numberOfChannels > 1;
  const g = pcm16(b.getChannelData(0)), d = stereo ? pcm16(b.getChannelData(1)) : undefined;
  const enc = new Mp3Encoder(stereo ? 2 : 1, b.sampleRate, debit);
  const out: BlobPart[] = [];
  const bloc = 1152;
  for (let i = 0, k = 0; i < g.length; i += bloc, k++) {
    const r = enc.encodeBuffer(g.subarray(i, i + bloc), d?.subarray(i, i + bloc));
    if (r.length) out.push(new Uint8Array(r));
    if (k % 150 === 0) { progres?.(i / g.length); await new Promise((r) => setTimeout(r)); }
  }
  const fin = enc.flush();
  if (fin.length) out.push(new Uint8Array(fin));
  return new Blob(out, { type: 'audio/mpeg' });
}
