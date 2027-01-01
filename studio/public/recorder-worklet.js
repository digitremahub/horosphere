// Capture PCM brute, horodatée à l'échantillon : c'est ce qui permet de caler
// la voix sur l'instru sans dépendre d'un codec.
class Recorder extends AudioWorkletProcessor {
  constructor() {
    super();
    // Deux micros restent séparés : les additionner crée un filtre en peigne
    // qui étouffe la voix. Le choix se fait à la fin de la prise.
    this.buf = [new Float32Array(4096), new Float32Array(4096)];
    this.stereo = false;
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
    const data = this.buf.slice(0, this.stereo ? 2 : 1).map((b) => b.slice(0, this.n));
    this.port.postMessage({ data, start: this.start }, data.map((d) => d.buffer));
    this.stereo = false;
    this.n = 0;
  }
  process(inputs) {
    if (!this.on) return false;
    const input = inputs[0];
    const len = 128;
    if (!this.n) this.start = currentFrame;
    if (input.length > 1) this.stereo = true;
    for (let c = 0; c < 2; c++) {
      if (input[c]) this.buf[c].set(input[c], this.n);
      else this.buf[c].fill(0, this.n, this.n + len);
    }
    this.n += len;
    if (this.n >= this.buf[0].length) this.flush();
    return true;
  }
}
registerProcessor('recorder', Recorder);
