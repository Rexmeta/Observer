class PCM extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Int16Array(3200);
    this.n = 0;
  }
  process(inputs) {
    for (let v of inputs[0]?.[0] || []) {
      this.buffer[this.n++] = Math.min(32767, Math.max(-32768, v * 32768));
      if (this.n === 3200) {
        this.port.postMessage(this.buffer);
        this.n = 0;
      }
    }
    return true;
  }
}
registerProcessor("pcm", PCM);
