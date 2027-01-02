import { execFileSync } from 'node:child_process';
import { appendFileSync, chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, expect, test, vi } from 'vitest';
import { broker, repository, setup, type Remote } from '../server/github.ts';
import { bundleHead, Copy, coresFor, countOf, parseCommit, parseRaw, readAction, reason, run, Workshop, workshopTag } from '../server/workshop.ts';
import { act, matcher, open, state, type Ask, type Place } from '../workshop/tools.ts';

// Each test starts git many times, which is slow on Windows.
vi.setConfig({ testTimeout: 30_000 });
const made: string[] = [], temp = () => { const t = mkdtempSync(join(tmpdir(), 'jjb-workshop-')); made.push(t); return t; };
afterAll(() => { for (const t of made) rmSync(t, { recursive: true, force: true }); });
const me = { name: 'Jarjarblink', email: '77+jarjarblink[bot]@users.noreply.github.com' }, leo = { name: 'Leo', email: 'leo@example.com' };
const BRANCH = 'jarjarblink/readme-checks', app = repository('leo/app');
/** Git as somebody else uses it: on GitHub's side, or wherever his work comes from */
const git = (cwd: string, args: string[], who = me, input = '') => execFileSync('git', ['-c', 'protocol.file.allow=always', ...args], { cwd, input, stdio: ['pipe', 'pipe', 'pipe'], env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: cwd, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: who.name, GIT_AUTHOR_EMAIL: who.email, GIT_COMMITTER_NAME: who.name, GIT_COMMITTER_EMAIL: who.email } }).toString().trim();
const write = (folder: string, files: Record<string, string | Buffer>) => { for (const [f, text] of Object.entries(files)) { mkdirSync(dirname(join(folder, f)), { recursive: true }); writeFileSync(join(folder, f), text); } };
const save = (folder: string, files: Record<string, string | Buffer>, message = 'x', who = me) => { write(folder, files); git(folder, ['add', '-A']); git(folder, ['commit', '-q', '-m', message], who); return git(folder, ['rev-parse', 'HEAD']); };

/** A folder that plays GitHub, our copy of it, and a place where his work is made. */
async function world(files: Record<string, string | Buffer> = {}) {
  const hub = temp(), his = temp(), folder = temp();
  git(hub, ['init', '-q', '-b', 'main']);
  const base = save(hub, { 'README.md': '# App\n\nOne.\nTwo.\nThree.\n', 'src/main.ts': 'export const a = 1;\nexport const b = 2;\n', 'package.json': '{}', ...files }, 'First', leo);
  const copy = new Copy({ repository: app, url: hub, folder });
  await copy.sync();
  git(his, ['clone', '-q', hub, '.']);
  git(his, ['checkout', '-q', '-b', BRANCH]);
  const bundle = (...refs: string[]) => execFileSync('git', ['bundle', 'create', '-q', '--version=2', '-', ...(refs.length ? refs : [`refs/heads/${BRANCH}`, '^refs/remotes/origin/main'])], { cwd: his, stdio: ['ignore', 'pipe', 'ignore'], env: { PATH: process.env.PATH } });
  const remote: Remote = { repository: 'leo/app', defaultBranch: 'main', base, branch: null };
  const who = setup({ repository: 'leo/app', bot: { id: 77, login: 'jarjarblink[bot]' }, owner: { id: 5, login: 'leo' } });
  const rules = broker(who, { remote: async () => remote, work: copy.work, pull: async () => { throw new Error(); }, issue: async () => { throw new Error(); } });
  const propose = async () => { const r = await rules.his.propose({ kind: 'change', branch: BRANCH, title: 'Explain the checks', text: 'One sentence.' }); return r.ok ? r.card : r.why.join('; '); };
  return { hub, his, folder, base, copy, bundle, remote, propose, work: () => copy.work(app, BRANCH, remote), take: () => copy.take(BRANCH, bundle()) };
}
const quiet = () => vi.spyOn(console, 'error').mockImplementation(() => {});

test('his work comes out, and the real rules accept it', async () => {
  const w = await world();
  git(w.his, ['mv', 'src/main.ts', 'src/start.ts']);
  const head = save(w.his, { 'README.md': '# App\n\nOne.\n2.\nThree.\n', 'docs/é.md': 'Hé\n' }, 'Explain the checks\n\nMore.');
  expect(await w.take()).toBe(head);
  const work = await w.work();
  const changes = [{ path: 'README.md', mode: '100644', oldMode: '100644' }, { path: 'docs/é.md', mode: '100644', oldMode: '000000' }, { path: 'src/start.ts', before: 'src/main.ts', mode: '100644', oldMode: '100644' }];
  expect(work).toMatchObject({ head, from: w.base, onto: true, changes, commits: [{ sha: head, message: 'Explain the checks\n\nMore.', author: me, committer: me, changes }] });
  expect(work.diff).toMatch(/-Two\.\n\+2\.[^]*b\/docs\/é\.md[^]*\+Hé[^]*rename from src\/main\.ts/);
  expect(work.diff).not.toContain('Only in between');
  expect(await w.propose()).toMatchObject({ plan: { head, from: w.base, was: null }, flags: [] });
  // Nothing of it was ever laid out here
  expect(readdirSync(w.copy.folder)).not.toContain('README.md');
});
test('what he goes on from, and what is already on GitHub', async () => {
  const w = await world(), one = save(w.his, { a: '1\n' });
  expect(await w.copy.begin(BRANCH)).toEqual({ from: 'main', start: w.base });
  await w.take();
  expect(await w.copy.begin(BRANCH)).toEqual({ from: 'here', start: one });
  git(w.his, ['push', '-q', 'origin', BRANCH]);
  await w.copy.sync();
  w.remote.branch = one;
  expect(await w.propose()).toMatch(/nothing new/);
  const two = save(w.his, { b: '2\n' });
  await w.take();
  expect(await w.work()).toMatchObject({ head: two, from: w.base, onto: true, changes: [{ path: 'a' }, { path: 'b' }], commits: [{ sha: two, changes: [{ path: 'b' }] }] });
  // Somebody else added something there in the meantime: our copy gets it by itself.
  git(w.hub, ['checkout', '-q', BRANCH]);
  w.remote.branch = save(w.hub, { c: '3\n' }, 'Mine', leo);
  git(w.hub, ['checkout', '-q', 'main']);
  expect((await w.work()).onto).toBe(false);
  expect(await w.propose()).toMatch(/overwrite/);
  expect(await w.copy.begin(BRANCH)).toEqual({ from: 'github', start: w.remote.branch });
  await expect(w.copy.work(app, BRANCH, { ...w.remote, base: 'e'.repeat(40) })).rejects.toThrow(/could not be fetched/);
  await expect(w.copy.work(repository('eve/app'), BRANCH, w.remote)).rejects.toThrow(/another repository/);
  await expect(w.copy.work(app, '--all', w.remote)).rejects.toThrow();
  await expect(w.copy.work(app, 'jarjarblink/never', w.remote)).rejects.toThrow(/no work/);
});
test('a key that is taken out again later is still found', async () => {
  const w = await world(), key = 'ghp' + '_' + 'aB3dE6gH9jK2mN5pQ8sT1vW4yZ7bC0eF3hJ6';
  save(w.his, { 'a.txt': `${key}\n` });
  save(w.his, { 'a.txt': 'nothing\n' });
  await w.take();
  expect((await w.work()).diff).toMatch(/\+nothing[^]*Only in between, in commit [0-9a-f]{7}:[^]*\+ghp/);
  expect(await w.propose()).toMatch(/key or a password/);
});
test('a merge shows what came from neither side', async () => {
  const w = await world();
  save(w.his, { a: '1\n' });
  save(w.hub, { b: '1\n' }, 'Theirs', leo);
  git(w.his, ['fetch', '-q']);
  git(w.his, ['merge', '-q', '--no-commit', '--no-ff', 'origin/main']);
  const head = save(w.his, { a: 'evil\n', '.github/x.yml': 'on: push\n' }, 'Merge');
  await w.copy.sync();
  w.remote.base = git(w.hub, ['rev-parse', 'main']);
  await w.take();
  const { commits, changes, from } = await w.work();
  expect(from).toBe(w.remote.base);
  expect(commits.map((c) => c.changes.map((x) => x.path))).toEqual([['a'], ['.github/x.yml', 'a']]);
  expect(commits.at(-1)!.sha).toBe(head);
  expect(changes.map((c) => c.path)).toEqual(['.github/x.yml', 'a']);
  expect(await w.propose()).toMatch(/\.github/);
});
test('kinds of files: links, other repositories, programs and pictures', async () => {
  const w = await world();
  const blob = git(w.his, ['hash-object', '-w', '--stdin'], me, '/etc/passwd');
  write(w.his, { 'p.png': Buffer.from([1, 0, 2, 3]), 'run.me': 'x\n', '.gitattributes': '*.ts -diff\n*.md filter=evil diff=evil\n', 'src/main.ts': 'changed\n', 'README.md': 'changed\n' });
  git(w.his, ['add', '-A']);
  git(w.his, ['update-index', '--add', '--cacheinfo', `120000,${blob},link`, '--cacheinfo', `160000,${w.base},sub`, '--chmod=+x', 'run.me']);
  git(w.his, ['commit', '-q', '-m', 'x']);
  await w.take();
  const { changes, diff } = await w.work(), mode = (p: string) => changes.find((c) => c.path === p)?.mode;
  expect([mode('link'), mode('sub'), mode('run.me')]).toEqual(['120000', '160000', '100755']);
  expect(diff).toContain('Binary files /dev/null and b/p.png differ');
  // Attributes in the work can't hide a change from you.
  expect(diff).toMatch(/\+changed[^]*\+changed/);
  const why = await w.propose();
  expect(why).toMatch(/"link" is a link/);
  expect(why).toMatch(/"sub" is another repository/);
});
test('only one proper branch comes out of a bundle', async () => {
  quiet();
  const w = await world(), head = save(w.his, { a: '1\n' }), good = w.bundle();
  expect(bundleHead(good, BRANCH).head).toBe(head);
  git(w.his, ['branch', 'other']);
  for (const bad of [w.bundle('refs/heads/main'), w.bundle('refs/heads/other', '^refs/remotes/origin/main'), w.bundle('refs/heads/other', `refs/heads/${BRANCH}`), Buffer.alloc(0), Buffer.from('nonsense'), Buffer.from(good.toString('latin1').replace('v2', 'v3'), 'latin1')]) await expect(w.copy.take(BRANCH, bad)).rejects.toThrow(/not what it should be/);
  await expect(w.copy.take('main', good)).rejects.toThrow(/main branch/);
  await expect(w.copy.take('jarjarblink/../../x', good)).rejects.toThrow();
  const broken = Buffer.from(good);
  broken[broken.length - 30]! ^= 255;
  for (const b of [broken, good.subarray(0, good.length - 25)]) await expect(w.copy.take(BRANCH, b)).rejects.toThrow(/did not pass the check/);
  // It says it ends in something that is not in it.
  await expect(w.copy.take(BRANCH, Buffer.from(good.toString('latin1').replaceAll(head, 'd'.repeat(40)), 'latin1'))).rejects.toThrow(/not complete/);
  expect(await w.copy.at(`refs/workshop/${BRANCH}`)).toBeNull();
  // Built on a version that GitHub never had
  save(w.his, { b: '2\n' });
  await expect(w.copy.take(BRANCH, w.bundle(`refs/heads/${BRANCH}`, `^${head}`))).rejects.toThrow(/did not pass|not complete/);
  expect(await w.take()).toBe(git(w.his, ['rev-parse', 'HEAD']));
});
test('folders and commits that are made to deceive', async () => {
  quiet();
  const w = await world(), blob = git(w.his, ['hash-object', '-w', '--stdin'], me, 'x');
  const point = (commit: string) => git(w.his, ['update-ref', `refs/heads/${BRANCH}`, commit]);
  for (const name of ['.git', '..', '.GIT', 'git~1']) {
    const raw = Buffer.concat([Buffer.from(`100644 ${name}\0`), Buffer.from(blob, 'hex')]), file = join(w.his, '.git', 'raw');
    writeFileSync(file, raw);
    const tree = git(w.his, ['hash-object', '-t', 'tree', '-w', '--literally', file]);
    point(git(w.his, ['commit-tree', tree, '-p', w.base, '-m', 'x']));
    await expect(w.take(), name).rejects.toThrow(/did not pass the check/);
  }
  const tree = git(w.his, ['rev-parse', `${w.base}^{tree}`]), who = `Jarjarblink <${me.email}> 1798761600 +0000`;
  for (const more of [`note hidden words`, `gpgsig x`]) {
    point(git(w.his, ['hash-object', '-t', 'commit', '-w', '--stdin'], me, `tree ${tree}\nparent ${w.base}\nauthor ${who}\ncommitter ${who}\n${more}\n\nx\n`));
    await w.take();
    await expect(w.work()).rejects.toThrow(/hidden/);
    expect(await w.propose()).toMatch(/could not be checked/);
  }
  expect(() => parseCommit(`tree ${tree}\nauthor A <a> <b> 1 +0000\ncommitter ${who}\n\nx`)).toThrow();
  expect(() => parseCommit(`tree ${tree}\nauthor ${who}\ncommitter ${who}\n\nx\0y`)).toThrow();
  point(w.base);
  git(w.his, ['reset', '-q', '--hard']);
  save(w.his, { a: '1\n' }, 'x', leo);
  await w.take();
  expect(await w.propose()).toMatch(/name of somebody else/);
});
test('too large is refused, and leaves nothing behind', async () => {
  quiet();
  const w = await world(), before = await w.copy.git(['count-objects', '-v']);
  save(w.his, { big: Buffer.alloc(6_000_000, 'a') });
  expect(w.bundle().length).toBeLessThan(100_000);
  await expect(w.take()).rejects.toThrow(/too large: at most 5 MB/);
  expect(await w.copy.git(['count-objects', '-v']).then((t) => /^size-pack: \d+$/m.test(t) && t.includes('count: 0'))).toBe(true);
  expect(before).toContain('count');
  await expect(w.copy.take(BRANCH, Buffer.alloc(51_000_000))).rejects.toThrow(/too large/);
  // Too much to look through is for the rules to say.
  git(w.his, ['reset', '-q', '--hard', w.base]);
  save(w.his, { long: 'a line of text\n'.repeat(300_000) });
  await w.take();
  expect(await w.propose()).toMatch(/too much/);
});
test('git here listens to nobody: no settings, hooks or keys of this computer', async () => {
  quiet();
  const trap = temp(), proof = join(trap, 'proof'), hook = `#!/bin/sh\necho x >> "${proof.replaceAll('\\', '/')}"\n`;
  write(trap, { '.gitconfig': `[core]\n\thooksPath = ${trap.replaceAll('\\', '/')}\n[alias]\n\tx = y\n`, 'reference-transaction': hook, 'post-checkout': hook });
  chmodSync(join(trap, 'reference-transaction'), 0o755);
  vi.stubEnv('HOME', trap); vi.stubEnv('GIT_CONFIG_GLOBAL', join(trap, '.gitconfig')); vi.stubEnv('GIT_DIR', trap); vi.stubEnv('NEBIUS_API_KEY', 'secret');
  try {
    const w = await world();
    save(w.his, { a: '1\n' });
    await w.take();
    // The switch off is real: where git reads these settings, the hook does run.
    expect(existsSync(proof)).toBe(false);
    git(w.hub, ['config', 'core.hooksPath', trap]);
    git(w.hub, ['update-ref', 'refs/heads/z', w.base]);
    if (process.platform !== 'win32') expect(existsSync(proof)).toBe(true);
    rmSync(proof, { force: true });
    // Also when our own copy has hooks and settings in it
    cpSync(join(trap, 'reference-transaction'), join(w.copy.folder, 'hooks', 'reference-transaction'));
    await w.copy.forget(BRANCH);
    await w.copy.sync();
    expect(existsSync(proof)).toBe(false);
    expect(await w.copy.git(['config', '--list'])).not.toMatch(/alias/);
    const other = new Copy({ repository: app, folder: temp(), url: 'ext::sh -c "touch x"' });
    await expect(other.sync()).rejects.toThrow();
  } finally { vi.unstubAllEnvs(); }
});
test('a copy that was cut off in the middle goes on, and a wrong name is said clearly', async () => {
  quiet();
  const w = await world();
  writeFileSync(join(w.copy.folder, 'packed-refs.lock'), '');
  mkdirSync(join(w.copy.folder, 'refs', 'github'), { recursive: true });
  writeFileSync(join(w.copy.folder, 'refs', 'github', 'main.lock'), '');
  const next = save(w.hub, { z: '1\n' }, 'Next', leo), again = new Copy({ repository: app, url: w.hub, folder: w.folder });
  await again.sync();
  expect(await again.at('refs/github/main')).toBe(next);
  await expect(new Copy({ repository: app, url: join(w.hub, 'nothing'), folder: temp() }).sync()).rejects.toThrow('leo/app could not be opened. It must be a public repository');
  const empty = temp();
  git(empty, ['init', '-q', '--bare', '-b', 'main']);
  await expect(new Copy({ repository: app, url: empty, folder: temp() }).sync()).rejects.toThrow(/no main branch/);
  vi.stubEnv('PATH', temp()); vi.stubEnv('Path', process.env.PATH);
  try { await expect(new Copy({ repository: app, url: w.hub, folder: temp() }).sync()).rejects.toThrow(/Git is not installed/); } finally { vi.unstubAllEnvs(); }
});
test('what git says about files', () => {
  const a = 'a'.repeat(40), z = '0'.repeat(40);
  expect(parseRaw(`:100644 100755 ${a} ${a} M\0x\0:100644 100644 ${a} ${a} R090\0old\0new\0:100644 000000 ${a} ${z} D\0gone\0`)).toEqual([{ path: 'x', mode: '100755', oldMode: '100644' }, { path: 'new', before: 'old', mode: '100644', oldMode: '100644' }, { path: 'gone', mode: '000000', oldMode: '100644' }]);
  expect(parseRaw(`::100644 160000 100644 ${a} ${a} ${a} MM\0x\0`)).toEqual([{ path: 'x', mode: '100644', oldMode: '160000' }]);
  expect(() => parseRaw('nonsense\0x\0')).toThrow();
});
test('a program that never ends, says too much or leaves something running comes back all the same', async () => {
  const node = (code: string, how = {}) => run(process.execPath, ['-e', code], how);
  expect(await node('setInterval(()=>{},1e3)', { ms: 300 })).toMatchObject({ ended: 'time' });
  expect(await node('const f=()=>process.stdout.write("x".repeat(1e5),f);f()', { most: 1e6 })).toMatchObject({ ended: 'size' });
  const c = new AbortController(), r = node('setInterval(()=>{},1e3)', { signal: c.signal });
  setTimeout(() => c.abort(), 200);
  expect((await r).ended).toBe('stopped');
  expect((await node('', { signal: c.signal })).ended).toBe('stopped');
  const left = await node('require("child_process").spawn(process.execPath,["-e","setTimeout(()=>{},9e3)"],{stdio:"inherit"}).unref();process.exit(3)');
  expect(left).toMatchObject({ code: 3, ended: null });
  await expect(run('no-such-program', [])).rejects.toThrow(/ENOENT/);
});

/** His tools, on a folder of this computer */
async function tools(files: Record<string, string | Buffer> = {}) {
  const w = await world(files), root = temp(), at: Place = { tree: join(root, 'tree'), git: join(root, 'git'), deps: temp() };
  writeFileSync(join(at.deps, 'package.json'), '{}');
  await w.copy.pack(w.base, join(root, 'in'));
  open(at, join(root, 'in'), BRANCH);
  const say = (a: Ask) => { const r = act(at, a); return `${r.ok ? '' : 'NO '}${r.text}`; };
  return { ...w, at, say, has: (f: string) => existsSync(join(at.tree, f)), text: (f: string) => readFileSync(join(at.tree, f), 'utf8') };
}
test('looking: files, search and read', async () => {
  const { say } = await tools({ 'src/deep/x.test.ts': 'Alpha\nbeta (1)\n', 'long.txt': Array.from({ length: 5000 }, (_, i) => `line ${i + 1}`).join('\n'), 'pic.bin': Buffer.from([0, 1, 2]), 'latin.txt': Buffer.from([0x61, 0xe9]), 'empty.txt': '', 'wide.txt': 'x'.repeat(9000) });
  expect(say({ action: 'files' })).toMatch(/^The repository: 9 files\n[^]*src\/ \(2 files\)/);
  expect(say({ action: 'files', path: 'src' })).toBe('src/: 2 files\ndeep/ (1 file)\nmain.ts');
  expect(say({ action: 'files', path: '*.ts' })).toBe('src/deep/x.test.ts\nsrc/main.ts');
  expect(say({ action: 'search', text: 'BETA (1)' })).toBe('1 line in 1 file\nsrc/deep/x.test.ts:2: beta (1)');
  expect(say({ action: 'search', text: 'BETA', exact: true })).toMatch(/Nothing found/);
  expect(say({ action: 'search', text: '^al.ha$', regex: true, path: 'src/**/*.ts' })).toMatch(/x\.test\.ts:1/);
  expect(say({ action: 'search', text: '(', regex: true })).toMatch(/^NO This pattern does not work/);
  const many = say({ action: 'search', text: 'line', path: 'long.txt' });
  expect(many.length).toBeLessThan(13_000);
  const next = Number(/For the rest: "from": (\d+)/.exec(many)![1]);
  expect(say({ action: 'search', text: 'line', path: 'long.txt', from: next })).toContain(`\nlong.txt:${next}: line ${next}\n`);
  expect(say({ action: 'read', path: 'src/main.ts', from: 2 })).toBe('src/main.ts, lines 2 to 2 of 2\n    2  export const b = 2;');
  expect(say({ action: 'read', path: 'long.txt' })).toMatch(/of 5000\. For the rest: "from": \d+/);
  expect(say({ action: 'read', path: 'wide.txt' })).toContain('(7000 more characters in this line)');
  expect(say({ action: 'read', path: 'x.test.ts' })).toBe('NO There is no file "x.test.ts". Did you mean src/deep/x.test.ts?');
  for (const f of ['pic.bin', 'latin.txt']) expect(say({ action: 'read', path: f })).toMatch(/not a text file/);
  expect(say({ action: 'read', path: 'empty.txt' })).toMatch(/is empty/);
  expect([matcher('src/**/*.ts')('src/a.ts'), matcher('a.b')('aXb'), matcher('src')('srcs/x'), matcher('*')('a/b')]).toEqual([true, false, false, true]);
});
test('changing: exact, once, and back again', async () => {
  const t = await tools({ 'win.txt': 'a\r\nb\r\nc\r\n', 'twice.txt': 'x = 1\ny\nx = 1\n', '.gitignore': 'dist\n', 'a/only.txt': '1\n' });
  expect(t.say({ action: 'replace', path: 'README.md', find: 'Two.', with: '$& $1' })).toMatch(/replaced at line 4[^]*4 {2}\$& \$1/);
  expect(t.say({ action: 'replace', path: 'twice.txt', find: 'x = 1', with: 'x = 2' })).toMatch(/^NO .*2 times .*lines 1, 3.*"all": true/);
  expect(t.say({ action: 'replace', path: 'twice.txt', find: 'x = 1', with: 'x = 2', all: true })).toMatch(/2 times/);
  expect(t.text('twice.txt')).toBe('x = 2\ny\nx = 2\n');
  t.say({ action: 'replace', path: 'win.txt', find: 'a\nb', with: 'a\nnew\nb' });
  expect(t.text('win.txt')).toBe('a\r\nnew\r\nb\r\nc\r\n');
  expect(t.say({ action: 'replace', path: 'src/main.ts', find: '  export const a = 1;\n  export const b = 2;', with: '' })).toMatch(/^NO .*Only spaces or line breaks are different.*\n +1 {2}export const a/);
  expect(t.say({ action: 'replace', path: 'src/main.ts', find: 'export const a = 7;', with: '' })).toMatch(/The nearest place:\n +1 {2}export const a = 1;/);
  expect(t.say({ action: 'create', path: 'docs/new.md', text: 'Hi\n' })).toMatch(/Created/);
  expect(t.say({ action: 'create', path: 'docs/new.md', text: 'x' })).toMatch(/^NO .*already exists/);
  expect(t.say({ action: 'create', path: 'readme.MD', text: 'x' })).toMatch(/^NO .*(except for capitals|already exists)/);
  expect(t.say({ action: 'create', path: 'dist/x', text: 'x' })).toMatch(/^NO .*ignored by git/);
  expect(t.say({ action: 'create', path: 'README.md/x', text: 'x' })).toMatch(/is a file, not a folder/);
  expect(t.say({ action: 'move', path: 'a/only.txt', to: 'a2.txt' })).toMatch(/Moved/);
  // No empty folder stays in the way
  expect(t.say({ action: 'create', path: 'a', text: 'now a file\n' })).toMatch(/Created/);
  expect(t.say({ action: 'remove', path: 'src' })).toMatch(/is a folder/);
  const diff = t.say({ action: 'diff' });
  for (const part of ['rename from a/only.txt', '+Hi', '+$& $1', 'docs/new.md']) expect(diff).toContain(part);
  expect(t.say({ action: 'diff', path: 'docs' })).not.toContain('README');
  for (const path of ['README.md', 'twice.txt', 'win.txt', 'docs/new.md', 'a', 'a2.txt', 'a/only.txt']) expect(t.say({ action: 'undo', path }), path).not.toMatch(/^NO/);
  expect(t.say({ action: 'diff' })).toBe('Nothing is changed.');
  expect(t.text('win.txt')).toBe('a\r\nb\r\nc\r\n');
});
test('nothing leads out of the repository', async () => {
  const t = await tools(), outside = temp();
  writeFileSync(join(outside, 'secret'), 'secret');
  symlinkSync(outside, join(t.at.tree, 'out'), 'junction');
  if (process.platform !== 'win32') symlinkSync(join(outside, 'secret'), join(t.at.tree, 'leak'));
  const bad = ['../x', '/etc/passwd', 'a/../../x', 'C:/x', '..\\x', '.git/config', 'src/.git/x', '.GIT/hooks/a', 'out/secret', 'out/new', '', 'a//b', './x', ...(process.platform === 'win32' ? [] : ['leak'])];
  for (const path of bad) for (const a of [{ action: 'read', path }, { action: 'replace', path, find: 'secret', with: 'x' }, { action: 'create', path, text: 'x' }, { action: 'move', path: 'README.md', to: path }, { action: 'undo', path }]) {
    if (path === 'leak' && a.action === 'undo') continue;
    expect(t.say(a), JSON.stringify(a)).toMatch(/^NO /);
  }
  for (const a of [{ action: 'create', path: '.github/workflows/x.yml', text: '' }, { action: 'move', path: 'README.md', to: '.GitHub/x' }, { action: 'remove', path: 'sub/.github/x' }, { action: 'undo', path: '.github/x' }]) expect(t.say(a)).toMatch(/^NO \.github cannot/);
  expect(t.say({ action: 'search', text: 'secret' })).toMatch(/Nothing found/);
  expect(readdirSync(outside)).toEqual(['secret']);
  expect(readFileSync(join(outside, 'secret'), 'utf8')).toBe('secret');
});
test('a commit is made by the program, without hooks, and carries the given name', async () => {
  const t = await tools();
  expect(t.say({ action: 'commit', message: 'x', author: me })).toMatch(/nothing to commit/);
  expect(state(t.at)).toEqual({ commit: t.base, packages: [] });
  t.say({ action: 'create', path: 'package-lock.json', text: '{}' });
  // Settings and filters in the code itself do nothing.
  t.say({ action: 'create', path: '.gitattributes', text: '*.md filter=evil\n' });
  t.say({ action: 'replace', path: 'README.md', find: 'Two.', with: '2.' });
  const proof = join(temp(), 'proof');
  mkdirSync(join(t.at.git, 'hooks'), { recursive: true });
  for (const h of ['pre-commit', 'reference-transaction', 'post-index-change']) writeFileSync(join(t.at.git, 'hooks', h), `#!/bin/sh\ntouch "${proof}"\n`, { mode: 0o755 });
  expect(state(t.at)).toEqual({ commit: null, packages: ['package-lock.json'] });
  const r = act(t.at, { action: 'commit', message: '-F /etc/passwd\n\n# not a comment', author: me });
  expect(r).toMatchObject({ ok: true, commit: expect.stringMatching(/^[0-9a-f]{40}$/) });
  expect(r.text).toMatch(/^Committed [0-9a-f]{7}:\n[^]*README\.md/);
  expect(existsSync(proof)).toBe(false);
  expect(state(t.at).commit).toBe(r.commit);
  const raw = execFileSync('git', [`--git-dir=${t.at.git}`, 'cat-file', 'commit', r.commit!]).toString();
  expect(parseCommit(raw)).toMatchObject({ parents: [t.base], author: me, committer: me, message: '-F /etc/passwd\n\n# not a comment' });
});
test('only the fixed actions, with what belongs to them', () => {
  const ok = (a: object, out: object = a) => expect(readAction(a), JSON.stringify(a)).toEqual(out), no = (a: unknown, why: RegExp) => expect(readAction(a), JSON.stringify(a)).toMatch(why);
  ok({ action: 'files' }); ok({ action: 'files', path: './src/' }, { action: 'files', path: 'src' }); ok({ action: 'files', path: '.' }, { action: 'files' });
  ok({ action: 'search', text: 'a', path: '*.ts', regex: true }); ok({ action: 'read', path: '.github/workflows/ci.yml', from: 3 }); ok({ action: 'test' }); ok({ action: 'replace', path: 'a', find: 'x', with: '' });
  for (const a of [null, 'test', [], {}, { action: 'shell' }, { action: 'constructor' }, { action: '__proto__' }, { action: 'open' }]) no(a, /no such action/);
  no({ action: 'test', command: 'rm -rf /' }, /does not know command/);
  no({ action: 'commit', message: 'x', author: { name: 'Leo' } }, /does not know author/);
  no({ action: 'commit', message: 'a\u202eb' }, /cannot be shown/);
  no({ action: 'commit', message: ' ' }, /empty/);
  no({ action: 'read' }, /needs "path"/); no({ action: 'read', path: 5 }, /must be text/); no({ action: 'read', path: 'a', from: 0 }, /line number/); no({ action: 'replace', path: 'a', find: 'x', with: 'y', all: 'yes' }, /true or false/);
  for (const path of ['.github/x', '.git/config', '../x', '/x', 'a\\b', '.github']) no({ action: 'create', path, text: '' }, /\.$/);
  for (const path of ['.git/config', '../x', '.github/../../x', 'a\0']) no({ action: 'read', path }, /\.$/);
});
test('the count of tests, from programs that say it', () => {
  expect(countOf('      Tests  214 passed (214)')).toEqual({ passed: 214, failed: 0 });
  expect(countOf(' Test Files  1 failed | 2 passed (3)\n      Tests  2 failed | 212 passed (214)')).toEqual({ passed: 212, failed: 2 });
  expect(countOf('Tests:       1 failed, 5 passed, 6 total')).toEqual({ passed: 5, failed: 1 });
  expect(countOf('# tests 3\n# pass 2\n# fail 1')).toEqual({ passed: 2, failed: 1 });
  expect(countOf('  5 passing (20ms)\n  1 failing')).toEqual({ passed: 5, failed: 1 });
  expect(countOf('done')).toBeNull();
});
test('it is installed again for other packages or programs, not for other line ends', () => {
  const folder = temp(), p = { 'package.json': Buffer.from('{}') };
  cpSync('workshop', folder, { recursive: true });
  const tag = workshopTag(p, [], folder);
  for (const f of ['Dockerfile', 'tools.ts']) writeFileSync(join(folder, f), readFileSync(join(folder, f), 'utf8').replaceAll('\n', '\r\n'));
  expect(workshopTag(p, [], folder)).toBe(tag);
  expect(workshopTag({ ...p, 'package-lock.json': Buffer.from('{}') }, [], folder)).not.toBe(tag);
  appendFileSync(join(folder, 'tools.ts'), '// new');
  expect(workshopTag(p, [], folder)).not.toBe(tag);
  // His tools run in the image exactly as they lie here.
  expect(readFileSync('workshop/Dockerfile', 'utf8')).toMatch(/^USER 1000:1000$/m);
  expect(statSync('workshop/tools.ts').isFile()).toBe(true);
});
test('closed, it does nothing, and a wrong branch never opens it', async () => {
  const w = new Workshop({ repository: app, author: me, folder: temp(), url: temp() });
  expect(await w.act({ action: 'files' })).toEqual({ ok: false, text: 'The workshop is not open.' });
  await expect(w.open('main')).rejects.toThrow(/main branch is never changed/);
  // It is refused before Docker is asked: a test must never close a workshop that is really open.
  expect(w.status.state).toBe('off');
  expect(() => new Workshop({ repository: app, author: { name: 'a\nb', email: 'x' } })).toThrow();
  expect(() => new Workshop({ repository: app, author: me, check: [] })).toThrow();
});
test('he hears why something failed, without a key or the name of somebody', () => {
  const key = `ghs_${'a1B2'.repeat(9)}`;
  const said = reason(new Error(`docker exec failed: node:fs:440\n    return binding.readFileUtf8(path);\nError: EAGAIN: resource temporarily unavailable, read\n    at C:\\Users\\Leo Martin\\AppData\\x and /home/leo/y with ${key}\nNode.js v22`));
  expect(said).toMatch(/^docker exec failed.*EAGAIN: resource temporarily unavailable/);
  expect(said).not.toMatch(/ghs_a|Leo|Martin|\/leo/);
  expect(reason(new Error('x '.repeat(5000))).length).toBeLessThanOrEqual(900);
});
test('what comes in is waited for, however Docker hands it over', () => {
  // A pipe that does not wait can't be made here, so this only keeps the trap from coming back.
  const code = readFileSync('workshop/tools.ts', 'utf8').replace(/\/\*\*[^]*?\*\//g, '');
  expect(code).not.toMatch(/readFileSync\(0|stdio: \['inherit'/);
});
test('he may write where he works, whichever rights Docker gives the folder', () => {
  const made = readFileSync('workshop/Dockerfile', 'utf8'), code = readFileSync('server/workshop.ts', 'utf8');
  for (const folder of ['/work', '/check']) {
    expect(made).toMatch(new RegExp(`^RUN chmod 1777 .*${folder}\\b`, 'm'));
    expect(code).toMatch(new RegExp(`--tmpfs=${folder}:[^']*mode=1777`));
  }
});
test('the checks get half of the computer, and can see how much that is', () => {
  expect([1, 2, 3, 4, 8, 16, 20, NaN, 0].map(coresFor)).toEqual(['0', '0-1', '0-1', '0-1', '0-3', '0-7', '0-9', '0', '0']);
});
