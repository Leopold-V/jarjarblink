import { spawn, type ChildProcess } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { request, type IncomingMessage } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect, test } from 'vitest';
import { WebSocket } from 'ws';
import { Demo, demoConfig, demoPage, demoText, isActivity, removeContainers, removeVolumes, runReset, type Docker, type ResetSteps } from '../server/demo.ts';
import { Guides } from '../server/guides.ts';
import { Memory } from '../server/memory.ts';
import { clearDemoStorage } from '../src/demo.ts';

const cfg = (env: Record<string, string> = {}) => demoConfig({ DEMO_MODE: '1', ...env })!;
const req = (cookie?: string) => ({ headers: cookie ? { cookie } : {} }) as IncomingMessage;
const cookieOf = (cookies: string[]) => cookies[0]!.split(';')[0]!;

/** A demo on a fake clock, whose reset only writes down that it ran. */
function fake(env: Record<string, string> = {}, steps: Partial<ResetSteps> = {}, working = () => false) {
  let at = 1_000_000;
  const ran: string[] = [], said: string[] = [];
  const all: ResetSteps = {
    stopJobs: () => { ran.push('stopJobs'); },
    closeConnections: () => { ran.push('closeConnections'); },
    removeContainers: async () => { ran.push('removeContainers'); },
    removeVolumes: async () => { ran.push('removeVolumes'); },
    clearNotes: async () => { ran.push('clearNotes'); },
    clearGuides: async () => { ran.push('clearGuides'); },
    clearRest: async () => { ran.push('clearRest'); },
    verify: async () => { ran.push('verify'); },
    ...steps,
  };
  const demo = new Demo(cfg(env), 5199, all, { now: () => at, log: (t) => said.push(t), working });
  const conn = () => {
    const got: string[] = [];
    return { got, send: (t: string) => got.push(t), close: () => got.push('closed') };
  };
  return { demo, ran, said, conn, advance: (ms: number) => { at += ms; }, now: () => at };
}
const settle = () => new Promise((r) => setTimeout(r, 0));

test('demo mode is off unless DEMO_MODE is exactly 1', () => {
  for (const env of [{}, { DEMO_MODE: '' }, { DEMO_MODE: '0' }, { DEMO_MODE: 'true' }, { DEMO_MODE: 'yes' }, { DEMO_MODE: ' 1' }])
    expect(demoConfig(env), JSON.stringify(env)).toBeNull();
  const on = cfg();
  expect([on.host, on.bind, on.idleMs, on.warnMs, on.graceMs, on.maxMs]).toEqual(['localhost', '127.0.0.1', 600_000, 480_000, 60_000, 0]);
  expect(() => cfg({ DEMO_HOST: 'not a host!' })).toThrow(/DEMO_HOST/);
  expect(() => cfg({ DEMO_IDLE_MINUTES: 'soon' })).toThrow(/DEMO_IDLE_MINUTES/);
  expect(() => cfg({ DEMO_WARN_MINUTES: '10' })).toThrow(/DEMO_WARN_MINUTES/);
  // A short idle time for a trial still warns before it ends.
  expect(cfg({ DEMO_IDLE_MINUTES: '1' }).warnMs).toBe(48_000);
});

test('what testers see, in both languages, and the busy page', () => {
  expect(demoText('en')).toContain('shared demo for the hackathon');
  expect(demoText('en')).toContain('after 10 minutes without activity');
  expect(demoText('en')).toContain('In normal use, Jarjarblink has a machine of his own for you, and keeps everything.');
  expect(demoText('fr')).toContain('démo partagée pour le hackathon');
  expect(demoText('fr')).toContain('En usage normal, Jarjarblink a sa propre machine pour toi et garde tout.');
  expect(demoPage('busy', 'en-US')).toContain('The demo is busy');
  expect(demoPage('busy', 'fr-FR,fr;q=0.9')).toContain('La démo est occupée');
  expect(demoPage('closed', 'en')).toContain('being erased for the next visitor');
});

test('polling is not activity, what the visitor does is', () => {
  for (const [method, path] of [['GET', '/api/info'], ['GET', '/api/computer'], ['GET', '/api/job/events'], ['GET', '/api/memory'], ['GET', '/api/guides'], ['GET', '/api/hearing'], ['GET', '/api/voice/en'], ['GET', '/api/computer/files'], ['POST', '/api/glance'], ['POST', '/api/find'], ['POST', '/api/memory/hello']] as const)
    expect(isActivity(method, path), `${method} ${path}`).toBe(false);
  for (const [method, path] of [['POST', '/api/chat'], ['POST', '/api/job'], ['POST', '/api/job/decide'], ['POST', '/api/job/answer'], ['POST', '/api/demo/stay'], ['POST', '/api/computer/start'], ['PUT', '/api/computer/files/a.txt'], ['GET', '/api/computer/files/a.txt']] as const)
    expect(isActivity(method, path), `${method} ${path}`).toBe(true);
});

test('nobody comes in before the first reset, then one visitor at a time', async () => {
  const { demo, ran } = fake();
  expect(demo.admit(req())).toEqual({ kind: 'closed' });
  await demo.reset('start');
  expect(ran).toEqual(['stopJobs', 'closeConnections', 'removeContainers', 'removeVolumes', 'clearNotes', 'clearGuides', 'clearRest', 'verify']);
  const a = demo.admit(req());
  expect(a.kind).toBe('in');
  if (a.kind !== 'in') return;
  expect(a.cookies[0]).toContain('HttpOnly');
  expect(demo.knows(req(cookieOf(a.cookies)))).toBe(true);
  expect(demo.admit(req())).toEqual({ kind: 'busy' });
  expect(demo.admit(req('jarjarblink_demo_5199=' + '0'.repeat(64)))).toEqual({ kind: 'busy' });
  expect(demo.knows(req())).toBe(false);
  // A reload keeps the visit.
  const again = demo.admit(req(cookieOf(a.cookies)));
  expect(again.kind).toBe('in');
  if (again.kind === 'in') expect(cookieOf(again.cookies)).toBe(cookieOf(a.cookies));
});

test('the warning comes before the inactivity reset, and staying restarts the 10 minutes', async () => {
  const { demo, conn, advance } = fake();
  await demo.reset('start');
  const a = demo.admit(req());
  if (a.kind !== 'in') throw new Error('not in');
  const page = conn();
  expect(demo.connect(page)).toBe(true);
  advance(479_000); demo.check();
  expect(page.got.some((g) => g.includes('"warn"'))).toBe(false);
  advance(1_000); demo.check();
  const warn = JSON.parse(page.got.find((g) => g.includes('"warn"'))!);
  expect(warn).toMatchObject({ type: 'warn', why: 'idle', secondsLeft: 120 });
  demo.message(page, JSON.stringify({ type: 'stay' }));
  expect(page.got.at(-1)).toContain('"active"');
  advance(599_000); demo.check(); await settle();
  expect(demo.state).toBe('visit');
  advance(1_000); demo.check(); await settle();
  expect(demo.state).toBe('free');
  expect(page.got.some((g) => g.includes('"reset"'))).toBe(true);
  // The old visitor's cookie and connection reach nothing of the next visit.
  expect(demo.knows(req(cookieOf(a.cookies)))).toBe(false);
  expect(demo.connect(conn())).toBe(false);
  const b = demo.admit(req(cookieOf(a.cookies)));
  expect(b.kind).toBe('in');
  if (b.kind === 'in') expect(cookieOf(b.cookies)).not.toBe(cookieOf(a.cookies));
});

test('leaving resets after the grace, and coming back within it keeps the visit', async () => {
  const { demo, conn, advance } = fake();
  await demo.reset('start');
  demo.admit(req());
  const first = conn();
  demo.connect(first);
  demo.disconnect(first);
  advance(59_000); demo.check(); await settle();
  expect(demo.state).toBe('visit');
  const back = conn();
  expect(demo.connect(back)).toBe(true);
  advance(120_000); demo.check(); await settle();
  expect(demo.state).toBe('visit');
  demo.disconnect(back);
  advance(60_000); demo.check(); await settle();
  expect(demo.state).toBe('free');
});

test('a job really working while the visitor watches is not idleness', async () => {
  let working = true;
  const { demo, conn, advance } = fake({}, {}, () => working);
  await demo.reset('start');
  demo.admit(req());
  demo.connect(conn());
  advance(3_600_000); demo.check(); await settle();
  expect(demo.state).toBe('visit');
  // Waiting for the visitor does not count: the 10 minutes run from then.
  working = false;
  advance(600_000); demo.check(); await settle();
  expect(demo.state).toBe('free');
});

test('no maximum visit unless the owner sets one, and staying does not stretch it', async () => {
  const free = fake();
  await free.demo.reset('start');
  free.demo.admit(req());
  free.demo.connect(free.conn());
  for (let i = 0; i < 12; i++) { free.advance(600_000); free.demo.touch(); free.demo.check(); }
  await settle();
  expect(free.demo.state).toBe('visit');

  const capped = fake({ DEMO_MAX_MINUTES: '30' });
  await capped.demo.reset('start');
  capped.demo.admit(req());
  const page = capped.conn();
  capped.demo.connect(page);
  for (let i = 0; i < 2; i++) { capped.advance(600_000); capped.demo.touch(); capped.demo.check(); }
  capped.advance(480_000); capped.demo.touch(); capped.demo.check();
  expect(page.got.some((g) => g.includes('"why":"max"'))).toBe(true);
  capped.demo.message(page, JSON.stringify({ type: 'stay' }));
  capped.advance(120_000); capped.demo.check(); await settle();
  expect(capped.demo.state).toBe('free');
});

test('if the reset fails, the demo stays closed, logs why, and tries again', async () => {
  let fail = true;
  const { demo, said, advance } = fake({ DEMO_RETRY_SECONDS: '30' }, {
    removeVolumes: async () => { if (fail) throw new Error('the volume buddy-home is still there'); },
  });
  await demo.reset('start');
  expect(demo.state).toBe('closed');
  expect(demo.admit(req())).toEqual({ kind: 'closed' });
  expect(said.join('\n')).toContain('stays closed');
  expect(said.join('\n')).toContain('buddy-home is still there');
  fail = false;
  advance(29_000); demo.check(); await settle();
  expect(demo.state).toBe('closed');
  advance(1_000); demo.check(); await settle();
  expect(demo.state).toBe('free');
});

test('the reset runs in order and stops at the first failure', async () => {
  const ran: string[] = [];
  const steps: ResetSteps = {
    stopJobs: () => { ran.push('jobs'); }, closeConnections: () => { ran.push('connections'); },
    removeContainers: async () => { ran.push('containers'); }, removeVolumes: async () => { ran.push('volumes'); throw new Error('still there'); },
    clearNotes: async () => { ran.push('notes'); }, clearGuides: async () => { ran.push('guides'); },
    clearRest: async () => { ran.push('rest'); }, verify: async () => { ran.push('verify'); },
  };
  await expect(runReset(steps)).rejects.toThrow('still there');
  expect(ran).toEqual(['jobs', 'connections', 'containers', 'volumes']);
});

/** Docker played by a table: what is there, and what removal does. */
function fakeDocker(volumes: string[], containers: string[] = [], stubborn = false) {
  const calls: string[][] = [];
  const docker: Docker = async (args) => {
    calls.push(args);
    const [what, verb] = args;
    if (what === 'volume' && verb === 'rm') { if (!stubborn) volumes.splice(volumes.indexOf(args[3]!), 1); return { code: 0, out: '', err: '' }; }
    if (what === 'volume' && verb === 'ls') { const name = args.at(-1)!.replace(/^name=\^|\$$/g, ''); return { code: 0, out: volumes.includes(name) ? name + '\n' : '', err: '' }; }
    if (what === 'rm') { for (const id of args.slice(2)) if (!stubborn) containers.splice(containers.indexOf(id), 1); return { code: 0, out: '', err: '' }; }
    if (what === 'ps') {
      const filter = args.at(-1)!;
      const found = filter.startsWith('name=') ? containers.filter((c) => c === filter.slice(6, -1)) : containers.filter((c) => c.startsWith('workshop-'));
      return { code: 0, out: found.join('\n'), err: '' };
    }
    return { code: 1, out: '', err: 'unknown' };
  };
  return { docker, calls, volumes, containers };
}

test('both volumes are removed and proved gone, or the reset fails', async () => {
  const gone = fakeDocker(['buddy-home', 'jarjarblink-terminal']);
  await removeVolumes(gone.docker);
  expect(gone.volumes).toEqual([]);
  expect(gone.calls).toContainEqual(['volume', 'rm', '-f', 'buddy-home']);
  expect(gone.calls).toContainEqual(['volume', 'rm', '-f', 'jarjarblink-terminal']);
  await expect(removeVolumes(fakeDocker(['buddy-home'], [], true).docker)).rejects.toThrow('buddy-home is still there');
  const down: Docker = async () => ({ code: 1, out: '', err: 'Cannot connect to the Docker daemon' });
  await expect(removeVolumes(down)).rejects.toThrow(/Docker could not be asked/);
  const missing: Docker = async () => { throw new Error('Docker is not installed on this machine'); };
  await expect(removeVolumes(missing)).rejects.toThrow(/Docker could not be asked/);
});

test('both containers and the workshop are removed and proved gone', async () => {
  const gone = fakeDocker([], ['buddy-computer', 'jarjarblink-terminal', 'workshop-1']);
  await removeContainers(gone.docker);
  expect(gone.containers).toEqual([]);
  await expect(removeContainers(fakeDocker([], ['buddy-computer'], true).docker)).rejects.toThrow('buddy-computer is still there');
});

test('visitor B finds none of what visitor A left: notes, guides, files, sign-ins, terminal', async () => {
  const root = mkdtempSync(join(tmpdir(), 'demo-visit-'));
  const memory = new Memory(join(root, 'Memory.md')), guides = new Guides(join(root, 'guides'));
  const volumes = ['buddy-home', 'jarjarblink-terminal'];
  const { docker } = fakeDocker(volumes);
  const { demo } = fake({}, {
    removeVolumes: () => removeVolumes(docker),
    clearNotes: () => memory.clear(),
    clearGuides: () => guides.clear(),
  });
  await demo.reset('start');
  demo.admit(req());
  await memory.update((k) => ({ ...k, notes: [{ section: 'you', text: 'A was here' }], hello: 'hello A' }));
  await guides.add({ name: 'A guide', goal: 'do A thing', steps: [{ say: 'press A', what: 'the A button' }], foreign: false });
  volumes.push('buddy-home', 'jarjarblink-terminal');
  const page = { send: () => {}, close: () => {} };
  demo.connect(page);
  demo.disconnect(page);
  await demo.reset('left');
  expect((await memory.read()).notes).toEqual([]);
  expect(await guides.list()).toEqual([]);
  expect(volumes).toEqual([]);
  expect(demo.admit(req()).kind).toBe('in');
});

test('a new visit clears what a previous visitor left in this browser, normal use clears nothing', () => {
  const store = new Map<string, string>();
  const g = globalThis as Record<string, unknown>;
  g.localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  };
  try {
    for (const k of ['languages', 'given', 'simple', 'settings', 'reminders']) store.set(k, 'of A');
    g.document = { cookie: '' };
    clearDemoStorage();
    expect(store.get('reminders')).toBe('of A');
    g.document = { cookie: 'jarjarblink_demo_visit=visit-b' };
    clearDemoStorage();
    for (const k of ['languages', 'given', 'simple', 'settings', 'reminders']) expect(store.has(k), k).toBe(false);
    store.set('reminders', 'of B');
    clearDemoStorage();
    expect(store.get('reminders')).toBe('of B');
  } finally {
    delete g.document;
    delete g.localStorage;
  }
});

test('the Nebius key is in no page code and in no container start', () => {
  for (const f of ['src/demo.ts', 'src/desk.ts', 'src/voice.ts', 'server/computer.ts', 'server/terminal.ts', 'server/workshop.ts', 'server/demo.ts'])
    expect(readFileSync(f, 'utf8'), f).not.toContain('NEBIUS_API_KEY');
  // The page may name the variable for the owner; it never holds a value.
  expect(readFileSync('src/main.ts', 'utf8')).not.toMatch(/NEBIUS_API_KEY\s*[:=]/);
  // The volume removal is only reached from the demo block of the server.
  const index = readFileSync('server/index.ts', 'utf8');
  expect(index.indexOf('if (demoCfg) {')).toBeLessThan(index.indexOf('removeVolumes(docker)'));
  expect(index.match(/removeVolumes\(/g)).toHaveLength(1);
});

/* ---------- the real server, with Docker played by a script ---------- */

const KEY = 'cd'.repeat(32), FAKE_KEY = 'fake-nebius-key-for-the-test';
const children: ChildProcess[] = [];
afterAll(() => { for (const c of children) c.kill('SIGKILL'); });

async function freePort() {
  return new Promise<number>((done) => { const s = createServer().listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => done(p)); }); });
}

/** A docker that only remembers volumes and containers in a file, and writes down every call. */
function dockerShim(root: string) {
  const bin = join(root, 'bin'), state = join(root, 'docker-state.json'), calls = join(root, 'docker-calls.log');
  mkdirSync(bin, { recursive: true });
  writeFileSync(state, JSON.stringify({ volumes: ['buddy-home', 'jarjarblink-terminal'], containers: ['buddy-computer'] }));
  writeFileSync(join(bin, 'docker'), `#!/usr/bin/env node
const fs = require('fs');
const [stateFile, callsFile] = [process.env.FAKE_DOCKER_STATE, process.env.FAKE_DOCKER_CALLS];
const args = process.argv.slice(2);
fs.appendFileSync(callsFile, args.join(' ') + '\\n');
if (process.env.FAKE_DOCKER_FAIL) { console.error('Cannot connect to the Docker daemon'); process.exit(1); }
const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
const save = () => fs.writeFileSync(stateFile, JSON.stringify(state));
if (args[0] === 'version') { console.log('27.0.0'); }
else if (args[0] === 'volume' && args[1] === 'rm') { state.volumes = state.volumes.filter((v) => v !== args[3]); save(); }
else if (args[0] === 'volume' && args[1] === 'ls') { const name = args.at(-1).replace(/^\\^|\\$$/g, ''); if (state.volumes.includes(name)) console.log(name); }
else if (args[0] === 'rm') { state.containers = state.containers.filter((c) => !args.slice(2).includes(c)); save(); }
else if (args[0] === 'ps') { const f = args.at(-1); const found = f.startsWith('name=') ? state.containers.filter((c) => c === f.slice(6, -1)) : []; if (found.length) console.log(found.join('\\n')); }
else { console.error('unknown docker call: ' + args.join(' ')); process.exit(1); }
`);
  chmodSync(join(bin, 'docker'), 0o755);
  return { bin, state, calls };
}

async function startServer(env: Record<string, string>) {
  const port = await freePort();
  let said = '';
  const child = spawn(process.execPath, ['server/index.ts'], {
    env: { ...process.env, PORT: String(port), AI_PROVIDER: 'nebius', NEBIUS_API_KEY: FAKE_KEY, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  children.push(child);
  for (const s of [child.stdout!, child.stderr!]) s.on('data', (d: Buffer) => { said += d.toString(); });
  const ask = (path: string, headers: Record<string, string> = {}, method = 'GET', body = '') => new Promise<{ status: number; headers: IncomingMessage['headers']; text: string }>((done, fail) => {
    const r = request({ host: '127.0.0.1', port, path, method, headers: { Host: `localhost:${port}`, ...headers } }, (a) => { let text = ''; a.on('data', (d) => { text += d; }); a.on('end', () => done({ status: a.statusCode!, headers: a.headers, text })); });
    r.on('error', fail);
    r.end(body);
  });
  return { child, port, ask, said: () => said };
}
const until = async (what: () => boolean | Promise<boolean>, ms = 20_000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await what()) return true; await new Promise((r) => setTimeout(r, 200)); }
  return false;
};

test.skipIf(process.platform === 'win32')('the hosted demo: erased at start, one visitor, warning, erased again for the next', async () => {
  const root = mkdtempSync(join(tmpdir(), 'demo-server-'));
  const shim = dockerShim(root);
  const memoryFile = join(root, 'memory', 'Memory.md');
  mkdirSync(join(root, 'memory', 'guides'), { recursive: true });
  writeFileSync(memoryFile, '# What Jarjarblink remembers\n\n## About you\n- A visitor from before\n');
  writeFileSync(join(root, 'memory', 'guides', 'old.md'), 'whatever');
  const host = 'demo.example.test';
  const { port, ask, said } = await startServer({
    DEMO_MODE: '1', DEMO_HOST: host, DEMO_IDLE_MINUTES: '0.05', DEMO_WARN_MINUTES: '0.025', DEMO_GRACE_SECONDS: '1', DEMO_RETRY_SECONDS: '1',
    BUDDY_MEMORY: memoryFile, PATH: `${shim.bin}:${process.env.PATH}`, FAKE_DOCKER_STATE: shim.state, FAKE_DOCKER_CALLS: shim.calls,
  });
  const at = (path: string, headers: Record<string, string> = {}, method = 'GET', body = '') => ask(path, { Host: host, ...headers }, method, body);
  // The first visitor comes in only onto an erased machine.
  let aCookie = '', firstPage = '';
  expect(await until(async () => {
    const r = await at('/').catch(() => null);
    const set = r?.headers['set-cookie'] ?? [];
    aCookie = set.find((c) => c.startsWith(`jarjarblink_demo_${port}=`))?.split(';')[0] ?? '';
    if (aCookie) firstPage = r!.text;
    return !!aCookie;
  })).toBe(true);
  expect(firstPage).not.toContain('link in the terminal');
  expect(existsSync(memoryFile)).toBe(false);
  expect(existsSync(join(root, 'memory', 'guides'))).toBe(false);
  expect(readFileSync(shim.calls, 'utf8')).toContain('volume rm -f buddy-home');
  expect(readFileSync(shim.calls, 'utf8')).toContain('volume rm -f jarjarblink-terminal');
  const a = { Cookie: aCookie, 'X-Buddy': '1' };
  const info = await at('/api/info', a);
  expect(JSON.parse(info.text)).toMatchObject({ demo: true, provider: 'nebius' });
  expect((await at('/api/github', a)).status).toBe(403);
  expect(JSON.parse((await at('/api/memory', a)).text).notes).toEqual([]);
  // Visitor A leaves something behind, and his computer makes its volumes again.
  await at('/api/memory', { ...a, 'Content-Type': 'application/json' }, 'POST', JSON.stringify({ op: 'add', section: 'you', text: 'A was here' }));
  const state = JSON.parse(readFileSync(shim.state, 'utf8'));
  state.volumes = ['buddy-home', 'jarjarblink-terminal'];
  writeFileSync(shim.state, JSON.stringify(state));
  // Visitor B sees the busy page and cannot reach A's session, also not by the API.
  const busy = await at('/');
  expect(busy.status).toBe(503);
  expect(busy.text).toContain('The demo is busy');
  expect(busy.text).toContain('shared demo for the hackathon');
  expect((await at('/api/info', { 'X-Buddy': '1' })).status).toBe(403);
  expect((await at('/api/memory', { 'X-Buddy': '1', Cookie: `jarjarblink_demo_${port}=${'0'.repeat(64)}` })).status).toBe(403);
  expect((await at('/api/info', { ...a, Host: 'elsewhere.example.test' })).status).toBe(403);
  // The warning comes, staying restarts the time.
  const messages: string[] = [];
  const ws = new WebSocket(`ws://127.0.0.1:${port}/api/demo/presence`, { headers: { Host: host, Origin: `https://${host}`, Cookie: aCookie } });
  ws.on('message', (d) => messages.push(String(d)));
  expect(await until(() => messages.some((m) => m.includes('"warn"')), 10_000)).toBe(true);
  ws.send(JSON.stringify({ type: 'stay' }));
  expect(await until(() => messages.some((m) => m.includes('"active"')), 5_000)).toBe(true);
  // A leaves. After the grace, everything is erased and B can come in.
  ws.close();
  let bCookie = '';
  expect(await until(async () => {
    const r = await at('/').catch(() => null);
    const set = r?.headers['set-cookie'] ?? [];
    bCookie = set.find((c) => c.startsWith(`jarjarblink_demo_${port}=`))?.split(';')[0] ?? '';
    return !!bCookie && bCookie !== aCookie;
  })).toBe(true);
  const b = { Cookie: bCookie, 'X-Buddy': '1' };
  expect((await at('/api/info', a)).status).toBe(403);
  expect(JSON.parse((await at('/api/memory', b)).text).notes).toEqual([]);
  expect(JSON.parse(readFileSync(shim.state, 'utf8')).volumes).toEqual([]);
  // The key is nowhere the visitor can see.
  for (const text of [info.text, busy.text, said(), ...messages]) expect(text).not.toContain(FAKE_KEY);
}, 60_000);

test.skipIf(process.platform === 'win32')('demo mode refuses another provider, a remote computer, and stays closed when Docker cannot erase', async () => {
  const root = mkdtempSync(join(tmpdir(), 'demo-refuse-'));
  const shim = dockerShim(root);
  const run = async (env: Record<string, string>) => {
    const port = await freePort();
    const child = spawn(process.execPath, ['server/index.ts'], { env: { ...process.env, PORT: String(port), NEBIUS_API_KEY: FAKE_KEY, BUDDY_MEMORY: join(root, 'Memory.md'), ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    children.push(child);
    let said = '';
    for (const s of [child.stdout!, child.stderr!]) s.on('data', (d: Buffer) => { said += d.toString(); });
    const code = await Promise.race([new Promise<number | null>((done) => child.on('exit', done)), new Promise<null>((done) => setTimeout(() => done(null), 8000))]);
    return { code, said, port, child };
  };
  const claude = await run({ DEMO_MODE: '1', AI_PROVIDER: 'claude' });
  expect(claude.code).not.toBe(0);
  expect(claude.said).toContain('refuses to start with a provider other than Nebius');
  const remote = await run({ DEMO_MODE: '1', AI_PROVIDER: 'nebius', COMPUTER_HOST: 'elsewhere' });
  expect(remote.code).not.toBe(0);
  expect(remote.said).toContain('same machine');
  // Docker cannot erase: the demo stays closed and says why, nobody comes in.
  const closed = await startServer({
    DEMO_MODE: '1', DEMO_RETRY_SECONDS: '60', BUDDY_MEMORY: join(root, 'Memory.md'),
    PATH: `${shim.bin}:${process.env.PATH}`, FAKE_DOCKER_STATE: shim.state, FAKE_DOCKER_CALLS: shim.calls, FAKE_DOCKER_FAIL: '1',
  });
  expect(await until(() => closed.said().includes('stays closed'))).toBe(true);
  const page = await closed.ask('/');
  expect(page.status).toBe(503);
  expect(page.text).toContain('being erased for the next visitor');
  expect(page.text).not.toContain(FAKE_KEY);
}, 60_000);

test.skipIf(process.platform === 'win32')('with demo mode off, nothing is reset and access stays localhost with the key', async () => {
  const root = mkdtempSync(join(tmpdir(), 'demo-off-'));
  const shim = dockerShim(root);
  const memoryFile = join(root, 'Memory.md');
  writeFileSync(memoryFile, '# What Jarjarblink remembers\n\n## About you\n- Still here\n');
  for (let start = 0; start < 2; start++) {
    const { port, ask, child } = await startServer({
      DEMO_MODE: '0', BUDDY_KEY: KEY, BUDDY_MEMORY: memoryFile,
      PATH: `${shim.bin}:${process.env.PATH}`, FAKE_DOCKER_STATE: shim.state, FAKE_DOCKER_CALLS: shim.calls,
    });
    expect(await until(async () => (await ask('/').catch(() => null)) !== null)).toBe(true);
    const closed = await ask('/');
    expect(closed.text).toContain('link in the terminal');
    expect(closed.text).not.toContain('shared demo');
    const cookie = `jarjarblink_${port}=${KEY}`;
    const info = await ask('/api/info', { Cookie: cookie, 'X-Buddy': '1' });
    expect(JSON.parse(info.text)).toMatchObject({ demo: false });
    expect((await ask('/api/demo/stay', { Cookie: cookie, 'X-Buddy': '1' }, 'POST', '{}')).status).toBe(404);
    expect(JSON.parse((await ask('/api/memory', { Cookie: cookie, 'X-Buddy': '1' })).text).notes).toHaveLength(1);
    expect((await ask('/api/info', { Cookie: cookie, 'X-Buddy': '1', Host: 'demo.example.test' })).status).toBe(403);
    child.kill('SIGKILL');
    await new Promise((r) => setTimeout(r, 300));
  }
  // No volume was ever removed, and the notes survived two starts.
  expect(existsSync(shim.calls) ? readFileSync(shim.calls, 'utf8') : '').not.toContain('volume rm');
  expect(readFileSync(memoryFile, 'utf8')).toContain('Still here');
}, 60_000);
