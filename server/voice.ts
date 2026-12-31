import { spawn } from 'node:child_process';
import { createWriteStream, existsSync } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';

export type VoiceLang = 'en' | 'fr';
/** Voices from the Piper project. They are downloaded once, on first use, and run on this computer. */
const VOICES: Record<VoiceLang, { id: string; speed: number }> = {
  en: { id: 'en_US-norman-medium', speed: .95 },
  fr: { id: 'fr_FR-tom-medium', speed: .95 },
};
const ROOT = resolve('voices');
const source = (id: string) => `https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-${id}.tar.bz2`;

type Audio = { samples: Float32Array; sampleRate: number };
type Engine = { generateAsync(o: { text: string; sid: number; speed: number; enableExternalBuffer: boolean }): Promise<Audio> };
export type VoiceState = { state: 'loading'; progress: number } | { state: 'ready' } | { state: 'failed' };

const states: Partial<Record<VoiceLang, VoiceState>> = {};
const engines: Partial<Record<VoiceLang, Promise<Engine>>> = {};

async function unpack(file: string, into: string) {
  // Windows ships its own tar, which reads this format. Another tar found first might not.
  const tar = process.platform === 'win32' ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
  await new Promise<void>((done, fail) => {
    const p = spawn(tar, ['-xjf', file], { cwd: into, stdio: 'ignore' });
    p.on('error', fail);
    p.on('exit', (code) => (code === 0 ? done() : fail(new Error(`tar stopped with code ${code}`))));
  });
}

async function fetchVoice(lang: VoiceLang) {
  const { id } = VOICES[lang], folder = `vits-piper-${id}`;
  if (existsSync(join(ROOT, folder))) return;
  const temp = join(ROOT, `download-${lang}`);
  await rm(temp, { recursive: true, force: true });
  await mkdir(temp, { recursive: true });
  const res = await fetch(source(id));
  if (!res.ok || !res.body) throw new Error(`voice download answered ${res.status}`);
  const total = Number(res.headers.get('content-length')) || 67_000_000;
  const out = createWriteStream(join(temp, 'voice.tar.bz2'));
  let got = 0;
  for await (const chunk of res.body) {
    got += chunk.length;
    states[lang] = { state: 'loading', progress: Math.min(99, Math.round((got / total) * 100)) };
    if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
  }
  await new Promise<void>((done, fail) => { out.on('error', fail); out.end(done); });
  await unpack('voice.tar.bz2', temp);
  // Only a complete voice gets its final name.
  await rename(join(temp, folder), join(ROOT, folder));
  await rm(temp, { recursive: true, force: true });
}

function engine(lang: VoiceLang): Promise<Engine> {
  return (engines[lang] ??= (async () => {
    states[lang] = { state: 'loading', progress: 0 };
    try {
      await fetchVoice(lang);
      const { default: sherpa } = await import('sherpa-onnx-node');
      const { id } = VOICES[lang], dir = join(ROOT, `vits-piper-${id}`);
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

export async function speak(text: string, lang: VoiceLang): Promise<Buffer> {
  const audio = await (await engine(lang)).generateAsync({ text, sid: 0, speed: VOICES[lang].speed, enableExternalBuffer: false });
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
