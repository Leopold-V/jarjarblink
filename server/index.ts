import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { buildPrompt, isChatRequest } from './prompt.ts';
import { WebSocketServer, createWebSocketStream } from 'ws';
import { Computer } from './computer.ts';
import { buildGlance, isGlanceRequest, parseGlance } from './glance.ts';
import { claude } from './claude.ts';
import { Job } from './job.ts';
import { nebius } from './nebius.ts';
import { ProviderError } from './types.ts';
import { speak, voiceState } from './voice.ts';

if (existsSync('.env')) process.loadEnvFile('.env');
const env = process.env;
const dev = process.argv.includes('--dev');
const port = Number(env.PORT || 5173);
const name = env.BUDDY_NAME || 'Buddy';
const which = env.AI_PROVIDER || 'nebius';
if (which !== 'nebius' && which !== 'claude') throw new Error(`AI_PROVIDER must be "nebius" or "claude", not "${which}"`);
if (which === 'claude' && !dev) throw new Error('The Claude provider is for local testing only. Use "npm run dev", or set AI_PROVIDER=nebius.');
const provider = which === 'claude' ? claude(env) : nebius(env);

const computer = new Computer(env);
let job: Job | null = null;

const json = (res: ServerResponse, code: number, body: unknown) => {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
};

async function readRaw(req: IncomingMessage, limit: number) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new Error('too large');
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}
const readBody = async (req: IncomingMessage, limit = 16_000_000) => JSON.parse((await readRaw(req, limit)).toString());

async function chat(req: IncomingMessage, res: ServerResponse) {
  const body: unknown = await readBody(req).catch(() => null);
  if (!isChatRequest(body)) return json(res, 400, { code: 'bad_request' });
  const abort = new AbortController();
  res.on('close', () => abort.abort());
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store' });
  const send = (x: object) => !res.destroyed && res.write(JSON.stringify(x) + '\n');
  try {
    for await (const text of provider(buildPrompt(body, name), abort.signal)) send({ text });
    send({ done: true });
  } catch (e) {
    if (!abort.signal.aborted) {
      console.error(e instanceof Error ? e.message : e);
      send({ error: e instanceof ProviderError ? e.code : 'failed' });
    }
  }
  res.end();
}

/** One look at the camera or the screen: he decides if it deserves a reaction. */
async function glance(req: IncomingMessage, res: ServerResponse) {
  const body: unknown = await readBody(req, 6_000_000).catch(() => null);
  if (!isGlanceRequest(body)) return json(res, 400, { code: 'bad_request' });
  const abort = new AbortController();
  res.on('close', () => abort.abort());
  try {
    let text = '';
    for await (const piece of provider(buildGlance(body, name), AbortSignal.any([abort.signal, AbortSignal.timeout(25_000)]))) text += piece;
    json(res, 200, parseGlance(text));
  } catch (e) {
    if (abort.signal.aborted) return;
    console.error('Look failed:', e instanceof Error ? e.message : e);
    json(res, 502, { code: e instanceof ProviderError ? e.code : 'failed' });
  }
}

/** Everything about his computer and his side jobs. */
async function desk(req: IncomingMessage, res: ServerResponse, url: URL) {
  const path = url.pathname, post = req.method === 'POST';
  if (path === '/api/computer') return json(res, 200, computer.status);
  if (path === '/api/computer/start' && post) { void computer.start(); return json(res, 200, {}); }
  if (path === '/api/computer/stop' && post) { job?.stop(); await computer.stop(); return json(res, 200, {}); }
  if (path === '/api/job/stop' && post) { job?.stop(); return json(res, 200, {}); }
  if (computer.status.state !== 'ready') return json(res, 409, { code: 'computer_off' });

  if (path === '/api/computer/files' || path.startsWith('/api/computer/files/')) {
    const data = req.method === 'PUT' ? await readRaw(req, 50_000_000) : undefined;
    const r = await computer.request(req.method ?? 'GET', path.slice('/api/computer'.length), data);
    res.writeHead(r.status, { 'Content-Type': r.headers.get('content-type') ?? 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': 'attachment' });
    return void res.end(Buffer.from(await r.arrayBuffer()));
  }
  if (path === '/api/job/events') {
    const mine = job, from = Number(url.searchParams.get('from')) || 0;
    if (!mine) return json(res, 404, { code: 'no_job' });
    const gone = new AbortController();
    res.on('close', () => gone.abort());
    const until = AbortSignal.any([gone.signal, AbortSignal.timeout(20_000)]);
    while (mine.events.length <= from && !mine.over && !until.aborted) await mine.change(until);
    return json(res, 200, { events: mine.events.slice(from) });
  }
  if (!post) return json(res, 404, { code: 'not_found' });
  const body = await readBody(req, 40_000);
  if (path === '/api/job/control') { job?.pause(body.yours === true); return json(res, 200, {}); }
  if (path === '/api/job/answer' && typeof body.text === 'string') { job?.answer(body.text.slice(0, 4000)); return json(res, 200, {}); }
  if (path === '/api/job' && typeof body.task === 'string' && body.task.trim()) {
    if (job && !job.over) return json(res, 409, { code: 'busy' });
    job = new Job(body.task.trim().slice(0, 6000));
    void job.run(computer, provider, body.language === 'fr' ? 'fr' : 'en', name);
    return json(res, 200, {});
  }
  json(res, 400, { code: 'bad_request' });
}

async function say(req: IncomingMessage, res: ServerResponse) {
  const body = await readBody(req, 20_000).catch(() => null);
  const text = typeof body?.text === 'string' ? body.text.trim().slice(0, 1500) : '';
  if (!text || (body.language !== 'en' && body.language !== 'fr')) return json(res, 400, { code: 'bad_request' });
  try {
    const audio = await speak(text, body.language);
    if (res.destroyed) return;
    res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': audio.length, 'Cache-Control': 'no-store' });
    res.end(audio);
  } catch {
    json(res, 503, { code: 'no_voice' });
  }
}

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.svg': 'image/svg+xml' };
async function serveBuilt(req: IncomingMessage, res: ServerResponse) {
  const path = normalize(decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname));
  const file = join('dist', path === '/' || path === '\\' ? 'index.html' : path);
  try {
    if (path.includes('..')) throw new Error('outside');
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
    res.end(data);
  } catch {
    json(res, 404, { code: 'not_found' });
  }
}

const server = createServer();
const vite = dev ? await (await import('vite')).createServer({ server: { middlewareMode: true, hmr: { server }, watch: { ignored: ['**/voices/**'] } } }) : null;

server.on('request', (req, res) => {
  const host = (req.headers.host ?? '').split(':')[0];
  if (host !== 'localhost' && host !== '127.0.0.1') return json(res, 403, { code: 'local_only' });
  if (req.url?.startsWith('/api/')) {
    // A custom header can't be sent by another website without our permission.
    if (req.headers['x-buddy'] !== '1') return json(res, 403, { code: 'forbidden' });
    if (req.url === '/api/info') return json(res, 200, { name, provider: which, ready: which === 'claude' || !!env.NEBIUS_API_KEY });
    if (req.url === '/api/chat' && req.method === 'POST') return void chat(req, res);
    if (req.url === '/api/glance' && req.method === 'POST') return void glance(req, res);
    if (req.url.startsWith('/api/computer') || req.url.startsWith('/api/job'))
      return void desk(req, res, new URL(req.url, 'http://localhost')).catch((e) => { console.error('Computer:', e instanceof Error ? e.message : e); if (!res.headersSent) json(res, 502, { code: 'failed' }); });
    if (req.url === '/api/speak' && req.method === 'POST') return void say(req, res);
    if (req.url === '/api/voice/en' || req.url === '/api/voice/fr') return json(res, 200, voiceState(req.url.slice(-2) as 'en' | 'fr'));
    return json(res, 404, { code: 'not_found' });
  }
  if (vite) return vite.middlewares(req, res);
  void serveBuilt(req, res);
});
// His live screen. Only this page may open it: other websites have another origin.
const screens = new WebSocketServer({ noServer: true, handleProtocols: (p) => (p.has('binary') ? 'binary' : false) });
server.on('upgrade', (req, socket, head) => {
  if (req.url !== '/api/computer/screen') return;
  if (![`http://localhost:${port}`, `http://127.0.0.1:${port}`].includes(req.headers.origin ?? '') || computer.status.state !== 'ready') return void socket.destroy();
  screens.handleUpgrade(req, socket, head, (ws) => {
    const page = createWebSocketStream(ws), screen = computer.screen();
    page.on('error', () => screen.destroy());
    screen.on('error', () => page.destroy());
    page.on('close', () => screen.destroy());
    screen.on('close', () => ws.close());
    page.pipe(screen).pipe(page);
  });
});
for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, () => { job?.stop(); void computer.stop().finally(() => process.exit(0)); });

server.listen(port, '127.0.0.1', () => {
  console.log(`\n${name} is at his desk: http://localhost:${port}\nThinking with: ${which}${which === 'nebius' && !env.NEBIUS_API_KEY ? ' (add NEBIUS_API_KEY to .env)' : ''}\n`);
});
