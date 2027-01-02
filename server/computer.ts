import { execFile, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { connect, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { Terminal, type Told } from './terminal.ts';

const run = promisify(execFile);
const FOLDER = resolve('computer'), NAME = 'buddy-computer';
/** What is really installed: only a change here builds his computer again. Everything else is put in when it starts. */
const INSTALLED = ['Dockerfile', 'look.py'];
const PROGRAMS = ['start.sh', 'browser'];
/** On Windows a file may have other line ends, which Linux can't run. */
const words = (folder: string, f: string) => readFileSync(join(folder, f), 'utf8').replaceAll('\r\n', '\n');

/** The name of his computer as it is installed. */
export function imageTag(folder = FOLDER) {
  const hash = createHash('sha256');
  for (const f of INSTALLED) hash.update(f).update(words(folder, f));
  return `buddy-computer:${hash.digest('hex').slice(0, 12)}`;
}
/** His own programs and settings, laid out like on his computer. */
export function layOut(to: string, folder = FOLDER) {
  for (const f of readdirSync(folder).filter((f) => !INSTALLED.includes(f) && !f.startsWith('.') && !f.startsWith('__')).sort()) {
    const into = join(to, ...(f === 'policies.json' ? ['etc', 'firefox', 'policies'] : ['opt', 'buddy']));
    mkdirSync(into, { recursive: true, mode: 0o755 });
    writeFileSync(join(into, f), words(folder, f), { mode: PROGRAMS.includes(f) ? 0o755 : 0o644 });
  }
}

export type ComputerState = { state: 'off' | 'preparing' | 'starting' | 'ready' | 'failed'; detail: string; screenKey?: string };
/** Something that only happens after your yes. It is read from the page, never from what the AI says about it. */
export type Gate = { id: string; kind: 'press' | 'enter' | 'dialog'; label: string; site: string; about: string[] };
/** A sign-in that is open in his browser. What you type for it goes straight there. */
export type SignIn = { site: string; fields: { kind: 'name' | 'password' | 'code'; label: string; value: string }[] };
export type Done = { problem: string | null; text: string | null; point?: { x: number; y: number }; gate?: Gate; signin?: SignIn | null };
export type Action = { action: string; [k: string]: unknown };

/** Minutes east of UTC, the way Linux writes it: with the sign turned round. */
export function posixZone(minutes: number) {
  const h = String(Math.floor(Math.abs(minutes) / 60)), m = String(Math.abs(minutes) % 60).padStart(2, '0');
  return `LOC${minutes > 0 ? '-' : ''}${h}:${m}`;
}

/**
 * Buddy's own computer. Locally it is a container on this machine. With COMPUTER_HOST it can be the same
 * container anywhere else, reached through a private tunnel.
 */
export class Computer {
  status: ComputerState = { state: 'off', detail: '' };
  private env: Record<string, string | undefined>;
  private token = '';
  private host = '127.0.0.1';
  private ports = { screen: 0, control: 0 };
  private starting: Promise<void> | null = null;

  private terminal = new Terminal({
    files: () => this.files(),
    take: async (name) => { const r = await this.request('GET', `/files/${encodeURIComponent(name)}`); return r.ok ? Buffer.from(await r.arrayBuffer()) : null; },
    put: async (name, data) => (await this.request('PUT', `/files/${encodeURIComponent(name)}`, data)).ok,
    show: (text) => this.request('POST', '/terminal', JSON.stringify({ text })),
  });

  constructor(env: Record<string, string | undefined>) { this.env = env; }
  /** His terminal runs on this machine. When his computer is somewhere else, he has none. */
  get hasTerminal() { return !this.remote; }
  private get remote() { return !!this.env.COMPUTER_HOST; }

  start(): Promise<void> {
    if (this.status.state === 'ready') return Promise.resolve();
    return (this.starting ??= this.open().catch((e: unknown) => {
      const text = e instanceof Error ? e.message : String(e);
      console.error('His computer could not start:', text);
      this.status = { state: 'failed', detail: /ENOENT/.test(text) ? 'Docker is not installed.' : /daemon|pipe|connect/i.test(text) ? 'Docker is not running. Start Docker Desktop, then try again.' : 'His computer could not start. The terminal shows why.' };
    }).finally(() => { this.starting = null; }));
  }

  private async open() {
    if (this.remote) {
      this.host = this.env.COMPUTER_HOST!;
      this.token = this.env.COMPUTER_TOKEN ?? '';
      this.ports = { screen: Number(this.env.COMPUTER_SCREEN_PORT || 5900), control: Number(this.env.COMPUTER_CONTROL_PORT || 7000) };
    } else {
      this.status = { state: 'starting', detail: 'Starting his computer' };
      await run('docker', ['version', '--format', '{{.Server.Version}}']);
      const image = this.env.COMPUTER_IMAGE || (await this.image());
      this.status = { state: 'starting', detail: 'Starting his computer' };
      await run('docker', ['rm', '-f', NAME]).catch(() => {});
      this.token = randomBytes(24).toString('hex');
      // No special rights, limited resources, and only reachable from this machine.
      await run('docker', ['create', '--rm', '--name', NAME, '--hostname', 'buddy', '--cap-drop=ALL', '--security-opt=no-new-privileges',
        '--pids-limit=600', '--memory=3g', '--cpus=2', '--shm-size=512m', '--add-host=host.docker.internal:127.0.0.1', '--add-host=gateway.docker.internal:127.0.0.1',
        '-v', 'buddy-home:/home/buddy', '-p', '127.0.0.1::5900', '-p', '127.0.0.1::7000', '-e', 'BUDDY_TOKEN', '-e', `TZ=${Intl.DateTimeFormat().resolvedOptions().timeZone}`, '-e', `BUDDY_OFFSET=${posixZone(-new Date().getTimezoneOffset())}`, image],
        { env: { ...process.env, BUDDY_TOKEN: this.token } });
      if (!this.env.COMPUTER_IMAGE) await this.fill();
      await run('docker', ['start', NAME]);
      const port = async (inside: number) => Number((await run('docker', ['port', NAME, String(inside)])).stdout.trim().split('\n')[0]!.split(':').pop());
      this.ports = { screen: await port(5900), control: await port(7000) };
    }
    for (let i = 0; ; i++) {
      const ok = await this.request('GET', '/files').then((r) => r.ok, () => false);
      if (ok) break;
      if (i > 60) throw new Error('it did not answer in time');
      await new Promise((r) => setTimeout(r, 500));
    }
    this.status = { state: 'ready', detail: '', screenKey: this.token.slice(0, 8) };
  }

  /** Puts today's programs in before he starts, so a change in them needs no new installation. They belong to root, so he can't change them. */
  private async fill() {
    const temp = mkdtempSync(join(tmpdir(), 'buddy-programs-'));
    try {
      layOut(temp);
      await run('docker', ['cp', join(temp, 'opt', 'buddy') + '/.', `${NAME}:/opt/buddy/`]);
      await run('docker', ['cp', join(temp, 'etc', 'firefox', 'policies', 'policies.json'), `${NAME}:/etc/firefox/policies/policies.json`]);
    } finally { rmSync(temp, { recursive: true, force: true }); }
  }

  /** Installs his computer when it is new, or when what is installed on it has changed. */
  private async image() {
    const tag = imageTag();
    if (await run('docker', ['image', 'inspect', tag]).then(() => true, () => false)) return tag;
    const known = !!(await run('docker', ['image', 'ls', '-q', 'buddy-computer'])).stdout.trim();
    const what = known ? 'Updating his computer' : 'Installing his computer, only this once';
    this.status = { state: 'preparing', detail: known ? `${what}. His files and sign-ins stay.` : `${what}. This takes a few minutes.` };
    await new Promise<void>((done, fail) => {
      const p = spawn('docker', ['build', '--progress=plain', '-t', tag, FOLDER], { stdio: ['ignore', 'pipe', 'pipe'] });
      let last = '';
      for (const s of [p.stdout, p.stderr]) s.on('data', (d: Buffer) => {
        last = (last + d.toString()).slice(-1500);
        const step = [...last.matchAll(/\[\s*(\d+)\/(\d+)\]/g)].pop();
        if (step) this.status = { state: 'preparing', detail: `${what}: step ${step[1]} of ${step[2]}` };
      });
      p.on('error', fail);
      p.on('exit', (code) => (code === 0 ? done() : fail(new Error(`docker build stopped:\n${last}`))));
    });
    return tag;
  }

  /** Says honestly whether it still runs, and starts it again if it does not. */
  async revive() {
    if (this.status.state === 'ready' && (await this.request('GET', '/files').then((r) => r.ok, () => false))) return;
    if (this.status.state === 'ready') { console.error('His computer had stopped. Starting it again.'); this.status = { state: 'off', detail: '' }; }
    await this.start();
    if (this.status.state !== 'ready') throw new Error('his computer does not start');
  }

  async stop() {
    this.status = { state: 'off', detail: '' };
    if (!this.remote) await Promise.all([run('docker', ['rm', '-f', NAME]).catch(() => {}), this.terminal.close()]);
  }
  /** Forgets the way into his computer, for the hosted demo's reset: its volume goes too, so the old token and ports must open nothing. */
  forget() {
    this.status = { state: 'off', detail: '' };
    this.token = '';
    this.ports = { screen: 0, control: 0 };
    this.starting = null;
    this.terminal.forget();
  }
  /** A command in his terminal, which is a container of its own. news: it is installed first */
  async command(a: Action, signal: AbortSignal, news: () => void): Promise<Told> {
    if (!this.hasTerminal) return { problem: 'there is no terminal here', text: null };
    const stop = () => void this.terminal.close();
    signal.addEventListener('abort', stop);
    try { return await this.terminal.run({ command: a.command, seconds: a.seconds, files: a.files }, news); } finally { signal.removeEventListener('abort', stop); }
  }
  /** Ends what still runs in his terminal. */
  async quiet() { if (this.hasTerminal) await this.terminal.close(); }

  /** Signs him out of every website. His computer has to run for this, so it is started if needed and switched off again. */
  async signOut() {
    const off = this.status.state === 'off' || this.status.state === 'failed';
    // Never used: then there is nothing to sign out of, and no reason to install it.
    if (off && !this.remote && !(await run('docker', ['volume', 'ls', '-q', '-f', 'name=^buddy-home$'])).stdout.trim()) return;
    await this.revive();
    try {
      if (!(await this.request('POST', '/signout')).ok) throw new Error('not signed out');
    } finally { if (off) await this.stop(); }
  }

  request(method: string, path: string, body?: Buffer | string) {
    return fetch(`http://${this.host}:${this.ports.control}${path}`, {
      method, headers: { Authorization: `Bearer ${this.token}` }, body: body as BodyInit | undefined, signal: AbortSignal.timeout(120_000),
    });
  }
  async files() {
    const r = await this.request('GET', '/files');
    return (r.ok ? await r.json() : []) as { name: string; size: number; at: number }[];
  }
  async picture(): Promise<string> {
    const r = await this.request('GET', '/screen');
    if (!r.ok) throw new Error('no picture');
    return Buffer.from(await r.arrayBuffer()).toString('base64');
  }
  /** Returns what went wrong, and the text if the action was to read something. */
  async act(a: Action): Promise<Done> { return this.send('/act', a); }
  /** Passes on what you typed, and keeps nothing of it. */
  async sign(site: string, values: string[]): Promise<Done> { return this.send('/signin', { site, values }); }
  private async send(path: string, a: object): Promise<Done> {
    const r = await this.request('POST', path, JSON.stringify(a));
    const body = (await r.json().catch(() => ({}))) as { error?: string; text?: string | null; x?: number; y?: number; gate?: Gate; signin?: SignIn | null };
    return { problem: r.ok ? null : body.error ?? 'failed', text: body.text ?? null, ...(Number.isFinite(body.x) && Number.isFinite(body.y) ? { point: { x: body.x!, y: body.y! } } : {}), ...(body.gate ? { gate: body.gate } : {}), ...(body.signin ? { signin: body.signin } : {}) };
  }
  screen(): Socket { return connect(this.ports.screen, this.host); }
}
