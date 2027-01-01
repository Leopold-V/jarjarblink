import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * His tools, inside the workshop. The server starts this program once for each action, with the action as JSON on stdin and a time limit around it.
 * Code of the repository never runs here: its checks run in a second container. So nothing he writes can change these tools, or git.
 */
export type Place = { tree: string; git: string; deps: string };
export type Ask = { action: string; path?: string; to?: string | number; from?: number; text?: string; find?: string; with?: string; all?: boolean; regex?: boolean; exact?: boolean; message?: string; author?: { name: string; email: string } };
export type Answer = { ok: boolean; text: string; commit?: string };

const HERE: Place = { tree: '/work/tree', git: '/work/git', deps: '/deps' };
/** What he reads in one go, in characters */
const MUCH = 12_000;
const LARGEST = 1_000_000;
class No extends Error {}

const run = (at: Place, args: string[], more: { input?: string; env?: Record<string, string> } = {}) => execFileSync('git', ['-c', 'core.hooksPath=/nowhere', '-c', 'core.fsmonitor=false', '-c', 'core.quotePath=false', '-c', 'gc.auto=0', ...args], {
  cwd: at.tree, input: more.input ?? '', maxBuffer: 1 << 28, stdio: ['pipe', 'pipe', 'pipe'],
  // No settings from anywhere else, and a name such as "*.ts" is only a name.
  env: { PATH: process.env.PATH, HOME: '/nowhere', LC_ALL: 'C.UTF-8', GIT_DIR: at.git, GIT_WORK_TREE: at.tree, GIT_CONFIG_NOSYSTEM: '1', GIT_ATTR_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0', GIT_LITERAL_PATHSPECS: '1', ...more.env },
}).toString();
const line = (at: Place, ...args: string[]) => run(at, args).trim();
const START = 'refs/given/from';

const clip = (s: string, most = 400) => (s.length > most ? `${s.slice(0, most)}… (${s.length - most} more characters in this line)` : s);
const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : what.endsWith('ch') ? 'es' : 's'}`;
/** As many lines as he can read at once, and how to get the rest. */
function page(lines: string[], from = 1, what = 'lines'): string {
  if (!lines.length) return '';
  if (from > lines.length) return `There are only ${lines.length} ${what}.`;
  let end = from - 1, size = 0;
  while (end < lines.length && (size += clip(lines[end]!).length + 1) <= MUCH) end++;
  const shown = lines.slice(from - 1, end).map((l) => clip(l)).join('\n');
  return end < lines.length || from > 1 ? `${shown}\n(${what} ${from} to ${end} of ${lines.length}${end < lines.length ? `. For the rest: "from": ${end + 1}` : ''})` : shown;
}

/** Where a path of the repository really is. Links are never followed, so nothing leads out of it. */
export function inside(at: Place, path: string): string {
  const parts = path.split('/');
  if (!path || parts.some((p) => !p || p === '.' || p === '..' || /[\\:\0]/.test(p))) throw new No(`"${path}" is not a plain path inside the repository`);
  if (parts.some((p) => p.toLowerCase() === '.git')) throw new No('.git cannot be used');
  let to = at.tree;
  parts.forEach((p, i) => {
    to = join(to, p);
    if (i === parts.length - 1) return;
    const s = lstatSync(to, { throwIfNoEntry: false });
    if (s?.isSymbolicLink()) throw new No(`"${parts.slice(0, i + 1).join('/')}" is a link, and links are not followed`);
    if (s && !s.isDirectory()) throw new No(`"${parts.slice(0, i + 1).join('/')}" is a file, not a folder`);
  });
  return to;
}
function change(at: Place, path: string) {
  const to = inside(at, path);
  if (path.toLowerCase().split('/').includes('.github')) throw new No('.github cannot be changed: workflows and rules of the project are for your colleague');
  return to;
}
const stat = (file: string) => lstatSync(file, { throwIfNoEntry: false });
/** The text of a file, exactly as it is: one that would not survive being written back is refused. */
function textOf(at: Place, path: string): string {
  const file = inside(at, path), s = stat(file);
  if (!s) {
    const name = basename(path).toLowerCase(), like = list(at).filter((f) => basename(f).toLowerCase() === name).slice(0, 5);
    throw new No(`There is no file "${path}".${like.length ? ` Did you mean ${like.join(' or ')}?` : ''}`);
  }
  if (s.isSymbolicLink()) throw new No(`"${path}" is a link, and links are not followed`);
  if (!s.isFile()) throw new No(`"${path}" is a folder. "files" shows what is in it`);
  if (s.size > LARGEST) throw new No(`"${path}" is too large to read here (${Math.round(s.size / 1000)} KB)`);
  const raw = readFileSync(file), text = raw.toString('utf8');
  if (raw.includes(0) || !Buffer.from(text).equals(raw)) throw new No(`"${path}" is not a text file`);
  return text;
}
const linesOf = (text: string) => { const l = text.split(/\r?\n/); if (l.length > 1 && l.at(-1) === '') l.pop(); return l; };
/** Every file of the repository and his new ones, without what git ignores. */
function list(at: Place): string[] {
  const all = run(at, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']).split('\0').filter(Boolean);
  return [...new Set(all)].filter((f) => stat(join(at.tree, f))).sort();
}
/** A folder, a file, or a pattern: * stands for anything in one name, ** also for folders. Without a slash it counts in every folder. */
export function matcher(pattern?: string): (path: string) => boolean {
  if (!pattern) return () => true;
  if (!/[*?]/.test(pattern)) return (p) => p === pattern || p.startsWith(`${pattern}/`);
  const source = pattern.replace(/\*{2,}\/?|[*?]|[^*?]+/g, (t) => (t === '*' ? '[^/]*' : t === '?' ? '[^/]' : t[0] === '*' ? (t.endsWith('/') ? '(?:.*/)?' : '.*') : t.replace(/[.+^${}()|[\]\\]/g, '\\$&')));
  const r = new RegExp(`^${pattern.includes('/') ? '' : '(?:.*/)?'}${source}$`, 'i');
  return (p) => r.test(p);
}

function files(at: Place, a: Ask): string {
  const all = list(at), fits = matcher(a.path), found = all.filter(fits);
  if (!found.length) return `No files match "${a.path}".`;
  if (a.path && (/[*?]/.test(a.path) || found.length === 1 || found[0] === a.path)) return page(found, a.from, 'files');
  // One folder at a time, with how much is in those below
  const start = a.path ? a.path.length + 1 : 0, rows = new Map<string, number>();
  for (const f of found) { const rest = f.slice(start), cut = rest.indexOf('/'); rows.set(cut < 0 ? rest : rest.slice(0, cut + 1), (rows.get(rest.slice(0, cut + 1)) ?? 0) + 1); }
  return `${a.path ? `${a.path}/` : 'The repository'}: ${count(found.length, 'file')}\n${page([...rows].map(([n, c]) => (n.endsWith('/') ? `${n} (${count(c, 'file')})` : n)), a.from, 'entries')}`;
}

function search(at: Place, a: Ask): string {
  const words = a.text!;
  let r: RegExp;
  try { r = new RegExp(a.regex ? words : words.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&'), a.exact ? '' : 'i'); } catch (e) { throw new No(`This pattern does not work: ${(e as Error).message}`); }
  const found: string[] = [], fits = matcher(a.path);
  let inFiles = 0;
  for (const f of list(at).filter(fits)) {
    const full = join(at.tree, f), s = stat(full);
    if (!s?.isFile() || s.size > LARGEST) continue;
    const raw = readFileSync(full);
    if (raw.includes(0)) continue;
    const before = found.length;
    linesOf(raw.toString('utf8')).forEach((l, i) => {
      const m = r.exec(l);
      if (!m) return;
      const left = Math.max(0, m.index - 80);
      found.push(`${f}:${i + 1}: ${left ? '…' : ''}${l.slice(left, left + 240).trim()}${l.length > left + 240 ? '…' : ''}`);
    });
    if (found.length > before) inFiles++;
  }
  return found.length ? `${count(found.length, 'line')} in ${count(inFiles, 'file')}\n${page(found, a.from, 'results')}` : `Nothing found for ${a.regex ? 'the pattern ' : ''}"${words}"${a.path ? ` in ${a.path}` : ''}.`;
}

const numbered = (lines: string[], from: number, to: number) => lines.slice(from - 1, to).map((l, i) => `${String(from + i).padStart(5)}  ${clip(l, 2000)}`);
function read(at: Place, a: Ask): string {
  const text = textOf(at, a.path!), lines = linesOf(text), from = a.from ?? 1, last = Math.min(typeof a.to === 'number' ? a.to : lines.length, lines.length);
  if (!text) return `${a.path} is empty.`;
  if (from > lines.length) return `${a.path} has only ${count(lines.length, 'line')}.`;
  if (last < from) throw new No('"to" is before "from"');
  const shown: string[] = [];
  let size = 0;
  for (const l of numbered(lines, from, last)) { if (shown.length && (size += l.length + 1) > MUCH * 2) break; shown.push(l); }
  const end = from + shown.length - 1;
  return `${a.path}, lines ${from} to ${end} of ${lines.length}${end < last ? `. For the rest: "from": ${end + 1}` : ''}\n${shown.join('\n')}`;
}

/** The place that comes closest to what he was looking for, to see what is different. */
function nearest(text: string, find: string): string {
  const flat = (l: string) => l.trim().replace(/\s+/g, ' '), lines = linesOf(text), want = linesOf(find).map(flat), key = want.findIndex((w) => w.length > 2);
  if (key < 0) return '';
  const words = new Set(want[key]!.split(/[^\p{L}\d]+/u).filter((w) => w.length > 2));
  let best = { at: -1, score: 0 };
  lines.forEach((l, i) => {
    const start = i - key;
    let score = 0;
    want.forEach((w, j) => { if (w.length > 2 && flat(lines[start + j] ?? '') === w) score += 10; });
    if (!score && words.size) score = [...new Set(l.split(/[^\p{L}\d]+/u))].filter((w) => words.has(w)).length / words.size * 9;
    if (score > best.score) best = { at: Math.max(0, start), score };
  });
  if (best.score < 3) return ' Nothing in this file looks like it.';
  const from = Math.max(1, best.at - 1), same = want.every((w, j) => flat(lines[best.at + j] ?? '') === w);
  return `${same ? ' Only spaces or line breaks are different.' : ''} The nearest place:\n${numbered(lines, from, best.at + Math.min(want.length, 30) + 2).join('\n')}`;
}
function replace(at: Place, a: Ask): string {
  const file = change(at, a.path!), text = textOf(at, a.path!);
  let find = a.find!, put = a.with!;
  // He writes plain line breaks. A file with the line breaks of Windows keeps its own.
  if (!text.includes(find) && text.includes('\r\n')) [find, put] = [find, put].map((t) => t.replace(/\r?\n/g, '\r\n')) as [string, string];
  const pieces = text.split(find), n = pieces.length - 1;
  if (!n) throw new No(`This text is not in ${a.path}.${nearest(text, a.find!)}`);
  const lineAt = (i: number) => pieces.slice(0, i + 1).join(find).split('\n').length;
  if (n > 1 && !a.all) throw new No(`This text is ${n} times in ${a.path} (lines ${Array.from({ length: Math.min(n, 10) }, (_, i) => lineAt(i)).join(', ')}${n > 10 ? '…' : ''}). Give more of the text around it, or "all": true.`);
  const now = pieces.join(put);
  if (now === text) throw new No('That would change nothing');
  if (now.length > LARGEST) throw new No('The file would be too large');
  writeFileSync(file, now);
  const first = lineAt(0);
  return `${a.path}: ${n === 1 ? 'replaced' : `replaced ${n} times, the first`} at line ${first}. Now:\n${page(numbered(linesOf(now), Math.max(1, first - 2), first + put.split('\n').length + 1))}`;
}

/** A new name must be free, also for a computer that ignores capitals, and git must take it. */
function free(at: Place, path: string): string {
  const file = change(at, path), low = path.toLowerCase();
  if (stat(file)) throw new No(`"${path}" already exists, and nothing is replaced. "replace" changes it`);
  const twin = list(at).find((f) => f.toLowerCase() === low);
  if (twin) throw new No(`"${twin}" has the same name except for capitals`);
  const r = spawnSync('git', ['check-ignore', '-q', '--no-index', '--', path], { cwd: at.tree, env: { PATH: process.env.PATH, HOME: '/nowhere', GIT_DIR: at.git, GIT_WORK_TREE: at.tree, GIT_CONFIG_NOSYSTEM: '1' } });
  if (r.status !== 1) throw new No(`"${path}" is ignored by git (.gitignore), so it would never be part of the work`);
  mkdirSync(dirname(file), { recursive: true });
  return file;
}
/** Git knows no empty folders, and one left behind would stand in the way of a file with its name. */
function tidy(at: Place, file: string) {
  for (let d = dirname(file); d.length > at.tree.length && !readdirSync(d).length; d = dirname(d)) rmdirSync(d);
}
function take(at: Place, path: string) {
  const file = change(at, path), s = stat(file);
  if (!s) throw new No(`There is no file "${path}"`);
  if (s.isDirectory()) throw new No(`"${path}" is a folder: only one file at a time`);
  return file;
}

/** All of his changes, as git will see them, compared with the main branch at the point where the work left it. */
function differences(at: Place, a: Ask): string {
  run(at, ['add', '-A']);
  const where = a.path ? ['--', a.path] : [], base = ['diff', '--cached', '--no-ext-diff', '--no-color', '-M'];
  const names = line(at, ...base, '--stat=120', START, ...where);
  return names ? `${names}\n\n${page(linesOf(run(at, [...base, START, ...where])), a.from)}` : `Nothing is changed${a.path ? ` in ${a.path}` : ''}.`;
}
function undo(at: Place, path: string): string {
  const file = change(at, path), entry = run(at, ['ls-tree', '-z', START, '--', path]), was = /^1[02]/.test(entry);
  if (stat(file) ? stat(file)!.isDirectory() : entry && !was) throw new No(`"${path}" is a folder: only one file at a time`);
  if (!was && !stat(file)) throw new No(`There is no file "${path}", and there was none before`);
  if (was) { run(at, ['checkout', '-q', START, '--', path]); return `${path} is as it was on the main branch.`; }
  unlinkSync(file);
  tidy(at, file);
  return `${path} was new, so it is gone. If you moved it here, undo its old name too.`;
}
function commit(at: Place, a: Ask): Answer {
  run(at, ['add', '-A']);
  const tree = line(at, 'write-tree'), head = line(at, 'rev-parse', 'HEAD');
  if (tree === line(at, 'rev-parse', 'HEAD^{tree}')) throw new No('There is nothing to commit: no file is different from the last commit');
  const { name, email } = a.author!;
  const made = run(at, ['commit-tree', tree, '-p', head, '-F', '-'], { input: `${a.message!.trim()}\n`, env: { GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: email } }).trim();
  run(at, ['update-ref', 'HEAD', made, head]);
  return { ok: true, commit: made, text: `Committed ${made.slice(0, 7)}:${run(at, ['diff-tree', '-r', '-M', '--no-commit-id', '--stat=120', made]).trimEnd().replace(/^/, '\n')}` };
}

/** Which version the checks are about to see, and the package files that are not the ones installed here. */
export function state(at: Place): { commit: string | null; packages: string[] } {
  run(at, ['add', '-A']);
  const same = line(at, 'write-tree') === line(at, 'rev-parse', 'HEAD^{tree}'), at2 = (f: string) => (existsSync(f) && stat(f)!.isFile() ? readFileSync(f, 'utf8') : '');
  return { commit: same ? line(at, 'rev-parse', 'HEAD') : null, packages: ['package.json', 'package-lock.json'].filter((f) => at2(join(at.tree, f)) !== at2(join(at.deps, f))) };
}

/** Takes the code from a bundle. main: the main branch. start: where he goes on from. */
export function open(at: Place, bundle: string, branch: string) {
  mkdirSync(at.tree, { recursive: true });
  run(at, ['init', '-q', '--template=', '-b', 'none']);
  run(at, ['fetch', '-q', '--no-tags', bundle, 'refs/github/main:refs/given/main', 'refs/open/start:refs/given/start']);
  run(at, ['update-ref', START, line(at, 'merge-base', 'refs/given/main', 'refs/given/start')]);
  run(at, ['update-ref', `refs/heads/${branch}`, 'refs/given/start']);
  run(at, ['symbolic-ref', 'HEAD', `refs/heads/${branch}`]);
  run(at, ['read-tree', '-u', '--reset', 'HEAD']);
}

export function act(at: Place, a: Ask): Answer {
  try {
    const say = (text: string): Answer => ({ ok: true, text });
    switch (a.action) {
      case 'files': return say(files(at, a));
      case 'search': return say(search(at, a));
      case 'read': return say(read(at, a));
      case 'replace': return say(replace(at, a));
      case 'create': {
        writeFileSync(free(at, a.path!), a.text!, { flag: 'wx', mode: 0o644 });
        return say(`Created ${a.path} (${count(linesOf(a.text!).length, 'line')}).`);
      }
      case 'remove': { const file = take(at, a.path!); unlinkSync(file); tidy(at, file); return say(`Removed ${a.path}.`); }
      case 'move': {
        const from = take(at, a.path!);
        renameSync(from, free(at, String(a.to)));
        tidy(at, from);
        return say(`Moved ${a.path} to ${a.to}. Look with "search" for places that still use the old name.`);
      }
      case 'undo': return say(undo(at, a.path!));
      case 'diff': return say(differences(at, a));
      case 'commit': return commit(at, a);
      default: throw new No(`There is no action "${a.action}"`);
    }
  } catch (e) {
    if (e instanceof No) return { ok: false, text: e.message };
    throw e;
  }
}

/**
 * All that comes in. Never with readFileSync(0), and never by handing stdin on to another program: depending on how Docker makes the pipe,
 * reading from it fails with EAGAIN when the next piece is a moment late, instead of waiting.
 */
async function given(): Promise<Buffer> {
  const all: Buffer[] = [];
  for await (const piece of process.stdin) all.push(piece as Buffer);
  return Buffer.concat(all);
}
/** What another program makes, passed on by this one for the same reason. */
function pass(r: { status: number | null; stdout: Buffer; stderr: Buffer }) {
  process.stderr.write(r.stderr);
  if (r.status !== 0) process.exitCode = r.status ?? 1; else process.stdout.write(r.stdout);
}

/** In the second container: lays out the code that comes in on stdin, with the packages beside it, and runs the checks. */
async function check(command: string[]) {
  const to = '/check';
  if (spawnSync('tar', ['-xf', '-', '-C', to], { input: await given(), stdio: ['pipe', 'inherit', 'inherit'] }).status !== 0) process.exit(125);
  const own = join(to, 'node_modules');
  if (!existsSync(own)) {
    // Links, because the packages themselves are read-only and some programs keep notes in this folder.
    mkdirSync(own);
    for (const f of readdirSync('/deps/node_modules')) symlinkSync(join('/deps/node_modules', f), join(own, f));
  }
  const p = spawn(command[0]!, command.slice(1), { cwd: to, stdio: ['ignore', 'inherit', 'inherit'] });
  p.on('error', (e) => { console.error(e.message); process.exit(127); });
  p.on('exit', (code, signal) => process.exit(code ?? (signal === 'SIGKILL' ? 137 : 1)));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [what, ...rest] = process.argv.slice(2), at = HERE;
  if (what === 'act') process.stdout.write(JSON.stringify(act(at, JSON.parse((await given()).toString('utf8')) as Ask)));
  else if (what === 'state') process.stdout.write(JSON.stringify(state(at)));
  else if (what === 'open') {
    writeFileSync('/work/in.bundle', await given());
    open(at, '/work/in.bundle', rest[0]!);
    unlinkSync('/work/in.bundle');
  } else if (what === 'bundle') {
    // Only what the server does not have yet
    pass(spawnSync('git', ['-c', 'core.hooksPath=/nowhere', 'bundle', 'create', '-q', '--version=2', '-', `refs/heads/${rest[0]}`, '^refs/given/main', '^refs/given/start'], { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28, env: { PATH: process.env.PATH, HOME: '/nowhere', GIT_DIR: at.git } }));
  } else if (what === 'pack') {
    pass(spawnSync('tar', ['-C', at.tree, '--null', '--no-recursion', '-T', '-', '-cf', '-'], { input: run(at, ['ls-files', '-z']), stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 1 << 29 }));
  } else if (what === 'check') await check(rest);
  else process.exit(2);
}
