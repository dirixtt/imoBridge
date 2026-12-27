// AudioWorklet receives normalized mono samples, Vosk expects signed 16-bit scale.
// We never copy input to output, so this graph cannot monitor the microphone.
class Microphone extends AudioWorkletProcessor {
  constructor() {
    super();
    this.block = new Float32Array(2048);
    this.length = 0;
    this.done = false;
    this.port.onmessage = () => {
      this.done = true;
      this.send();
      this.port.postMessage(null);
    };
  }
  send() {
    if (!this.length) return;
    const chunk = this.block.slice(0, this.length);
    this.port.postMessage(chunk, [chunk.buffer]);
    this.length = 0;
  }
  process(inputs) {
    if (this.done) return false;
    const channel = inputs[0]?.[0];
    if (channel) {
      for (let i = 0; i < channel.length; i++) {
        this.block[this.length++] = channel[i] * 32768;
        if (this.length === this.block.length) this.send();
      }
    }
    return true;
  }
}
registerProcessor("imo-microphone", Microphone);
