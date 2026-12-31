import { spawn } from 'node:child_process';
import { createWriteStream, existsSync } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';

export const MODELS = resolve('voices');
const RELEASES = 'https://github.com/k2-fsa/sherpa-onnx/releases/download';

async function unpack(file: string, into: string) {
  // Windows ships its own tar, which reads this format. Another tar found first might not.
  const tar = process.platform === 'win32' ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
  await new Promise<void>((done, fail) => {
    const p = spawn(tar, ['-xjf', file], { cwd: into, stdio: 'ignore' });
    p.on('error', fail);
    p.on('exit', (code) => (code === 0 ? done() : fail(new Error(`tar stopped with code ${code}`))));
  });
}

/** Downloads a model once and unpacks it. Only a complete one gets its final name. */
export async function fetchModel(path: string, name: string, onProgress: (percent: number) => void) {
  const target = join(MODELS, name);
  if (existsSync(target)) return target;
  const temp = join(MODELS, `download-${name}`), packed = path.endsWith('.tar.bz2');
  await rm(temp, { recursive: true, force: true });
  await mkdir(temp, { recursive: true });
  const res = await fetch(`${RELEASES}/${path}`);
  if (!res.ok || !res.body) throw new Error(`the download of ${name} answered ${res.status}`);
  const total = Number(res.headers.get('content-length')) || 1;
  const out = createWriteStream(join(temp, packed ? 'model.tar.bz2' : name));
  let got = 0;
  for await (const chunk of res.body) {
    got += chunk.length;
    onProgress(Math.min(99, Math.round((got / total) * 100)));
    if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
  }
  await new Promise<void>((done, fail) => { out.on('error', fail); out.end(done); });
  if (packed) await unpack('model.tar.bz2', temp);
  await rename(join(temp, name), target);
  await rm(temp, { recursive: true, force: true });
  return target;
}
