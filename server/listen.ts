import { join } from 'node:path';
import { fetchModel } from './download.ts';

/** His hearing. It runs on this computer: what you say is turned into text here and the sound is thrown away. */
const NAME = 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8';
export type HearingState = { state: 'loading'; progress: number } | { state: 'ready' } | { state: 'failed' };
let state: HearingState = { state: 'loading', progress: 0 };
let engine: Promise<{ recognizer: any; sherpa: any; vad: string }> | null = null;

function load() {
  return (engine ??= (async () => {
    try {
      const vad = await fetchModel('asr-models/silero_vad.onnx', 'silero_vad.onnx', () => {});
      const dir = await fetchModel(`asr-models/${NAME}.tar.bz2`, NAME, (progress) => { state = { state: 'loading', progress }; });
      const { default: sherpa } = await import('sherpa-onnx-node');
      const recognizer = await sherpa.OfflineRecognizer.createAsync({
        featConfig: { sampleRate: 16000, featureDim: 80 },
        modelConfig: {
          transducer: { encoder: join(dir, 'encoder.int8.onnx'), decoder: join(dir, 'decoder.int8.onnx'), joiner: join(dir, 'joiner.int8.onnx') },
          tokens: join(dir, 'tokens.txt'), numThreads: 4, provider: 'cpu', modelType: 'nemo_transducer',
        },
      });
      state = { state: 'ready' };
      return { recognizer, sherpa, vad };
    } catch (e) {
      console.error('His hearing could not load:', e instanceof Error ? e.message : e);
      state = { state: 'failed' };
      throw e;
    }
  })());
}
export function hearingState(): HearingState { load().catch(() => {}); return state; }

/** One microphone: takes sound in, gives sentences back. */
export class Listener {
  private vad: any = null;
  private rest = new Float32Array(0);
  private talking = false;
  private queue: Promise<void> = Promise.resolve();
  private closed = false;
  private tell: (e: { talking: boolean } | { text: string }) => void;
  private engine: { recognizer: any; sherpa: any; vad: string } | null = null;

  constructor(tell: (e: { talking: boolean } | { text: string }) => void) { this.tell = tell; }
  async open() {
    this.engine = await load();
    this.vad = new this.engine.sherpa.Vad({ sileroVad: { model: this.engine.vad, threshold: 0.5, minSpeechDuration: 0.2, minSilenceDuration: 0.65, maxSpeechDuration: 25, windowSize: 512 }, sampleRate: 16000, numThreads: 1, provider: 'cpu' }, 40);
  }
  /** Sound at 16,000 samples per second, from -1 to 1. */
  hear(samples: Float32Array) {
    if (!this.vad || this.closed) return;
    const all = new Float32Array(this.rest.length + samples.length);
    all.set(this.rest);
    all.set(samples, this.rest.length);
    let i = 0;
    for (; i + 512 <= all.length; i += 512) this.vad.acceptWaveform(all.slice(i, i + 512));
    this.rest = all.slice(i);
    const talking = this.vad.isDetected();
    if (talking !== this.talking) this.tell({ talking: (this.talking = talking) });
    while (!this.vad.isEmpty()) {
      const part = this.vad.front(false).samples as Float32Array;
      this.vad.pop();
      this.queue = this.queue.then(() => this.understand(part)).catch((e) => console.error('Hearing:', e));
    }
  }
  private async understand(samples: Float32Array) {
    if (this.closed) return;
    const { recognizer } = this.engine!, stream = recognizer.createStream();
    // A little silence around the words keeps short ones like "oui" from being cut.
    const padded = new Float32Array(samples.length + 9600);
    padded.set(samples, 4800);
    stream.acceptWaveform({ sampleRate: 16000, samples: padded });
    const text = String((await recognizer.decodeAsync(stream)).text ?? '').trim();
    if (text && !this.closed) this.tell({ text });
  }
  /** Forgets what it was hearing, for example when he starts talking himself. */
  reset() { this.vad?.reset(); this.rest = new Float32Array(0); if (this.talking) this.tell({ talking: (this.talking = false) }); }
  close() { this.closed = true; this.vad = null; }
}
