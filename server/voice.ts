import { join } from 'node:path';
import { fetchModel } from './download.ts';

export type VoiceLang = 'en' | 'fr';
/** Voices from the Piper project. They are downloaded once, on first use, and run on this computer. */
const VOICES: Record<VoiceLang, { id: string; speed: number }> = {
  en: { id: 'en_US-norman-medium', speed: .95 },
  fr: { id: 'fr_FR-tom-medium', speed: .95 },
};

type Audio = { samples: Float32Array; sampleRate: number };
type Engine = { generateAsync(o: { text: string; sid: number; speed: number; enableExternalBuffer: boolean }): Promise<Audio> };
export type VoiceState = { state: 'loading'; progress: number } | { state: 'ready' } | { state: 'failed' };

const states: Partial<Record<VoiceLang, VoiceState>> = {};
const engines: Partial<Record<VoiceLang, Promise<Engine>>> = {};

function engine(lang: VoiceLang): Promise<Engine> {
  return (engines[lang] ??= (async () => {
    states[lang] = { state: 'loading', progress: 0 };
    try {
      const { id } = VOICES[lang];
      const dir = await fetchModel(`tts-models/vits-piper-${id}.tar.bz2`, `vits-piper-${id}`, (progress) => { states[lang] = { state: 'loading', progress }; });
      const { default: sherpa } = await import('sherpa-onnx-node');
      const made: Engine = await sherpa.OfflineTts.createAsync({
        model: { vits: { model: join(dir, `${id}.onnx`), tokens: join(dir, 'tokens.txt'), dataDir: join(dir, 'espeak-ng-data') }, numThreads: 4, provider: 'cpu' },
        maxNumSentences: 1,
      });
      states[lang] = { state: 'ready' };
      return made;
    } catch (e) {
      console.error('His voice could not load:', e instanceof Error ? e.message : e);
      states[lang] = { state: 'failed' };
      throw e;
    }
  })());
}

/** Starts loading a voice if needed and says how far it is. */
export function voiceState(lang: VoiceLang): VoiceState {
  engine(lang).catch(() => {});
  return states[lang] ?? { state: 'loading', progress: 0 };
}

export async function speak(text: string, lang: VoiceLang, pace = 1): Promise<Buffer> {
  const audio = await (await engine(lang)).generateAsync({ text, sid: 0, speed: VOICES[lang].speed * pace, enableExternalBuffer: false });
  return wav(audio);
}

export function wav({ samples, sampleRate }: Audio): Buffer {
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples.length * 2, 4); b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sampleRate, 24); b.writeUInt32LE(sampleRate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((s, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, s)) * 32767), 44 + i * 2));
  return b;
}
