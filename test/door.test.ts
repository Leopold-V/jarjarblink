import { spawn, type ChildProcess } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { request, type IncomingMessage } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { WebSocket } from 'ws';
import { Door } from '../server/door.ts';

const KEY = 'ab'.repeat(32), from = (cookie?: string) => ({ headers: cookie === undefined ? {} : { cookie } }) as IncomingMessage;
test('only the right key opens, and it is a new one each time', () => {
  const d = new Door(5180, KEY), cookie = `jarjarblink_5180=${KEY}`;
  expect([cookie, `a=b; ${cookie}; c=d`].map((c) => d.knows(from(c)))).toEqual([true, true]);
  expect([undefined, '', KEY, 'jarjarblink_5180=', `jarjarblink_5180=${KEY.slice(1)}`, `jarjarblink_5180=${KEY}0`, `jarjarblink_5173=${KEY}`, `x_jarjarblink_5180=${KEY}`].map((c) => d.knows(from(c)))).toEqual(Array(8).fill(false));
  const way = new URL(d.way, 'http://localhost'), set = d.enter(way)!;
  expect(set['Set-Cookie']).toBe(`${cookie}; HttpOnly; SameSite=Strict; Path=/`);
  expect(['/?key=', '/?key=x', `/x?key=${KEY}`, '/'].map((u) => d.enter(new URL(u, 'http://localhost')))).toEqual([null, null, null, null]);
  expect(new Door(1).way).not.toBe(new Door(1).way);
  // A key that is too simple is not taken.
  expect(new Door(1, '1').way).toMatch(/key=[0-9a-f]{64}$/);
});
test('everything that asks the server is behind the door', () => {
  const code = readFileSync('server/index.ts', 'utf8');
  // The first thing on both ways in, before anything is answered
  expect(code).toMatch(/startsWith\('\/api\/'\)\) \{\n.*\n\s*if \(req\.headers\['x-buddy'\] !== '1' \|\| !door\.knows\(req\)\) return/);
  expect(code).toMatch(/on\('upgrade'.*\n.*\n.*!door\.knows\(req\)\) return void socket\.destroy/);
  // No job, container or page knows the key.
  for (const f of readdirSync('server').filter((f) => !['index.ts', 'door.ts'].includes(f))) expect(readFileSync(join('server', f), 'utf8'), f).not.toMatch(/BUDDY_KEY|door\.ts/);
  for (const f of readdirSync('src').filter((f) => f.endsWith('.ts'))) expect(readFileSync(join('src', f), 'utf8'), f).not.toMatch(/BUDDY_KEY|jarjarblink_\d/);
  // The demo page reads only its visit's name, which opens nothing; the key and the visit token stay in cookies it cannot read.
  for (const f of readdirSync('src').filter((f) => f.endsWith('.ts') && f !== 'demo.ts')) expect(readFileSync(join('src', f), 'utf8'), f).not.toContain('document.cookie');
});

/** The real server, as the app starts it */
let server: ChildProcess, port = 0, said = '';
beforeAll(async () => {
  port = await new Promise<number>((done) => { const s = createServer().listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => done(p)); }); });
  server = spawn(process.execPath, ['server/index.ts'], { env: { ...process.env, PORT: String(port), BUDDY_KEY: KEY, AI_PROVIDER: 'nebius', NEBIUS_API_KEY: '', BUDDY_MEMORY: join(tmpdir(), 'door-test', 'Memory.md') }, stdio: ['ignore', 'pipe', 'pipe'] });
  for (const s of [server.stdout!, server.stderr!]) s.on('data', (d: Buffer) => { said += d.toString(); });
  for (let i = 0; i < 300 && !said.includes('at his desk'); i++) await new Promise((r) => setTimeout(r, 100));
}, 60_000);
// At once: asked to stop, he would also switch off a computer of his that is really running.
afterAll(() => { server.kill('SIGKILL'); });
const ask = (path: string, headers: Record<string, string> = {}, method = 'GET', body = '') => new Promise<{ status: number; headers: IncomingMessage['headers']; text: string }>((done, fail) => {
  const r = request({ host: '127.0.0.1', port, path, method, headers: { Host: `localhost:${port}`, ...headers } }, (a) => { let text = ''; a.on('data', (d) => { text += d; }); a.on('end', () => done({ status: a.statusCode!, headers: a.headers, text })); });
  r.on('error', fail);
  r.end(body);
});
const live = (headers: Record<string, string>) => new Promise<string>((done) => { const w = new WebSocket(`ws://127.0.0.1:${port}/api/listen`, { headers: { Host: `localhost:${port}`, Origin: `http://localhost:${port}`, ...headers } }); w.on('open', () => { w.terminate(); done('open'); }); w.on('error', () => done('refused')); });

test('a program that imitates the window in everything but the key gets nothing', async () => {
  const like = { 'X-Buddy': '1', Origin: `http://localhost:${port}`, 'Content-Type': 'application/json' };
  for (const [path, method] of [['/api/info', 'GET'], ['/api/memory', 'GET'], ['/api/github', 'GET'], ['/api/job/events?from=0', 'GET'], ['/api/job/decide', 'POST'], ['/api/job', 'POST'], ['/api/computer/signout', 'POST']] as const)
    for (const cookie of ['', `jarjarblink_${port}=1`, `jarjarblink_${port}=${'0'.repeat(64)}`]) expect((await ask(path, { ...like, ...(cookie ? { Cookie: cookie } : {}) }, method, method === 'POST' ? '{"id":1,"yes":true}' : '')).status, path).toBe(403);
  expect(await live({})).toBe('refused');
  // What everybody may have does not contain the key.
  expect((await ask('/')).text).toMatch(/link in the terminal/);
  expect((await ask('/')).text).not.toContain(KEY);
});
test('the window comes in with its link, and then everything works', async () => {
  const r = await ask(`/?key=${KEY}`), cookie = String(r.headers['set-cookie']).split(';')[0]!;
  expect([r.status, r.headers.location]).toEqual([302, '/']);
  expect((await ask('/api/info', { Cookie: cookie, 'X-Buddy': '1' })).status).toBe(200);
  expect(await live({ Cookie: cookie })).toBe('open');
  // Another website in the same browser still can't ask.
  expect((await ask('/api/info', { Cookie: cookie })).status).toBe(403);
  expect((await ask('/api/info', { Cookie: cookie, 'X-Buddy': '1', Host: '192.168.65.254:5180' })).status).toBe(403);
});
