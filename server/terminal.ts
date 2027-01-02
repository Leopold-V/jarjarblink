import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { networkInterfaces, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { plainText, Problem, reason, run, type How, type Ran } from './workshop.ts';

/**
 * His terminal: he uses it without asking, so nothing in it may be worth asking about. It is a container of its own with the internet,
 * but without his browser, his screen, his sign-ins, your PC and your network (`terminal/fence.sh`).
 * Files go between it and his Shared folder here, one by one, as plain content: a link or a right never comes along.
 */
const FOLDER = resolve('terminal'), NAME = 'jarjarblink-terminal', FILES = ['Dockerfile', 'fence.sh', 'run.py'];
const MB = 1_000_000;
export const MOST = { file: 50 * MB, files: 20, all: 100 * MB, seconds: 600, command: 20_000, build: 20 * 60_000 };
const words = (f: string) => readFileSync(join(FOLDER, f), 'utf8').replaceAll('\r\n', '\n');

/** Shared, as his desktop has it */
export type Desk = {
  files(): Promise<{ name: string; size: number }[]>;
  take(name: string): Promise<Buffer | null>;
  put(name: string, data: Buffer): Promise<boolean>;
  /** So that you see on his screen what he does */
  show(text: string): Promise<unknown>;
};
export type Told = { problem: string | null; text: string | null };

/** A name that can only be a plain file in a folder, on Linux and on Windows. A .desktop file would be a program for his desktop. */
export const fair = (name: unknown): name is string => typeof name === 'string' && name.length <= 180 && /^[^.\s\/\\:*?"<>|\p{C}][^\/\\:*?"<>|\p{C}]*$/u.test(name) && !/[. ]$|\.desktop$/i.test(name);
/** What his browser keeps, such as sign-ins. He could have copied it to Shared, and from here it could leave. */
export function fromBrowser(data: Buffer) {
  const has = (...w: string[]) => w.some((x) => data.includes(x));
  return data.subarray(0, 7).toString('latin1') === 'mozLz40' || (data.subarray(0, 15).toString('latin1') === 'SQLite format 3' && has('moz_', 'nssPrivate', 'nssPublic', 'metaData')) || has('"encryptedPassword"');
}
/** His answer, from a place where anything may have been changed: only what has exactly the right form counts. */
export function readAnswer(out: Buffer): { code: number; ended: string | null; text: string; files: { name: string; data: Buffer }[]; left: string[] } | null {
  const end = out.indexOf(10);
  try {
    const a = JSON.parse(out.subarray(0, end).toString()) as Record<string, unknown>;
    if (end < 0 || !Number.isInteger(a.code) || typeof a.text !== 'string' || !Array.isArray(a.files) || a.files.length > MOST.files || !Array.isArray(a.left)) return null;
    let at = end + 1;
    const files: { name: string; data: Buffer }[] = [], left = a.left.filter(fair).slice(0, 50);
    for (const f of a.files as { name?: unknown; size?: unknown }[]) {
      if (!Number.isInteger(f?.size) || (f.size as number) < 0 || (f.size as number) > MOST.file || at + (f.size as number) > out.length) return null;
      if (fair(f.name)) files.push({ name: f.name, data: out.subarray(at, at + (f.size as number)) });
      at += f.size as number;
    }
    return { code: a.code as number, ended: a.ended === 'time' || a.ended === 'talk' ? a.ended : null, text: a.text.slice(0, 15_000), files, left };
  } catch { return null; }
}
const named = (command: string, name: string) => command.includes(name) || command.includes(name.replace(/([^\w.\-\/])/g, '\\$1'));

export class Terminal {
  private desk: Desk;
  private set: { build?: string[]; dns?: string[] };
  private life = new AbortController();
  private ready = false;
  private queue: Promise<unknown> = Promise.resolve();
  /** Files he made himself: only these may be replaced by a newer one of his. */
  private made = new Set<string>();

  constructor(desk: Desk, set: { build?: string[]; dns?: string[] } = {}) { this.desk = desk; this.set = set; }

  private next<T>(f: () => Promise<T>): Promise<T> {
    const mine = this.queue.then(f);
    this.queue = mine.catch(() => {});
    return mine;
  }
  private docker(args: string[], how: How = {}): Promise<Ran> {
    return run('docker', args, { signal: this.life.signal, ...how }).catch((e: NodeJS.ErrnoException) => { throw e.code === 'ENOENT' ? new Problem('Docker is not installed') : e; });
  }
  private async must(args: string[], how: How = {}) {
    const r = await this.docker(args, how);
    if (r.ended === 'stopped') throw new Problem('the terminal was closed');
    if (r.code || r.ended) throw new Error(`docker ${args[0]} ${r.ended ? `was ended (${r.ended})` : `failed: ${r.err.trim()}`}`);
    return r;
  }

  private async image(news: () => void) {
    const hash = createHash('sha256');
    for (const f of FILES) hash.update(f).update(words(f));
    const tag = `${NAME}:${hash.digest('hex').slice(0, 12)}`;
    if (!(await this.docker(['image', 'inspect', '--format', '{{.Id}}', tag])).code) return tag;
    news();
    const old = (await this.must(['image', 'ls', '--format', '{{.Repository}}:{{.Tag}}', NAME])).out.toString().split(/\s+/).filter((t) => t.startsWith(`${NAME}:`));
    const temp = mkdtempSync(join(tmpdir(), 'jarjarblink-'));
    try {
      for (const f of FILES) writeFileSync(join(temp, f), words(f));
      await this.must(['build', '--quiet', ...(this.set.build ?? []), '-t', tag, temp], { ms: MOST.build });
    } finally { rmSync(temp, { recursive: true, force: true }); }
    if (old.length) await this.docker(['image', 'rm', ...old]);
    return tag;
  }
  private async open(news: () => void) {
    if (this.ready && (await this.docker(['inspect', '--format', '{{.State.Running}}', NAME])).out.toString().trim() === 'true') return;
    this.ready = false;
    const tag = await this.image(news);
    await this.docker(['rm', '-f', NAME]);
    // A network of its own, because neighbours on the same one reach each other.
    if ((await this.docker(['network', 'inspect', NAME])).code) await this.must(['network', 'create', '-o', 'com.docker.network.bridge.enable_icc=false', NAME]);
    // Names are looked up on the internet, since the way to your own network is closed.
    await this.must(['run', '-d', '--init', '--name', NAME, '--hostname', 'terminal', '--network', NAME, ...(this.set.dns ?? ['1.1.1.1', '9.9.9.9']).flatMap((d) => ['--dns', d]),
      '--cap-drop=ALL', '--security-opt=no-new-privileges', '--read-only', '--tmpfs=/tmp:rw,exec,nosuid,nodev,size=1g,mode=1777', '--pids-limit=400', '--memory=2g', '--memory-swap=2g', '--cpus=2',
      '-e', `TZ=${Intl.DateTimeFormat().resolvedOptions().timeZone}`, '-v', `${NAME}:/home/jarjar`, tag]);
    // Nothing of his has run yet. If the fence does not stand, nothing ever will.
    // Your PC may have an address that is not a private one.
    const own = Object.values(networkInterfaces()).flatMap((n) => n ?? []).filter((n) => n.family === 'IPv4' && !n.internal).map((n) => n.address);
    const fence = await this.docker(['run', '--rm', '--network', `container:${NAME}`, '--user', '0:0', '--cap-drop=ALL', '--cap-add=NET_ADMIN', '--security-opt=no-new-privileges', '--read-only', tag, '/opt/terminal/fence.sh', ...own]);
    if (fence.code || fence.ended || fence.out.toString().trim() !== 'fenced') {
      await this.docker(['rm', '-f', NAME], { signal: undefined });
      throw new Error(`the terminal could not be closed off: ${fence.err.trim()}`);
    }
    this.ready = true;
  }

  /** One command. Files of Shared that it names, or that are asked for, come along. What it makes in its own Shared goes back. news: it has to be installed first. */
  run(asked: { command?: unknown; seconds?: unknown; files?: unknown }, news: () => void = () => {}): Promise<Told> {
    const command = typeof asked.command === 'string' ? asked.command : '', { life } = this;
    if (!command.trim() || command.length > MOST.command || command.includes('\0')) return Promise.resolve({ problem: 'bad command', text: null });
    const seconds = Math.max(1, Math.min(MOST.seconds, Math.round(Number(asked.seconds) || 120)));
    return this.next(async () => {
      if (life !== this.life) return { problem: 'the terminal was closed', text: null };
      try {
        await this.open(news);
        const there = await this.desk.files(), want = new Set(Array.isArray(asked.files) ? asked.files.map(String) : []), missing = [...want].filter((n) => !there.some((f) => f.name === n));
        if (missing.length) return { problem: `not in the Shared folder: ${missing.slice(0, 5).join(', ')}`, text: null };
        const notes: string[] = [], bring: { name: string; data: Buffer }[] = [];
        let size = 0;
        for (const f of there.filter((f) => want.has(f.name) || named(command, f.name))) {
          if (!fair(f.name) || f.size > MOST.file || size + f.size > MOST.all) { notes.push(`(${f.name} was not brought along: too large, or a name that does not work there)`); continue; }
          const data = await this.desk.take(f.name);
          if (!data) continue;
          if (fromBrowser(data)) return { problem: `${f.name} comes from your browser and holds sign-ins: it stays out of the terminal`, text: null };
          size += data.length;
          bring.push({ name: f.name, data });
        }
        await this.desk.show(`$ ${command}\n`).catch(() => {});
        const head = Buffer.from(`${JSON.stringify({ command, seconds, files: bring.map((f) => ({ name: f.name, size: f.data.length })) })}\n`);
        const r = await this.docker(['exec', '-i', NAME, 'python3', '-I', '/opt/terminal/run.py'], { input: Buffer.concat([head, ...bring.map((f) => f.data)]), ms: seconds * 1000 + 60_000, most: MOST.all + MB });
        if (r.ended === 'stopped') throw new Problem('the terminal was closed');
        const a = r.ended || r.code ? null : readAnswer(r.out);
        if (!a) {
          // Whatever still runs in there ends with it. What he installed stays.
          await this.shut();
          console.error('His terminal:', reason(r.err || r.ended || 'no answer'));
          return { problem: r.ended === 'time' ? 'it took too long, so the terminal was closed' : 'the terminal stopped, perhaps because the command needed too much memory. It opens again with the next command', text: null };
        }
        const already = new Set((await this.desk.files()).map((f) => f.name)), got: string[] = [];
        for (const f of a.files) {
          if (already.has(f.name) && !this.made.has(f.name)) notes.push(`(${f.name} in the Shared folder stays as it was, because you did not make it: use a new name)`);
          else if (await this.desk.put(f.name, Buffer.from(f.data))) { this.made.add(f.name); got.push(f.name); }
          else notes.push(`(${f.name} could not be put in the Shared folder)`);
        }
        if (got.length) notes.push(`(now in the Shared folder: ${got.join(', ')})`);
        if (a.left.length) notes.push(`(too large or too many for the Shared folder: ${a.left.join(', ')})`);
        const end = a.ended === 'time' ? `(stopped after ${seconds} s. For more time add "seconds", at most ${MOST.seconds})` : a.ended === 'talk' ? '(stopped: it wrote far too much)' : a.code === -9 || a.code === 137 ? '(it was killed, perhaps because it needed too much memory)' : a.code ? `(ended with ${a.code})` : '';
        const text = [plainText(a.text).trimEnd() || '(it said nothing)', end, ...notes].filter(Boolean).join('\n');
        await this.desk.show(`${text}\n\n`).catch(() => {});
        return { problem: null, text };
      } catch (e) {
        if (e instanceof Problem) return { problem: e.message, text: null };
        console.error('His terminal:', reason(e));
        return { problem: 'the terminal does not open. Go on without it', text: null };
      }
    });
  }
  private async shut() {
    this.ready = false;
    await run('docker', ['rm', '-f', NAME]).catch(() => {});
  }
  /** Forgets what he made there, for the hosted demo's reset: its volume goes too, so nothing may be remembered as his. */
  forget() { this.made.clear(); this.ready = false; }
  /** Ends what runs in it, at once. What he installed and made there stays for the next time. */
  close(): Promise<void> {
    this.life.abort();
    this.life = new AbortController();
    return this.next(() => this.shut());
  }
}
