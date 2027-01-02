import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile, rm } from 'node:fs/promises';
import { dirname, extname, join, normalize } from 'node:path';
import { buildPrompt, buildStep, isChatRequest, stepSystem } from './prompt.ts';
import { WebSocketServer, createWebSocketStream, type WebSocket } from 'ws';
import { Computer } from './computer.ts';
import { buildGlance, isGlanceRequest, parseGlance } from './glance.ts';
import { CLOSED, Door } from './door.ts';
import { Demo, demoConfig, demoOrigins, demoPage, isActivity, removeContainers, removeVolumes, type Docker } from './demo.ts';
import { buildFind, FIND, isFind, parseFind } from './find.ts';
import { claude, warmUp } from './claude.ts';
import { Job, keptFailure } from './job.ts';
import { buildTidy, Guides, isShown, parseTidy } from './guides.ts';
import { readGuide } from '../src/guide.ts';
import { Connector } from './connector.ts';
import { Account, NotNow, type Safe } from './identity.ts';
import { hearingState, Listener } from './listen.ts';
import { applyLearned, buildLearn, apply, isChange, Memory, shorten } from './memory.ts';
import { nebius } from './nebius.ts';
import { isTune, NORMAL } from './tune.ts';
import { ProviderError, type Prompt } from './types.ts';
import { speak, voiceState } from './voice.ts';

if (existsSync('.env')) process.loadEnvFile('.env');
const env = process.env;
const dev = process.argv.includes('--dev'), inApp = !!process.parentPort;
// Set by the desktop app when it runs from the source code, never by an installed one.
const testing = dev || (inApp && process.env.BUDDY_TESTING === '1');
const port = Number(env.PORT || 5173);
const name = env.HIS_NAME || 'Jarjarblink';
/** The hosted demo, only when DEMO_MODE=1 (server/demo.ts). Off, nothing below changes. */
const demoCfg = demoConfig(env);
if (demoCfg && inApp) throw new Error('Demo mode is for a hosted server, not for the desktop app. Unset DEMO_MODE.');
if (demoCfg && env.COMPUTER_HOST) throw new Error('Demo mode needs his computer on this same machine, so that it can be erased between visitors. Unset COMPUTER_HOST.');
let demo: Demo | null = null;
const door = new Door(port, env.BUDDY_KEY, demoCfg ? (req) => !!demo?.knows(req) : null);
// Docker, git and other programs that are started from here have no business with it.
delete env.BUDDY_KEY;
const which = env.AI_PROVIDER || 'nebius';
if (which !== 'nebius' && which !== 'claude') throw new Error(`AI_PROVIDER must be "nebius" or "claude", not "${which}"`);
if (demoCfg && which !== 'nebius') throw new Error('Demo mode refuses to start with a provider other than Nebius. Set AI_PROVIDER=nebius: hosted inference calls Nebius Token Factory directly.');
if (which === 'claude' && !testing) throw new Error('The Claude provider is for local testing only. Use "npm run app" or "npm run dev", or set AI_PROVIDER=nebius.');
const provider = which === 'claude' ? claude(env) : nebius(env);

const computer = new Computer(env);
let job: Job | null = null;
/** The failed job he can still go on with, even after a job that was waiting has run */
let failed: Job | null = null;
const memory = new Memory(env.BUDDY_MEMORY || undefined), guides = new Guides(join(dirname(memory.file), 'guides'));

/** The safe of your system, which only the desktop app can open. */
const asked = new Map<number, (a: { ok: boolean; text: string | null }) => void>();
let wishes = 0;
const wish = (what: 'save' | 'load' | 'clear', text?: string) => new Promise<string | null>((done, fail) => {
  const id = ++wishes, late = setTimeout(() => { asked.delete(id); fail(new Error('no answer')); }, 10_000);
  asked.set(id, (a) => { clearTimeout(late); asked.delete(id); if (a.ok) done(a.text); else fail(new Error('the safe is closed')); });
  process.parentPort!.postMessage({ safe: what, id, text });
});
const safe: Safe | null = inApp ? { save: async (t) => { await wish('save', t); }, load: () => wish('load'), clear: async () => { await wish('clear'); } } : null;
const account = new Account(safe, `http://localhost:${port}`, name);
const connector = new Connector(account, join(dirname(memory.file), 'repository'));
/** The project this folder comes from, as a first guess. */
const origin = async () => /url = (?:https:\/\/github\.com\/|git@github\.com:)([\w.-]+\/[\w.-]+?)(?:\.git)?\s*$/im.exec(await readFile('.git/config', 'utf8').catch(() => ''))?.[1] ?? '';

/** Live sockets of the page (his screen, the microphone, the demo presence), so a reset can close them all. */
const sockets = new Set<WebSocket>();
/** Answers being thought about, so a reset can stop them instead of letting them land in the next visit. */
const thinking = new Set<AbortController>();
const track = (abort: AbortController, res: ServerResponse) => { thinking.add(abort); res.on('close', () => thinking.delete(abort)); return abort; };

/** Docker, as the demo reset needs it. The key is never given to it: containers only ever get what their start lists. */
const docker: Docker = (args) => new Promise((done, fail) => {
  execFile('docker', args, { timeout: 120_000 }, (e, out, err) => {
    if (e && (e as NodeJS.ErrnoException).code === 'ENOENT') return fail(new Error('Docker is not installed on this machine'));
    done({ code: e ? (typeof e.code === 'number' ? e.code : 1) : 0, out: String(out), err: String(err) });
  });
});
if (demoCfg) {
  demo = new Demo(demoCfg, port, {
    stopJobs: async () => { job?.stop(); job = null; failed = null; await connector.forget().catch(() => {}); },
    closeConnections: () => {
      for (const a of thinking) a.abort();
      thinking.clear();
      // Closed, not cut: the page is told its visit ended first. Anything still open a second later is cut.
      const open = [...sockets];
      for (const ws of open) ws.close();
      setTimeout(() => { for (const ws of open) ws.terminate(); }, 1000).unref();
    },
    removeContainers: async () => { await computer.stop(); computer.forget(); await removeContainers(docker); },
    removeVolumes: () => removeVolumes(docker),
    clearNotes: () => memory.clear(),
    clearGuides: () => guides.clear(),
    clearRest: async () => { await rm(join(dirname(memory.file), 'repository'), { recursive: true, force: true }); },
    verify: async () => {
      if ((await memory.read()).notes.length) throw new Error('his notes are still there');
      if ((await guides.list()).length) throw new Error('his guides are still there');
      if (job || failed) throw new Error('a job is still there');
    },
  }, { working: () => !!job && !job.over && !job.waiting });
  // The server decides when time is up, not the page.
  setInterval(() => demo?.check(), 1000).unref();
}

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

const seconds = (since: number) => `${((performance.now() - since) / 1000).toFixed(1)} s`;
/** Only Claude, used for testing, needs time to start. */
const warm = (system: string) => { if (which === 'claude') void warmUp(system, env); };

async function chat(req: IncomingMessage, res: ServerResponse) {
  const body: unknown = await readBody(req).catch(() => null);
  if (!isChatRequest(body)) return json(res, 400, { code: 'bad_request' });
  // Said by this program, never by the page
  const project = demo ? null : await account.project();
  const abort = track(new AbortController(), res);
  res.on('close', () => abort.abort());
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store' });
  const send = (x: object) => !res.destroyed && res.write(JSON.stringify(x) + '\n');
  try {
    // Looking at the screen often leads to showing something on it, so that is made ready meanwhile.
    if (body.canShow && body.images.some((i) => i.label === 'screen')) warm(FIND);
    const step = !!body.step && !!body.guide, t0 = performance.now();
    let said = '';
    for await (const text of provider(step ? buildStep({ ...body, guide: body.guide! }, name) : buildPrompt({ ...body, project }, name), abort.signal)) { said += text; send({ text }); }
    if (step) console.log(`Next step: thought about in ${seconds(t0)}`);
    // The second step follows soon after the first one of a guide that he kept.
    if (!step && body.guide?.kept) warm(stepSystem(body.guide.goal, body.language, name));
    const goal = said.match(/\[guide:\s*([^\[\]]*)\]/i)?.[1]?.trim();
    if (goal) warm(stepSystem(goal, body.language, name));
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
  const abort = track(new AbortController(), res);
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

/** Where exactly something is, in a close-up of the shared screen. */
async function find(req: IncomingMessage, res: ServerResponse) {
  const body: unknown = await readBody(req, 6_000_000).catch(() => null);
  if (!isFind(body)) return json(res, 400, { code: 'bad_request' });
  const abort = track(new AbortController(), res);
  res.on('close', () => abort.abort());
  const t0 = performance.now();
  try {
    let text = '';
    for await (const piece of provider(buildFind(body.what, body.picture), AbortSignal.any([abort.signal, AbortSignal.timeout(24_000)]))) text += piece;
    console.log(`Place: found in ${seconds(t0)}`);
    json(res, 200, { found: parseFind(text) });
  } catch (e) {
    if (abort.signal.aborted) return;
    console.error('Finding a place:', e instanceof Error ? e.message : e);
    json(res, 502, { code: e instanceof ProviderError ? e.code : 'failed' });
  }
}

/** What he remembers: read it, change it, or let him go through a conversation. */
async function remember(req: IncomingMessage, res: ServerResponse) {
  if (req.url === '/api/memory' && req.method === 'GET') return json(res, 200, { notes: (await memory.read()).notes });
  const body = req.method === 'POST' ? await readBody(req, 400_000).catch(() => null) : null;
  if (!body) return json(res, 400, { code: 'bad_request' });
  if (req.url === '/api/memory/hello') return json(res, 200, { hello: await memory.hello() });
  if (req.url === '/api/memory' && isChange(body)) return json(res, 200, { notes: (await memory.update((k) => apply(k, body, 'byHimself' in body))).notes });
  if (req.url !== '/api/memory/learn' || !Array.isArray(body.turns) || body.turns.length > 60 || !Array.isArray(body.gone) || !body.gone.every((g: unknown) => typeof g === 'string') || !body.turns.every((t: any) => (t?.role === 'user' || t?.role === 'assistant') && typeof t.text === 'string')) return json(res, 400, { code: 'bad_request' });
  const seen = (await memory.read()).notes, now = new Date(), today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  let text = '', learned: string[] = [];
  const language = body.language === 'fr' ? 'fr' : 'en', ask = async (p: Prompt) => { let said = ''; for await (const piece of provider(p, AbortSignal.timeout(60_000))) said += piece; return said; };
  try {
    text = await shorten(await ask(buildLearn(body.turns, seen, language, name, today, body.gone.slice(-40))), language, ask);
  } catch (e) {
    console.error('His notes:', e instanceof Error ? e.message : e);
    return json(res, 502, { code: e instanceof ProviderError ? e.code : 'failed' });
  }
  const { notes } = await memory.update((k) => { const r = applyLearned(text, k, seen, today); learned = r.learned; return r.kept; });
  json(res, 200, { notes, learned });
}

/** The guides he kept: read, change, or write down what he has just shown. */
async function keep(req: IncomingMessage, res: ServerResponse) {
  const all = async (more = {}) => json(res, 200, { guides: await guides.list(), ...more });
  if (req.url === '/api/guides' && req.method === 'GET') return all();
  const body = req.method === 'POST' ? await readBody(req, 400_000).catch(() => null) : null;
  if (req.url === '/api/guides' && body?.op === 'remove' && typeof body.id === 'string') { await guides.remove(body.id); return all(); }
  if (req.url === '/api/guides' && body?.op === 'rename' && typeof body.id === 'string' && typeof body.name === 'string') { await guides.rename(body.id, body.name); return all(); }
  if (req.url === '/api/guides' && body?.op === 'add' && typeof body.text === 'string') {
    const g = readGuide(body.text), kept = g && (await guides.add({ ...g, foreign: true }));
    return kept ? all({ kept }) : json(res, 400, { code: 'bad_request' });
  }
  if (req.url !== '/api/guides/keep' || !isShown(body)) return json(res, 400, { code: 'bad_request' });
  let text = '';
  try {
    for await (const piece of provider(buildTidy(body, name), AbortSignal.timeout(60_000))) text += piece;
  } catch (e) {
    console.error('Keeping a guide:', e instanceof Error ? e.message : e);
    return json(res, 502, { code: e instanceof ProviderError ? e.code : 'failed' });
  }
  // What he said may hold something personal, so without the tidied version nothing is kept.
  const g = parseTidy(text, body.language), kept = g && (await guides.add(g));
  return kept ? all({ kept }) : json(res, 502, { code: 'failed' });
}

/** His own account on GitHub. Only these buttons of your window lead there: no job and no answer of the AI does. */
async function identity(req: IncomingMessage, res: ServerResponse) {
  if (req.url === '/api/github' && req.method === 'GET') return json(res, 200, await account.look(await origin()));
  const body = req.method === 'POST' ? await readBody(req, 1000).catch(() => null) : null;
  try {
    if (body && req.url === '/api/github/begin') return json(res, 200, { open: await account.begin(body.project) });
    if (body && req.url === '/api/github/disconnect') { job?.stop(); await connector.forget(); await account.disconnect(); return json(res, 200, {}); }
  } catch (e) { return json(res, 409, { why: e instanceof NotNow ? e.message : 'That did not work.' }); }
  json(res, 400, { code: 'bad_request' });
}

/** Everything about his computer and his side jobs. */
async function desk(req: IncomingMessage, res: ServerResponse, url: URL) {
  const path = url.pathname, post = req.method === 'POST';
  if (path === '/api/computer') return json(res, 200, computer.status);
  if (path === '/api/computer/start' && post) { void computer.revive().catch(() => {}); return json(res, 200, {}); }
  if (path === '/api/computer/stop' && post) { job?.stop(); await computer.stop(); return json(res, 200, {}); }
  // A job could sign in again or still be using an account, so it ends first.
  if (path === '/api/computer/signout' && post) {
    job?.stop();
    return computer.signOut().then(() => json(res, 200, {}), (e) => { console.error('Signing out failed:', e instanceof Error ? e.message : e); return json(res, 502, {}); });
  }
  if (path === '/api/job/stop' && post) { job?.stop(); return json(res, 200, {}); }
  if (computer.status.state !== 'ready') return json(res, 409, { code: 'computer_off' });

  if (path === '/api/computer/files' || path.startsWith('/api/computer/files/') || (req.method === 'GET' && /^\/api\/computer\/held(\/\d)?$/.test(path))) {
    const data = req.method === 'PUT' ? await readRaw(req, 50_000_000) : undefined;
    const send = () => computer.request(req.method ?? 'GET', path.slice('/api/computer'.length), data);
    const r = await send().catch(async () => { await computer.revive(); return send(); });
    res.writeHead(r.status, { 'Content-Type': r.headers.get('content-type') ?? 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': 'attachment' });
    return void res.end(Buffer.from(await r.arrayBuffer()));
  }
  if (path === '/api/computer/picture') return json(res, 200, { picture: await computer.picture() });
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
  // Your yes or no, or what you typed to sign in. Never written to the log.
  if (path === '/api/job/decide' && Number.isInteger(body.id) && typeof body.yes === 'boolean') {
    const values: unknown = body.values, fine = values === undefined || (Array.isArray(values) && values.length > 0 && values.length <= 3 && values.every((v) => typeof v === 'string' && v.length > 0 && v.length <= 300));
    if (!fine) return json(res, 400, { code: 'bad_request' });
    // A yes for GitHub counts only for the very card that was in front of you, and the rules hear it before the job does.
    const open = job?.proposal;
    if (open && open.id === body.id) {
      if (!body.yes) await connector.no(open.card);
      else if (typeof body.print !== 'string' || !(await connector.yes(open.card, body.print))) { job!.tooOld(body.id); return json(res, 409, {}); }
    }
    return json(res, job?.decide(body.id, body.yes, values as string[] | undefined) ? 200 : 409, {});
  }
  if (path === '/api/job/answer' && typeof body.text === 'string') { job?.answer(body.text.slice(0, 4000)); return json(res, 200, {}); }
  if (path === '/api/job/tell' && typeof body.text === 'string' && body.text.trim()) {
    if (!job || job.over) return json(res, 409, { code: 'no_job' });
    job.tell(body.text.trim().slice(0, 2000));
    return json(res, 200, {});
  }
  if (path === '/api/job/give' && typeof body.name === 'string' && (body.text === null || typeof body.text === 'string')) {
    if (!job || job.over) return json(res, 409, { code: 'no_job' });
    job.give(body.name.slice(0, 200), body.text === null ? null : body.text.slice(0, 12_000));
    return json(res, 200, {});
  }
  if (path === '/api/job' && typeof body.task === 'string' && body.task.trim()) {
    if (job && !job.over) return json(res, 409, { code: 'busy' });
    const goingOn = keptFailure(failed, job, body.resume === true);
    failed = goingOn.kept;
    job = new Job(body.task.trim().slice(0, 6000), goingOn.from);
    // Beside the task and not at its end, where a long one would be cut off: what you said last counts most.
    if (typeof body.more === 'string' && body.more.trim()) job.tell(body.more.trim().slice(0, 4000));
    const hands = demo ? null : await connector.his();
    void job.run(computer, provider, body.language === 'fr' ? 'fr' : 'en', name, isTune(body.tune) ? body.tune.freedom : NORMAL.freedom, env.TAVILY_API_KEY, hands);
    return json(res, 200, {});
  }
  json(res, 400, { code: 'bad_request' });
}

async function say(req: IncomingMessage, res: ServerResponse) {
  const body = await readBody(req, 20_000).catch(() => null);
  const text = typeof body?.text === 'string' ? body.text.trim().slice(0, 1500) : '';
  if (!text || (body.language !== 'en' && body.language !== 'fr')) return json(res, 400, { code: 'bad_request' });
  try {
    const audio = await speak(text, body.language, Math.max(.7, Math.min(1.5, Number(body.pace) || 1)));
    if (res.destroyed) return;
    res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': audio.length, 'Cache-Control': 'no-store' });
    res.end(audio);
  } catch {
    json(res, 503, { code: 'no_voice' });
  }
}

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.svg': 'image/svg+xml' };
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
const vite = dev ? await (await import('vite')).createServer({ server: { middlewareMode: true, hmr: { server }, watch: { ignored: ['**/voices/**', '**/memory/**'] }, fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/memory/**/*.md*'] } } }) : null;

/** This computer only, unless the demo deliberately opens its one public host. */
const hostOk = (req: IncomingMessage) => {
  const host = (req.headers.host ?? '').split(':')[0]!.toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || (!!demoCfg && host === demoCfg.host);
};
server.on('request', (req, res) => {
  if (!hostOk(req)) return json(res, 403, { code: 'local_only' });
  if (req.url?.startsWith('/api/')) {
    // A custom header can't be sent by another website without our permission.
    if (req.headers['x-buddy'] !== '1' || !door.knows(req)) return json(res, 403, { code: 'forbidden' });
    if (demo && isActivity(req.method ?? 'GET', (req.url ?? '').split('?')[0]!)) demo.touch();
    if (req.url === '/api/info') return json(res, 200, { name, provider: which, ready: which === 'claude' || !!env.NEBIUS_API_KEY, demo: !!demo, ...(demo ? { demoIdleMinutes: demo.idleMinutes, demoMaxMinutes: demo.maxMinutes } : {}) });
    if (demo && req.url === '/api/demo/stay' && req.method === 'POST') return json(res, 200, {});
    if (req.url === '/api/chat' && req.method === 'POST') return void chat(req, res);
    if (req.url === '/api/find' && req.method === 'POST') return void find(req, res);
    if (req.url === '/api/glance' && req.method === 'POST') return void glance(req, res);
    if (req.url.startsWith('/api/computer') || req.url.startsWith('/api/job'))
      return void desk(req, res, new URL(req.url, 'http://localhost')).catch((e) => { console.error('Computer:', e instanceof Error ? e.message : e); if (!res.headersSent) json(res, 502, { code: 'failed' }); });
    if (req.url.startsWith('/api/memory')) return void remember(req, res).catch((e) => { console.error('His notes:', e instanceof Error ? e.message : e); if (!res.headersSent) json(res, 500, { code: 'failed' }); });
    if (demo && req.url.startsWith('/api/github')) return json(res, 403, { code: 'demo_no_github' });
    if (req.url.startsWith('/api/github')) return void identity(req, res).catch(() => { if (!res.headersSent) json(res, 500, { code: 'failed' }); });
    if (req.url.startsWith('/api/guides')) return void keep(req, res).catch((e) => { console.error('His guides:', e instanceof Error ? e.message : e); if (!res.headersSent) json(res, 500, { code: 'failed' }); });
    if (req.url === '/api/speak' && req.method === 'POST') return void say(req, res);
    if (req.url === '/api/hearing') return json(res, 200, hearingState());
    if (req.url === '/api/voice/en' || req.url === '/api/voice/fr') return json(res, 200, voiceState(req.url.slice(-2) as 'en' | 'fr'));
    return json(res, 404, { code: 'not_found' });
  }
  // Your own browser comes back here from GitHub. What counts is the secret in the address, used once. Never in the demo.
  if (!demo && req.url?.startsWith('/github/') && req.method === 'GET')
    return void account.visit(new URL(req.url, 'http://localhost')).then((p) => { res.writeHead(p.code, p.headers); res.end(p.body); }, () => json(res, 500, { code: 'failed' }));
  const url = new URL(req.url ?? '/', 'http://localhost');
  // The demo's way in: one visitor at a time, and only onto a machine that was erased first.
  let admitted = false;
  if (demo && req.method === 'GET' && /^\/(index\.html)?$/.test(url.pathname)) {
    const visit = demo.admit(req);
    if (visit.kind !== 'in') { res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '15' }); return void res.end(demoPage(visit.kind, req.headers['accept-language'], demo.idleMinutes)); }
    admitted = true;
    res.setHeader('Set-Cookie', visit.cookies);
  }
  const enter = req.method === 'GET' ? door.enter(url) : null;
  if (enter) { res.writeHead(302, enter); return void res.end(); }
  if (/^\/(index\.html)?$/.test(url.pathname) && !admitted && !door.knows(req)) { res.writeHead(403, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); return void res.end(CLOSED); }
  if (vite) return vite.middlewares(req, res);
  void serveBuilt(req, res);
});
// The live screen and the microphone. Only this page may open them: other websites have another origin.
const screens = new WebSocketServer({ noServer: true, handleProtocols: (p) => (p.has('binary') ? 'binary' : false) });
const microphones = new WebSocketServer({ noServer: true, maxPayload: 1_000_000 });
const presences = new WebSocketServer({ noServer: true, maxPayload: 1000 });
/** A socket that stops answering is gone, even if the network never said so: the demo's grace starts then. */
const alive = new Map<WebSocket, boolean>();
const hold = (ws: WebSocket) => { sockets.add(ws); alive.set(ws, true); ws.on('pong', () => alive.set(ws, true)); ws.on('close', () => { sockets.delete(ws); alive.delete(ws); }); };
setInterval(() => { for (const ws of sockets) { if (!alive.get(ws)) ws.terminate(); else { alive.set(ws, false); ws.ping(); } } }, 20_000).unref();
presences.on('connection', (ws) => {
  hold(ws);
  const presence = { send: (text: string) => { if (ws.readyState === ws.OPEN) ws.send(text); }, close: () => ws.close() };
  if (!demo?.connect(presence)) return void ws.close();
  ws.on('message', (data) => demo?.message(presence, String(data)));
  ws.on('close', () => demo?.disconnect(presence));
});
microphones.on('connection', (ws) => {
  hold(ws);
  const visit = demo?.visitId() ?? null;
  // Talking is activity; an open microphone by itself is not.
  const listener = new Listener((e) => { if ('text' in e || e.talking) demo?.touchIf(visit); if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(e)); });
  ws.on('message', (data, binary) => {
    if (!binary) return listener.reset();
    const bytes = data as Buffer;
    listener.hear(new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + (bytes.length & ~3))));
  });
  ws.on('close', () => listener.close());
  ws.on('error', () => ws.close());
  listener.open().then(() => ws.send(JSON.stringify({ ready: true })), () => ws.close());
});
const origins = demoCfg ? demoOrigins(demoCfg, port) : [`http://localhost:${port}`, `http://127.0.0.1:${port}`];
server.on('upgrade', (req, socket, head) => {
  if (!req.url?.startsWith('/api/')) return;
  if (!hostOk(req) || !origins.includes(req.headers.origin ?? '') || !door.knows(req)) return void socket.destroy();
  if (demo && req.url === '/api/demo/presence') return presences.handleUpgrade(req, socket, head, (ws) => presences.emit('connection', ws, req));
  if (req.url === '/api/listen') return microphones.handleUpgrade(req, socket, head, (ws) => microphones.emit('connection', ws, req));
  if (req.url !== '/api/computer/screen' || computer.status.state !== 'ready') return void socket.destroy();
  screens.handleUpgrade(req, socket, head, (ws) => {
    hold(ws);
    const page = createWebSocketStream(ws), screen = computer.screen();
    // Using his screen is activity; only watching it is not.
    let touched = 0;
    const visit = demo?.visitId() ?? null;
    page.on('data', () => { const at = Date.now(); if (at - touched > 20_000) { touched = at; demo?.touchIf(visit); } });
    page.on('error', () => screen.destroy());
    screen.on('error', () => page.destroy());
    page.on('close', () => screen.destroy());
    screen.on('close', () => ws.close());
    page.pipe(screen).pipe(page);
  });
});
for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, leave);
function leave() { job?.stop(); void computer.stop().finally(() => process.exit(0)); }
// The desktop app runs this file as a helper: it says when to stop, and is told when he is ready.
process.parentPort?.on('message', (e) => {
  if (e.data === 'stop') return leave();
  const a = e.data as { safe?: string; id: number; ok: boolean; text: string | null } | null;
  if (a?.safe === 'answer') asked.get(a.id)?.(a);
});

if (demo) {
  // Erased before anybody comes in, in case the server stopped during a visit.
  // If that fails the demo stays closed and tries again; the page says so.
  void demo.reset('start');
}
server.listen(port, demoCfg ? demoCfg.bind : '127.0.0.1', () => {
  process.parentPort?.postMessage('ready');
  if (demoCfg) console.log(`\n${name} is at his desk, in demo mode for ${demoCfg.host}. One visitor at a time; everything is erased between visitors.\nThinking with: ${which}${!env.NEBIUS_API_KEY ? ' (add NEBIUS_API_KEY to .env)' : ''}\n`);
  else console.log(`\n${name} is at his desk${inApp ? '' : `: http://localhost:${port}${door.way}\nOpen him with exactly this link. It is new each time and lets in whoever has it`}\nThinking with: ${which}${which === 'nebius' && !env.NEBIUS_API_KEY ? ' (add NEBIUS_API_KEY to .env)' : ''}\n`);
});
