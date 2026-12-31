// Collects the microphone in small blocks and hands them to the page.
class Microphone extends AudioWorkletProcessor {
  constructor() { super(); this.block = new Float32Array(1024); this.at = 0; }
  process(inputs) {
    const input = inputs[0][0];
    if (input) for (const v of input) {
      this.block[this.at++] = v;
      if (this.at === 1024) { this.port.postMessage(this.block.slice()); this.at = 0; }
    }
    return true;
  }
}
registerProcessor('microphone', Microphone);
