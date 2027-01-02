import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Readable } from 'node:stream';
import { badBranch, badPath, MOST, type Change, type Person, type Remote, type Repository, type Work, redact } from './github.ts';

/**
 * The workshop: where he edits the code of one repository and runs its checks, and the way in and out.
 * In: this program fetches the code itself, without an account, and hands it over as a bundle. Out: his commits come back as a bundle that nobody trusts.
 * What is in them is worked out here, with our own git, from the objects themselves. Code from the repository never runs on this computer, and its files are never laid out here.
 */
const FOLDER = resolve('workshop'), IMAGE = 'jarjarblink-workshop', NAME = 'jarjarblink-workshop', CHECKS = 'jarjarblink-workshop-checks', LABEL = 'jarjarblink=workshop';
const MB = 1_000_000;
export const LIMITS = { repository: 1000 * MB, bundle: 50 * MB, file: 5 * MB, files: 200 * MB, objects: 20_000, output: 20 * MB, fetch: 5 * 60_000, git: 60_000, build: 20 * 60_000, action: 15_000, minutes: 10 };

/** Something that may be shown as it is. */
export class Problem extends Error {}
const CLOSED = 'The workshop was closed.';
/**
 * What went wrong, for him and for you, when it was nothing we have words for. Without keys, and without the name in a folder such as C:\Users\Leo.
 * Only the end: that is where Docker and git say what it was.
 */
export function reason(e: unknown): string {
  const text = redact(e instanceof Error ? e.message : String(e)).replace(/[a-z]:[\\/]+(?:Users|Documents and Settings)[\\/]+[^\\/"'`:\n]+|(?:\/home\/|\/Users\/)[^/\s"'`:]+/gi, '~').replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').replace(/[^\P{C}\n]/gu, '');
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean), told = lines.filter((l) => /error|fatal|denied|failed|cannot|not found|no such/i.test(l));
  return [...new Set([lines[0] ?? '', ...told.slice(-4), ...lines.slice(-2)])].map((l) => l.slice(0, 300)).join(' | ').slice(0, 900);
}

export type Ran = { code: number; out: Buffer; err: string; ended: null | 'time' | 'size' | 'stopped' };
export type How = { cwd?: string; env?: NodeJS.ProcessEnv; input?: string | Buffer | Readable; ms?: number; most?: number; signal?: AbortSignal; heard?: (piece: Buffer) => void; tooMuch?: () => boolean };
/** Runs a program with its arguments as they are, never through a shell. It always comes back: what takes too long or says too much is ended, with all it started. */
export function run(file: string, args: string[], how: How = {}): Promise<Ran> {
  return new Promise((done, fail) => {
    if (how.signal?.aborted) return done({ code: 1, out: Buffer.alloc(0), err: '', ended: 'stopped' });
    const windows = process.platform === 'win32', most = how.most ?? 50 * MB;
    const p = spawn(file, args, { cwd: how.cwd, env: how.env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, detached: !windows });
    const out: Buffer[] = [];
    let size = 0, err = '', ended: Ran['ended'] = null, over = false, late: NodeJS.Timeout | undefined;
    const finish = (code: number | null) => {
      if (over) return;
      over = true;
      for (const t of [timer, late]) clearTimeout(t);
      clearInterval(watch);
      how.signal?.removeEventListener('abort', stopped);
      if (typeof how.input === 'object' && 'destroy' in how.input) how.input.destroy();
      for (const s of [p.stdin, p.stdout, p.stderr]) s.destroy();
      done({ code: code ?? 1, out: Buffer.concat(out), err, ended });
    };
    const end = (why: Ran['ended']) => {
      if (over || ended) return;
      ended = why;
      if (windows) spawn('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => p.kill('SIGKILL'));
      else try { process.kill(-p.pid!, 'SIGKILL'); } catch { p.kill('SIGKILL'); }
      late ??= setTimeout(() => finish(1), 2000);
    };
    const stopped = () => end('stopped');
    const timer = setTimeout(() => end('time'), how.ms ?? LIMITS.git), watch = setInterval(() => { if (how.tooMuch?.()) end('size'); }, 1000);
    how.signal?.addEventListener('abort', stopped);
    p.stdout.on('data', (d: Buffer) => {
      size += d.length;
      if (size > most) return end('size');
      if (how.heard) how.heard(d); else out.push(d);
    });
    p.stderr.on('data', (d: Buffer) => {
      if (how.heard) { if ((size += d.length) > most) return end('size'); how.heard(d); }
      err = (err + d.toString()).slice(-4000);
    });
    p.on('error', (e) => { over = true; clearTimeout(timer); clearInterval(watch); how.signal?.removeEventListener('abort', stopped); fail(e); });
    p.on('close', finish);
    // Something it left running may hold its output open for ever.
    p.on('exit', (code) => { late ??= setTimeout(() => finish(code), 1000); });
    // It may end before it has read everything.
    p.stdin.on('error', () => {});
    if (typeof how.input === 'object' && 'pipe' in how.input) how.input.on('error', () => end('stopped')).pipe(p.stdin); else p.stdin.end(how.input ?? '');
  });
}

const SHA = /^[0-9a-f]{40}$/, NONE = '000000';
/** What git says about files, in its own format for programs. In a merge, a file has as many old modes as there are parents. */
export function parseRaw(raw: string): Change[] {
  const parts = raw.split('\0'), out: Change[] = [];
  for (let i = 0; i + 1 < parts.length;) {
    const head = parts[i++]!, parents = /^:*/.exec(head)![0].length, f = head.slice(parents).split(' '), modes = f.slice(0, parents + 1);
    if (!parents || f.length !== 2 * parents + 3 || !modes.every((m) => /^\d{6}$/.test(m))) throw new Error('git said something unexpected about a file');
    const before = parents === 1 && /^[RC]/.test(f.at(-1)!) ? parts[i++]! : undefined;
    out.push({ path: parts[i++]!, ...(before === undefined ? {} : { before }), mode: modes[parents]!, oldMode: modes.slice(0, parents).find((m) => m !== NONE && m !== '100644') ?? modes[0]! });
  }
  return out;
}
/** A commit as it is stored. Anything in it that nobody would see makes it unusable. */
export function parseCommit(raw: string): { parents: string[]; author: Person; committer: Person; message: string } {
  const end = raw.indexOf('\n\n'), head = raw.slice(0, end < 0 ? undefined : end).split('\n'), message = end < 0 ? '' : raw.slice(end + 2);
  const parents = head.filter((l) => /^parent [0-9a-f]{40}$/.test(l)).map((l) => l.slice(7));
  const person = (l = '') => { const m = /^(?:author|committer) ([^<>\0]*) <([^<>\0]*)> \d{1,12} [+-]\d{4}$/.exec(l); if (!m) throw new Problem('A commit does not say properly who made it.'); return { name: m[1]!, email: m[2]! }; };
  if (head.length !== parents.length + 3 || !/^tree /.test(head[0]!) || !head[parents.length + 1]!.startsWith('author ') || !head[parents.length + 2]!.startsWith('committer ') || message.includes('\0')) throw new Problem('A commit has something hidden in it.');
  return { parents, author: person(head[parents.length + 1]), committer: person(head[parents.length + 2]), message: message.trimEnd() };
}
/** The first lines of a bundle: exactly one branch may be in it. */
export function bundleHead(bundle: Buffer, branch: string): { head: string; pack: Buffer } {
  const end = bundle.subarray(0, 20_000).indexOf('\n\n'), [kind, ...rest] = bundle.subarray(0, Math.max(0, end)).toString('latin1').split('\n'), refs = rest.filter((l) => !/^-[0-9a-f]{40}( |$)/.test(l));
  const m = refs.length === 1 ? /^([0-9a-f]{40}) (.+)$/.exec(refs[0]!) : null;
  if (kind !== '# v2 git bundle' || !m || m[2] !== `refs/heads/${branch}` || bundle.subarray(end + 2, end + 6).toString('latin1') !== 'PACK') throw new Problem('What came out of the workshop is not what it should be.');
  return { head: m[1]!, pack: bundle.subarray(end + 2) };
}

/** On Windows a folder can't go while a file in it is still being closed. Something left behind must never count as a failure, or hide the real one. */
function tidy(folder: string) { try { rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch (e) { console.error('Left behind:', reason(e)); } }
function sizeOf(folder: string): number {
  let size = 0;
  // Files come and go while git works.
  try { for (const f of readdirSync(folder, { withFileTypes: true, recursive: true })) if (f.isFile()) try { size += statSync(join(f.parentPath, f.name)).size; } catch { /* gone */ } } catch { /* not there yet */ }
  return size;
}

export type Source = { repository: Repository; folder?: string; /** Only for tests: a repository in a folder that plays GitHub */ url?: string };
/** Our own copy of the repository: only what git needs, no files laid out. Fetched from this one repository, without an account. */
export class Copy {
  readonly repository: Repository;
  readonly folder: string;
  private url: string;
  private protocol: string;
  private ready: Promise<void> | null = null;
  /** The name of the main branch, once GitHub has said it */
  main = '';

  constructor(s: Source) {
    this.repository = s.repository;
    const name = `${s.repository.owner}/${s.repository.name}`;
    this.folder = join(resolve(s.folder ?? 'repository'), `${name.replace('/', '+').toLowerCase()}.git`);
    this.url = s.url ?? `https://github.com/${name}.git`;
    this.protocol = s.url ? 'file' : 'https';
  }

  /** Git without any settings, programs, passwords or questions of this computer. */
  async try(args: string[], how: How = {}): Promise<Ran> {
    await (this.ready ??= this.prepare().catch((e: unknown) => { this.ready = null; throw e; }));
    return this.raw(args, how);
  }
  async git(args: string[], how: How = {}): Promise<string> {
    const r = await this.try(args, how);
    if (r.ended === 'stopped') throw new Problem(CLOSED);
    if (r.ended || r.code) throw new Error(`git ${args[0]} ${r.ended ? `was ended (${r.ended})` : `failed: ${r.err.trim()}`}`);
    return r.out.toString();
  }
  private async raw(args: string[], how: How, more: NodeJS.ProcessEnv = {}): Promise<Ran> {
    const env: NodeJS.ProcessEnv = {}, empty = join(this.folder, 'empty');
    // Only what a program needs to start, and the way to the network. In particular none of the keys in .env.
    for (const [k, v] of Object.entries(process.env)) if (/^(path|pathext|systemroot|windir|comspec|temp|tmp|tmpdir|https?_proxy|all_proxy|no_proxy|ssl_cert_file|ssl_cert_dir|git_ssl_cainfo)$/i.test(k)) env[k] = v;
    Object.assign(env, { HOME: empty, USERPROFILE: empty, XDG_CONFIG_HOME: empty, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(this.folder, 'no-settings'), GIT_ATTR_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: '', SSH_ASKPASS: '', GCM_INTERACTIVE: 'never',
      GIT_ALLOW_PROTOCOL: this.protocol, GIT_PROTOCOL_FROM_USER: '0', GIT_NO_REPLACE_OBJECTS: '1', GIT_NO_LAZY_FETCH: '1', GIT_LITERAL_PATHSPECS: '1', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C', ...more });
    const settings = ['core.hooksPath=' + empty, 'core.attributesFile=' + join(this.folder, 'no-settings'), 'core.fsmonitor=false', 'core.quotePath=false', 'core.bigFileThreshold=5m', 'credential.helper=', 'http.followRedirects=false', 'http.lowSpeedLimit=1000', 'http.lowSpeedTime=30',
      'transfer.fsckObjects=true', 'fetch.fsckObjects=true', 'submodule.recurse=false', 'fetch.recurseSubmodules=false', 'gc.auto=0', 'maintenance.auto=false', ...(process.platform === 'win32' ? ['http.sslBackend=schannel'] : [])];
    return run('git', [...settings.flatMap((s) => ['-c', s]), `--git-dir=${this.folder}`, ...args], { ...how, cwd: this.folder, env }).catch((e: NodeJS.ErrnoException) => { throw e.code === 'ENOENT' ? new Problem('Git is not installed on this computer. Install it from git-scm.com, then try again.') : e; });
  }
  private async prepare() {
    mkdirSync(join(this.folder, 'empty'), { recursive: true });
    writeFileSync(join(this.folder, 'no-settings'), '');
    // Git leaves these behind when it is cut off, and then refuses to go on. Nobody else uses this folder.
    for (const f of readdirSync(this.folder, { withFileTypes: true, recursive: true })) if (f.isFile() && /\.lock$|^tmp_(pack|idx|rev|obj)_/.test(f.name)) rmSync(join(f.parentPath, f.name), { force: true });
    const r = await this.raw(['init', '-q', '--bare', '--template=', '-b', 'none', this.folder], {});
    if (r.code) throw new Error(`git init failed: ${r.err}`);
  }

  /** Gets the newest state from GitHub: the main branch and his own branches, nothing else. */
  async sync(signal?: AbortSignal) {
    const online = async (args: string[]) => {
      const r = await this.try(args, { signal, ms: LIMITS.fetch, tooMuch: () => sizeOf(join(this.folder, 'objects')) > LIMITS.repository });
      if (r.ended === 'stopped') throw new Problem(CLOSED);
      if (r.ended === 'size') throw new Problem('This repository is too large for his workshop.');
      if (r.ended) throw new Problem('Getting the code took too long. Try again later.');
      if (!r.code) return r.out.toString();
      console.error('The code could not be fetched:', r.err.trim());
      if (/could not read Username|not found|does not exist|not appear to be a git repository|terminal prompts disabled|redirect|error: (301|40[134])/i.test(r.err)) throw new Problem(`${this.repository.owner}/${this.repository.name} could not be opened. It must be a public repository on GitHub, under exactly this name.`);
      throw new Problem(/fsck|bad object|invalid|corrupt/i.test(r.err) ? 'The code from GitHub did not pass the check, so it was not used.' : 'GitHub could not be reached.');
    };
    const main = /^ref: refs\/heads\/(\S+)\tHEAD$/m.exec(await online(['ls-remote', '--symref', '--', this.url, 'HEAD']))?.[1];
    if (!main || !/^[\w][\w./-]{0,200}$/.test(main) || /\.\.|\/\/|\.lock$|[./]$/.test(main)) throw new Problem('This repository has no main branch yet.');
    await online(['fetch', '-q', '--no-tags', '--prune', '--no-write-fetch-head', '--', this.url, `+refs/heads/${main}:refs/github/main`, '+refs/heads/jarjarblink/*:refs/github/heads/jarjarblink/*']);
    this.main = main;
    // Every commit of his comes as a small pack of its own.
    if (readdirSync(join(this.folder, 'objects', 'pack')).length > 100) await this.try(['gc', '-q'], { signal, ms: LIMITS.fetch });
  }
  /**
   * Sends exactly this version to one of his branches, and only if that branch is still as you saw it. Called only with a plan that has your yes.
   * The key goes to git in its surroundings: never in a command, an address or a file.
   */
  async push(branch: string, head: string, was: string | null, key: string) {
    const bad = badBranch(branch, this.main || 'main');
    if (bad || ![head, ...(was === null ? [] : [was])].every((s) => SHA.test(s))) throw new Problem(bad ?? 'a version has no proper number');
    if ((await this.at(`refs/workshop/${branch}`)) !== head || (was !== null && !(await this.contains(head, was)))) throw new Problem('His work is no longer what you agreed to.');
    const r = await this.raw(['push', '-q', '--no-verify', '--no-follow-tags', '--recurse-submodules=no', `--force-with-lease=refs/heads/${branch}:${was ?? ''}`, '--', this.url, `${head}:refs/heads/${branch}`], { ms: LIMITS.fetch },
      { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'http.https://github.com/.extraHeader', GIT_CONFIG_VALUE_0: `Authorization: Basic ${Buffer.from(`x-access-token:${key}`).toString('base64')}` });
    if (!r.code && !r.ended) return;
    console.error('Sending his work:', redact(r.err.trim()));
    throw new Problem(/stale info|fetch first|non-fast-forward/i.test(r.err) ? 'The branch on GitHub changed in the meantime, so nothing was sent.' : /protected|rule violations|GH0\d\d/i.test(r.err) ? 'A rule of the project on GitHub refused it, so nothing was sent.' : 'GitHub did not take it, so nothing was sent.');
  }
  /** The version behind a name, or null. */
  async at(name: string) { const r = await this.try(['rev-parse', '-q', '--verify', '--end-of-options', `${name}^{commit}`]); return r.code ? null : r.out.toString().trim(); }
  async contains(newer: string, older: string) { return (await this.try(['merge-base', '--is-ancestor', older, newer])).code === 0; }
  /** A file of the main branch, or null. */
  async file(name: string): Promise<Buffer | null> {
    const r = await this.try(['cat-file', 'blob', `refs/github/main:${name}`], { most: 20 * MB });
    return r.code ? null : r.out;
  }

  /** Where he goes on: from what he did here last, if it is newer than his branch on GitHub, or else from that branch, or from the main branch. */
  async begin(branch: string): Promise<{ from: 'main' | 'github' | 'here'; start: string }> {
    const main = (await this.at('refs/github/main'))!, online = await this.at(`refs/github/heads/${branch}`), here = await this.at(`refs/workshop/${branch}`);
    if (here && !(await this.contains(main, here)) && (!online || (await this.contains(here, online)))) return { from: 'here', start: here };
    return online && !(await this.contains(main, online)) ? { from: 'github', start: online } : { from: 'main', start: main };
  }
  /** Puts the code into a file, to be carried into the workshop. */
  async pack(start: string, to: string, signal?: AbortSignal) {
    await this.git(['update-ref', 'refs/open/start', start]);
    await this.git(['bundle', 'create', '-q', '--version=2', to, 'refs/github/main', 'refs/open/start'], { signal, ms: LIMITS.fetch });
  }

  /** Takes in his commits. They come from a place where anything can have happened, so they are checked and then kept under a name of their own. */
  async take(branch: string, bundle: Buffer): Promise<string> {
    const bad = badBranch(branch, this.main || 'main');
    if (bad) throw new Problem(bad);
    if (bundle.length > LIMITS.bundle) throw new Problem('His work is too large to take out.');
    const { head, pack } = bundleHead(bundle, branch);
    try {
      const r = await this.try(['index-pack', '--stdin', '--fix-thin', '--strict', `--max-input-size=${LIMITS.bundle}`], { input: pack });
      if (r.code || r.ended) { console.error('His work was refused by git:', r.err.trim()); throw new Problem('What came out of the workshop did not pass the check, so it was not used.'); }
      if ((await this.at(head)) !== head) throw new Problem('What came out of the workshop is not complete.');
      // Goes through everything that is new, so nothing can be missing either.
      const all = await this.try(['rev-list', '--objects', '--no-object-names', head, '--not', '--glob=refs/github/*'], { most: LIMITS.objects * 41 });
      if (all.ended === 'size') throw new Problem('His work has too many files.');
      if (all.code || all.ended) throw new Problem('What came out of the workshop is not complete.');
      const sizes = (await this.git(['cat-file', '--batch-check=%(objectsize)'], { input: all.out })).trim().split('\n').map(Number);
      if (sizes.some((s) => !(s <= LIMITS.file)) || sizes.reduce((a, b) => a + b, 0) > LIMITS.files) throw new Problem(`A file in his work is too large: at most ${LIMITS.file / MB} MB each.`);
    } catch (e) {
      await this.try(['gc', '-q', '--prune=now']).catch(() => {});
      throw e;
    }
    await this.git(['update-ref', `refs/workshop/${branch}`, head]);
    return head;
  }
  /** Drops what he did here on this branch. What is on GitHub stays. */
  async forget(branch: string) { if (!badBranch(branch)) await this.try(['update-ref', '-d', `refs/workshop/${branch}`]); }

  /** What he wants to send, for the rules in github.ts. `this` is fixed, so it can be handed over as it is. */
  work = async (repo: Repository, branch: string, remote: Remote): Promise<Work> => {
    const lower = (r: Repository) => `${r.owner}/${r.name}`.toLowerCase(), known = [remote.base, ...(remote.branch === null ? [] : [remote.branch])];
    if (lower(repo) !== lower(this.repository)) throw new Error('this is another repository');
    const bad = badBranch(branch, remote.defaultBranch);
    if (bad || !known.every((s) => SHA.test(s))) throw new Error(bad ?? 'a version has no proper number');
    const have = async () => (await Promise.all(known.map((s) => this.at(s)))).every(Boolean);
    if (!(await have())) { await this.sync(); if (!(await have())) throw new Error('GitHub has a version that could not be fetched'); }
    const head = await this.at(`refs/workshop/${branch}`);
    if (!head) throw new Error('there is no work on this branch');
    const from = (await this.git(['merge-base', remote.base, head])).trim();
    const list = ['diff-tree', '-r', '-z', '--raw', '--no-abbrev', '--no-commit-id'], patch = ['diff-tree', '-r', '-p', '--no-commit-id', '--no-color', '--no-ext-diff', '--no-textconv', '--submodule=short', '--src-prefix=a/', '--dst-prefix=b/'];
    // Cut a little above what the rules accept, so they say that it is too much.
    const show = async (args: string[]) => {
      let text = '';
      const r = await this.try([...patch, ...args], { most: MOST.diff * 8, heard: (d) => { text += d.toString('latin1'); } });
      if (r.ended !== 'size' && (r.ended || r.code)) throw new Error('the changes could not be read');
      const whole = Buffer.from(text, 'latin1').toString('utf8');
      return r.ended === 'size' ? whole.padEnd(MOST.diff + 1) : whole;
    };
    const shas = (await this.git(['rev-list', '--topo-order', '--reverse', `--max-count=${MOST.commits + 1}`, head, ...known.map((s) => `^${s}`)])).trim().split('\n').filter(Boolean);
    const commits: Work['commits'] = [];
    let diff = await show(['-M', from, head]);
    const seen = new Set(diff.split('\n'));
    for (const sha of shas) {
      const { parents, ...c } = parseCommit(await this.git(['cat-file', 'commit', sha]));
      // For a merge: what is different from all its parents
      const which = parents.length > 1 ? ['-c', '--no-renames', sha] : ['--root', '-M', sha];
      commits.push({ sha, message: c.message, author: c.author, committer: c.committer, changes: parseRaw(await this.git([...list, ...which])) });
      if (diff.length > MOST.diff) continue;
      // Something that a later commit takes out again is not in the whole. It would be sent all the same, so it is shown too.
      const own = await show(which);
      if (own.split('\n').some((l) => /^( *\+|Binary )/.test(l) && !/^\+\+\+ /.test(l) && !seen.has(l))) diff += `\nOnly in between, in commit ${sha.slice(0, 7)}:\n${own}`;
    }
    return { head, from, onto: remote.branch === null || (await this.contains(head, remote.branch)), changes: parseRaw(await this.git([...list, '-M', from, head])), commits, diff };
  };
}

export type WorkshopState = { state: 'off' | 'preparing' | 'starting' | 'ready' | 'testing' | 'failed'; detail: string };
export type Opened = { branch: string; from: 'main' | 'github' | 'here'; head: string };
/** What the checks said. It is only what he reports: his own code runs there, so GitHub's checks decide. commit: null when there were changes without a commit. */
export type Checked = { outcome: 'passed' | 'failed' | 'stopped'; commit: string | null; seconds: number; count: { passed: number; failed: number } | null; why: string; packages: string[]; output: string };
/** What an action gave. commit: the new version, already taken out. checked: after "test". */
export type Did = { ok: boolean; text: string; commit?: string; checked?: Checked };
export type Settings = Source & {
  /** Who his commits are from */
  author: Person;
  /** The one command that "test" runs, as separate words */
  check?: string[];
  minutes?: number;
  /** More words for "docker build", such as --network=host behind a proxy */
  build?: string[];
  /** What the checks write, while they run */
  heard?: (text: string) => void;
};

type Kind = 'path' | 'place' | 'line' | 'yes' | 'text' | 'words';
/** All he can do, and what each needs. place: to look at only, so it may be a pattern or in .github. A question mark: not needed. */
const ACTIONS: Record<string, Record<string, Kind | `${Kind}?`>> = {
  files: { path: 'place?', from: 'line?' },
  search: { text: 'words', path: 'place?', regex: 'yes?', exact: 'yes?', from: 'line?' },
  read: { path: 'place', from: 'line?', to: 'line?' },
  replace: { path: 'path', find: 'words', with: 'text', all: 'yes?' },
  create: { path: 'path', text: 'text' },
  remove: { path: 'path' },
  move: { path: 'path', to: 'path' },
  undo: { path: 'path' },
  diff: { path: 'place?', from: 'line?' },
  commit: { message: 'words' },
  test: {},
};
/** The action with only what belongs to it, or why it is not one. */
export function readAction(asked: unknown): { action: string; [k: string]: unknown } | string {
  const a = (typeof asked === 'object' && asked !== null ? asked : {}) as Record<string, unknown>, name = String(a.action), needs = Object.hasOwn(ACTIONS, name) ? ACTIONS[name]! : null;
  if (!needs) return `There is no such action. Possible: ${Object.keys(ACTIONS).join(', ')}.`;
  const extra = Object.keys(a).filter((k) => k !== 'action' && !Object.hasOwn(needs, k));
  if (extra.length) return `"${name}" does not know ${extra.join(', ').slice(0, 80)}. It takes ${Object.keys(needs).join(', ') || 'nothing else'}.`;
  const out: { action: string; [k: string]: unknown } = { action: name };
  for (const [k, kind] of Object.entries(needs)) {
    let v = a[k];
    if (kind.startsWith('place') && typeof v === 'string') v = v.replace(/^\.\/|\/+$/g, '').replace(/^\.$/, '');
    if (v === undefined || v === null || (v === '' && kind === 'place?')) { if (kind.endsWith('?')) continue; return `"${name}" needs "${k}".`; }
    const what = kind.replace('?', '');
    if (what === 'line' ? !(Number.isSafeInteger(v) && (v as number) > 0) : what === 'yes' ? typeof v !== 'boolean' : typeof v !== 'string') return `"${k}" must be ${what === 'line' ? 'a line number, from 1' : what === 'yes' ? 'true or false' : 'text'}.`;
    if (what === 'words' && !(v as string).trim()) return `"${k}" is empty.`;
    if ((v as string).length > (k === 'message' ? 5000 : what === 'text' || k === 'find' ? 1_000_000 : 1000)) return `"${k}" is too long.`;
    if (what === 'path' || what === 'place') {
      // Looking at the rules of the project is fine.
      const bad = badPath(what === 'place' ? (v as string).replace(/^\.github(\/|$)/, '') || 'x' : v);
      if (bad) return `${bad}.`;
    }
    out[k] = v;
  }
  if (name === 'commit' && /[^\P{C}\n\t]/u.test(a.message as string)) return 'The message has characters that cannot be shown.';
  return out;
}

export const plainText = (s: string) => s.replace(/\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '').replace(/\r\n/g, '\n').replace(/[^\P{C}\n\t]/gu, '');
/** How many tests passed, where the program says so in a way we know: Vitest, Jest, Mocha, or Node itself. */
export function countOf(output: string): Checked['count'] {
  const last = (r: RegExp) => [...output.matchAll(r)].at(-1), n = (r: RegExp, s: string) => Number(r.exec(s)?.[1] ?? 0);
  const row = last(/^\s*Tests:?\s+(.*\d+ (?:passed|failed).*)$/gm)?.[1];
  if (row) return { passed: n(/(\d+) passed/, row), failed: n(/(\d+) failed/, row) };
  const pass = last(/^(?:# |ℹ )pass (\d+)$/gm) ?? last(/^\s*(\d+) passing\b/gm), fail = last(/^(?:# |ℹ )fail (\d+)$/gm) ?? last(/^\s*(\d+) failing\b/gm);
  return pass ? { passed: Number(pass[1]), failed: Number(fail?.[1] ?? 0) } : null;
}
/** On Windows our own files may have other line ends. */
const words = (f: string, folder: string) => readFileSync(join(folder, f), 'utf8').replaceAll('\r\n', '\n');
/** Everything that is installed in the workshop: another one is only built when something here changes. */
export function workshopTag(packages: Record<string, Buffer>, build: string[] = [], folder = FOLDER) {
  const hash = createHash('sha256');
  for (const f of ['Dockerfile', 'tools.ts']) hash.update(`${f}\0${words(f, folder)}\0`);
  for (const [f, text] of Object.entries(packages).sort()) hash.update(`${f}\0${text.length}\0`).update(text);
  return `${IMAGE}:${hash.update(JSON.stringify(build)).digest('hex').slice(0, 12)}`;
}

/** No network, no rights, nothing of your computer in it, and nothing stays: the disk is read-only, and what he works on is in memory. */
const CLOSED_OFF = ['--network=none', '--cap-drop=ALL', '--security-opt=no-new-privileges', '--user=1000:1000', '--read-only', '--init', '--rm', '--pull=never', '--log-driver=none', '--label', LABEL, '--hostname=workshop',
  // Docker may be set up to put the address of a proxy, sometimes with a password, into every container.
  ...['HTTP_PROXY', 'HTTPS_PROXY', 'FTP_PROXY', 'ALL_PROXY', 'NO_PROXY'].flatMap((n) => ['-e', `${n}=`, '-e', `${n.toLowerCase()}=`])];
const TOOLS = ['node', '/opt/workshop/tools.ts'];
/**
 * Half of the computer for the checks, so yours stays quick. Given as certain cores and not as a share of all: with a share, programs still see
 * every core, start a helper for each, and these then wait for each other until tests run out of time.
 */
export const coresFor = (all: number) => { const n = Math.min(Number.isInteger(all) && all > 0 ? all : 1, Math.max(2, Math.ceil(all / 2) || 2)); return n > 1 ? `0-${n - 1}` : '0'; };

export class Workshop {
  status: WorkshopState = { state: 'off', detail: '' };
  readonly copy: Copy;
  private set: Settings;
  private opened: Opened | null = null;
  private tag = '';
  private life = new AbortController();
  private halt: AbortController | null = null;
  /** One thing after another: what he does, and opening and closing */
  private line: Promise<unknown> = Promise.resolve();

  constructor(s: Settings) {
    if (![s.author.name, s.author.email].every((t) => /^[^<>\p{C}]{1,200}$/u.test(t))) throw new Error('his name or address for commits is not usable');
    if (s.check && (!s.check.length || !s.check.every((w) => typeof w === 'string' && w))) throw new Error('the command for the checks must be a list of words');
    this.set = s;
    this.copy = new Copy(s);
  }
  /** For `Sources.work` in github.ts */
  get work() { return this.copy.work; }

  private next<T>(what: () => Promise<T>): Promise<T> {
    const mine = this.line.then(what);
    this.line = mine.catch(() => {});
    return mine;
  }
  private async docker(args: string[], how: How = {}): Promise<Ran> {
    return run('docker', args, how).catch((e: NodeJS.ErrnoException) => { throw e.code === 'ENOENT' ? new Problem('Docker is not installed.') : e; });
  }
  private async must(args: string[], how: How = {}): Promise<Ran> {
    const r = await this.docker(args, { signal: this.life.signal, ...how });
    if (r.ended === 'stopped') throw new Problem(CLOSED);
    if (r.code && /is not running|no such container/i.test(r.err)) { this.status = { state: 'off', detail: '' }; this.opened = null; throw new Problem('The workshop is not open any more. What was committed is safe.'); }
    if (r.code && /daemon|docker API|pipe\/docker|cannot connect/i.test(r.err)) throw new Problem('Docker is not running. Start Docker Desktop, then try again.');
    if (args[0] === 'exec' && (r.ended === 'time' || r.code === 137)) throw new Problem('That took too long, so it was stopped. Try something simpler.');
    if (r.ended || r.code) throw new Error(`docker ${args[0]} ${r.ended ? `was ended (${r.ended})` : `failed: ${r.err.trim()}`}`);
    return r;
  }
  /** Ours are known by their label. Also those that a crash left behind. */
  private async sweep() {
    const ids = (await this.docker(['ps', '-aq', '--filter', `label=${LABEL}`])).out.toString().split(/\s+/).filter((s) => /^[0-9a-f]{12,64}$/.test(s));
    if (ids.length) await this.docker(['rm', '-f', ...ids]);
  }

  /** Opens it on one of his branches, each time from nothing. An open one is closed first. */
  open(branch: string): Promise<Opened> {
    // Before anything is closed for it
    const bad = badBranch(branch);
    if (bad) return Promise.reject(new Problem(bad));
    this.life.abort();
    const life = (this.life = new AbortController());
    return this.next(async () => {
      this.opened = null;
      if (life.signal.aborted) throw new Problem(CLOSED);
      try {
        this.opened = await this.build(branch, life.signal);
        this.status = { state: 'ready', detail: '' };
        return this.opened;
      } catch (e) {
        await this.sweep().catch(() => {});
        const shown = life.signal.aborted ? CLOSED : e instanceof Problem ? e.message : `The workshop could not open. ${reason(e)}`;
        if (!(e instanceof Problem) && !life.signal.aborted) console.error('The workshop could not open:', e instanceof Error ? e.message : e);
        // Closed on purpose is not a failure.
        this.status = life.signal.aborted ? { state: 'off', detail: '' } : { state: 'failed', detail: shown };
        throw new Problem(shown);
      }
    });
  }
  private async build(branch: string, signal: AbortSignal): Promise<Opened> {
    this.status = { state: 'starting', detail: 'Getting the newest code' };
    await this.must(['version', '--format', '{{.Server.Version}}']);
    await this.sweep();
    await this.copy.sync(signal);
    const wrong = badBranch(branch, this.copy.main);
    if (wrong) throw new Problem(wrong);
    this.tag = await this.image(signal);
    const { from, start } = await this.copy.begin(branch);
    if (signal.aborted) throw new Problem(CLOSED);
    this.status = { state: 'starting', detail: 'Opening the workshop' };
    await this.must(['run', '-d', '--name', NAME, ...CLOSED_OFF, '--cpus=2', '--memory=2g', '--memory-swap=2g', '--pids-limit=200', '--tmpfs=/work:rw,noexec,nosuid,nodev,size=1g,mode=1777', '--tmpfs=/tmp:rw,noexec,nosuid,nodev,size=64m', this.tag]);
    const temp = mkdtempSync(join(tmpdir(), 'jarjarblink-'));
    try {
      const file = join(temp, 'code.bundle');
      await this.copy.pack(start, file, signal);
      await this.inside(['open', branch], { input: createReadStream(file), ms: LIMITS.git });
    } finally { tidy(temp); }
    return { branch, from, head: start };
  }
  /** Installs the workshop when it is new, or when the packages of the main branch have changed. */
  private async image(signal: AbortSignal): Promise<string> {
    const packages: Record<string, Buffer> = {};
    for (const f of ['package.json', 'package-lock.json']) { const text = await this.copy.file(f); if (text) packages[f] = text; }
    const tag = workshopTag(packages, this.set.build);
    if (!(await this.docker(['image', 'inspect', '--format', '{{.Id}}', tag])).code) return tag;
    const old = (await this.must(['image', 'ls', '--format', '{{.Repository}}:{{.Tag}}', IMAGE])).out.toString().split(/\s+/).filter((t) => t.startsWith(`${IMAGE}:`));
    const what = old.length ? 'Updating the workshop' : 'Setting up the workshop, only this once';
    this.status = { state: 'preparing', detail: `${what}. This takes a few minutes.` };
    const temp = mkdtempSync(join(tmpdir(), 'jarjarblink-'));
    try {
      for (const f of ['Dockerfile', 'tools.ts']) writeFileSync(join(temp, f), words(f, FOLDER));
      mkdirSync(join(temp, 'packages'));
      for (const [f, text] of Object.entries(packages)) writeFileSync(join(temp, 'packages', f), text);
      let last = '';
      const r = await this.docker(['build', '--progress=plain', ...(this.set.build ?? []), '-t', tag, temp], { signal, ms: LIMITS.build, most: 100 * MB, heard: (d) => {
        last = (last + d.toString()).slice(-3000);
        const step = [...last.matchAll(/\[\s*(\d+)\/(\d+)\]/g)].pop();
        if (step) this.status = { state: 'preparing', detail: `${what}: step ${step[1]} of ${step[2]}` };
      } });
      if (r.ended === 'stopped') throw new Problem(CLOSED);
      if (r.code || r.ended) throw new Error(`docker build stopped:\n${last}`);
    } finally { tidy(temp); }
    // Each is large, and only the newest is of any use.
    if (old.length) await this.docker(['image', 'rm', ...old]);
    return tag;
  }
  /** One call of his tools. The time limit is inside too, because ending "docker exec" leaves its program running. */
  private async inside(args: string[], how: How = {}): Promise<Ran> {
    const ms = how.ms ?? LIMITS.action;
    return this.must(['exec', '-i', NAME, 'timeout', '-s', 'KILL', String(ms / 1000), ...TOOLS, ...args], { ...how, ms: ms + 5000 });
  }

  /** Does one thing. What he may not do, or what does not work, comes back as text for him, never as an error. */
  act(asked: unknown): Promise<Did> {
    const a = readAction(asked);
    if (typeof a === 'string') return Promise.resolve({ ok: false, text: a });
    const { life } = this;
    return this.next(async () => {
      if (!this.opened || life !== this.life || life.signal.aborted) return { ok: false, text: 'The workshop is not open.' };
      try {
        if (a.action === 'test') return await this.test(life.signal);
        if (a.action === 'commit') a.author = this.set.author;
        const did = JSON.parse((await this.inside(['act'], { input: JSON.stringify(a), most: MB })).out.toString()) as { ok?: unknown; text?: unknown };
        if (typeof did.text !== 'string') throw new Error('his tools gave no answer');
        if (a.action !== 'commit' || did.ok !== true) return { ok: did.ok === true, text: did.text };
        // Taken out at once, so nothing is lost when the workshop closes. The number counts only as our own git has it.
        const head = await this.bring().catch((e: unknown) => { throw e instanceof Problem ? new Problem(`Committed, but it could not leave the workshop. ${e.message}`) : e; });
        return { ok: true, text: did.text, commit: head };
      } catch (e) {
        if (e instanceof Problem) return { ok: false, text: e.message };
        console.error('The workshop:', e instanceof Error ? e.message : e);
        return { ok: false, text: `That did not work. ${reason(e)}` };
      }
    });
  }
  private async bring(): Promise<string> {
    const { out } = await this.inside(['bundle', this.opened!.branch], { most: LIMITS.bundle, ms: LIMITS.git });
    return this.copy.take(this.opened!.branch, out);
  }

  /** Runs the checks in a container of their own, with a fresh copy of the code: whatever they do, his work, his tools and git stay as they are. */
  private async test(life: AbortSignal): Promise<Did> {
    const { commit, packages } = JSON.parse((await this.inside(['state'])).out.toString()) as { commit: string | null; packages: string[] };
    const code = (await this.inside(['pack'], { most: LIMITS.files })).out;
    const command = this.set.check ?? ['npm', 'run', 'check'], minutes = this.set.minutes ?? LIMITS.minutes, halt = (this.halt = new AbortController()), began = Date.now();
    this.status = { state: 'testing', detail: 'Running the checks of the project' };
    const cores = coresFor(Number((await this.must(['info', '--format', '{{.NCPU}}'])).out.toString()));
    let end = '';
    const letters = new TextDecoder();
    try {
      const r = await this.docker(['run', '-i', '--name', CHECKS, ...CLOSED_OFF, `--cpuset-cpus=${cores}`, '--memory=4g', '--memory-swap=4g', '--pids-limit=1000', '--tmpfs=/check:rw,exec,nosuid,nodev,size=2g,mode=1777', '--tmpfs=/tmp:rw,exec,nosuid,nodev,size=1g,mode=1777', '-w', '/check', '-e', 'CI=1', '-e', 'NO_COLOR=1', this.tag,
        'timeout', '-s', 'KILL', String(Math.ceil(minutes * 60) + 10), ...TOOLS, 'check', ...command], { input: code, ms: minutes * 60_000, most: LIMITS.output, signal: AbortSignal.any([life, halt.signal]), heard: (d) => { const t = plainText(letters.decode(d, { stream: true })); end = (end + t).slice(-60_000); this.set.heard?.(t); } });
      if (life.aborted) throw new Problem(CLOSED);
      if (r.code === 125) throw new Error(`the checks could not start: ${r.err.trim()}`);
      const outcome = r.ended ? 'stopped' : r.code ? 'failed' : 'passed', seconds = Math.round((Date.now() - began) / 1000);
      const why = { time: `it was not done after ${minutes} minutes`, size: 'it wrote far too much', stopped: 'somebody stopped it' }[r.ended ?? 'time'];
      const output = end.trim().slice(-5000), checked: Checked = { outcome, commit, seconds, count: countOf(end), why: r.ended ? why : r.code === 137 ? 'it was killed, perhaps because it needed too much memory' : r.code ? `it ended with ${r.code}` : '', packages, output };
      const { count } = checked;
      return { ok: outcome === 'passed', checked, text: [
        `${command.join(' ')}: ${outcome} after ${seconds} s${checked.why ? `, because ${checked.why}` : ''}${count ? `. Tests: ${count.passed} passed, ${count.failed} failed` : ''}.`,
        commit ? `This was commit ${commit.slice(0, 7)}.` : 'There are changes without a commit, so this result belongs to no commit yet: commit, then test again.',
        ...(packages.length ? [`${packages.join(' and ')} ${packages.length > 1 ? 'are' : 'is'} not the same as on the main branch. New packages are not installed here, so only GitHub's checks can tell whether it works.`] : []),
        ...(output ? [`The end of the output:\n${outcome === 'passed' ? output.slice(-500) : output}`] : []),
      ].join('\n') };
    } finally {
      this.halt = null;
      await this.docker(['rm', '-f', CHECKS]).catch(() => {});
      if (this.status.state === 'testing') this.status = { state: 'ready', detail: '' };
    }
  }
  /** Ends the checks that are running. The workshop stays open. */
  stop() { this.halt?.abort(); }

  /** Closes it, whatever it is doing. What was committed is kept on this computer, the rest is gone. */
  close(): Promise<void> {
    this.life.abort();
    const { life } = this;
    return this.next(async () => {
      await this.sweep().catch((e: unknown) => { if (!(e instanceof Problem)) throw e; });
      if (life === this.life) { this.opened = null; this.status = { state: 'off', detail: '' }; }
    });
  }
}
