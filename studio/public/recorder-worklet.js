// Capture PCM brute, horodatée à l'échantillon : c'est ce qui permet de caler
// la voix sur l'instru sans dépendre d'un codec.
class Recorder extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = new Float32Array(4096);
    this.n = 0;
    this.start = 0;
    this.on = true;
    this.port.onmessage = () => {
      this.flush();
      this.on = false;
      this.port.postMessage({ fin: true });
    };
  }
  flush() {
    if (!this.n) return;
    const data = this.buf.slice(0, this.n);
    this.port.postMessage({ data, start: this.start }, [data.buffer]);
    this.n = 0;
  }
  process(inputs) {
    if (!this.on) return false;
    const input = inputs[0];
    const len = 128;
    if (!this.n) this.start = currentFrame;
    if (input.length) {
      for (let i = 0; i < len; i++) {
        let s = 0;
        for (const ch of input) s += ch[i];
        this.buf[this.n + i] = s / input.length;
      }
    } else this.buf.fill(0, this.n, this.n + len);
    this.n += len;
    if (this.n >= this.buf.length) this.flush();
    return true;
  }
}
registerProcessor('recorder', Recorder);
