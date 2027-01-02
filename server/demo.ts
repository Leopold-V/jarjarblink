import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';

/**
 * The hosted demo for the hackathon: one shared machine, one visitor at a time,
 * and everything erased between two visitors. It exists only when DEMO_MODE=1
 * (read here, in one place); any other value, or none, means off, and then
 * nothing in this file ever runs: no reset, no demo text, no way in but the
 * door's key, and the code that removes volumes is never reached.
 *
 * The server decides when a visit is over, not the page. A visit ends when the
 * visitor leaves (the page's presence socket closes, then a short grace for a
 * reload or a brief loss of connection) or after 10 minutes without activity.
 * Activity is what the visitor does: talking, typing, answering, giving a job,
 * using his screen. Polling by the page never counts. A job that is really
 * working while the visitor watches counts too; a job waiting for the visitor
 * does not, because then it is the visitor who is idle.
 *
 * There is no maximum length for a visit unless the owner sets one
 * (DEMO_MAX_MINUTES, off by default): that question is still open.
 */

export type DemoConfig = {
  host: string;
  bind: string;
  origin: string | null;
  idleMs: number;
  warnMs: number;
  graceMs: number;
  maxMs: number;
  retryMs: number;
};

const minutes = (env: Record<string, string | undefined>, name: string, fallback: number) => {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  if (!/^\d+(\.\d+)?$/.test(raw.trim())) throw new Error(`${name} must be a number of minutes, not "${raw}"`);
  return Number(raw);
};

/** The one place DEMO_MODE is read. Only "1" turns the demo on. */
export function demoConfig(env: Record<string, string | undefined>): DemoConfig | null {
  if (env.DEMO_MODE !== '1') return null;
  const host = (env.DEMO_HOST || 'localhost').trim().toLowerCase();
  if (!/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(host)) throw new Error(`DEMO_HOST must be a host name, not "${env.DEMO_HOST}"`);
  const idle = minutes(env, 'DEMO_IDLE_MINUTES', 10);
  if (!(idle > 0)) throw new Error('DEMO_IDLE_MINUTES must be more than 0');
  const warnGiven = env.DEMO_WARN_MINUTES !== undefined && env.DEMO_WARN_MINUTES !== '';
  const warn = minutes(env, 'DEMO_WARN_MINUTES', 8);
  if (warnGiven && !(warn > 0 && warn < idle)) throw new Error('DEMO_WARN_MINUTES must be more than 0 and less than DEMO_IDLE_MINUTES');
  const grace = minutes(env, 'DEMO_GRACE_SECONDS', 60) / 60;
  const max = minutes(env, 'DEMO_MAX_MINUTES', 0);
  const retry = minutes(env, 'DEMO_RETRY_SECONDS', 30) / 60;
  return {
    host,
    bind: (env.DEMO_BIND || '127.0.0.1').trim(),
    origin: env.DEMO_ORIGIN?.trim().replace(/\/$/, '') || null,
    idleMs: idle * 60_000,
    // A short idle time for a trial still warns before it ends.
    warnMs: Math.min(warn, idle * 0.8) * 60_000,
    graceMs: grace * 60_000,
    maxMs: max * 60_000,
    retryMs: Math.max(retry, 1 / 60) * 60_000,
  };
}

/** What testers must see, before they start and again in the warning. */
export const demoText = (language: 'en' | 'fr', idleMinutes = 10) => language === 'fr'
  ? `Ceci est une démo partagée pour le hackathon. Tout est effacé quand tu pars, ou après ${idleMinutes} minutes sans activité. En usage normal, Jarjarblink a sa propre machine pour toi et garde tout.`
  : `This is a shared demo for the hackathon. Everything is erased when you leave, or after ${idleMinutes} minutes without activity. In normal use, Jarjarblink has a machine of his own for you, and keeps everything.`;

const page = (language: 'en' | 'fr', title: string, text: string, idleMinutes: number) =>
  `<!doctype html><html lang="${language}"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="refresh" content="15"><title>Jarjarblink</title>` +
  `<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0d101a;color:#e9ecf6;font:17px/1.55 system-ui"><main style="max-width:27rem;padding:2rem">` +
  `<h1 style="font-size:1.4rem;font-weight:500">${title}</h1><p>${text}</p><p style="color:#aab1c8">${demoText(language, idleMinutes)}</p></main>`;

/** For the second visitor, and while the machine is being made clean again. */
export function demoPage(kind: 'busy' | 'closed', acceptLanguage: string | undefined, idleMinutes = 10) {
  const fr = /(^|,)\s*fr\b/i.test(acceptLanguage ?? '');
  if (kind === 'busy') return page(fr ? 'fr' : 'en',
    fr ? 'La démo est occupée' : 'The demo is busy',
    fr ? 'Quelqu’un essaie Jarjarblink en ce moment. Reviens dans quelques minutes : cette page se rouvrira toute seule dès que ce sera ton tour.'
       : 'Somebody is trying Jarjarblink right now. Come back in a few minutes: this page opens by itself as soon as it is your turn.',
    idleMinutes);
  return page(fr ? 'fr' : 'en',
    fr ? 'La démo se prépare' : 'The demo is getting ready',
    fr ? 'La machine partagée est en train d’être effacée pour le prochain visiteur. Cette page se rouvrira toute seule.'
       : 'The shared machine is being erased for the next visitor. This page opens by itself when it is ready.',
    idleMinutes);
}

/**
 * What the visitor does, as the server sees it. Everything the page asks by
 * itself (polling the computer, the job's events, his voice, a look at the
 * camera) is not activity and never keeps a visit alive.
 */
export function isActivity(method: string, path: string): boolean {
  if (method === 'PUT') return path.startsWith('/api/computer/files/');
  if (method === 'GET') return path.startsWith('/api/computer/files/');
  if (method !== 'POST') return false;
  return [
    '/api/chat', '/api/speak', '/api/demo/stay',
    '/api/job', '/api/job/tell', '/api/job/answer', '/api/job/decide', '/api/job/give', '/api/job/control', '/api/job/stop',
    '/api/computer/start', '/api/computer/stop', '/api/computer/signout',
    '/api/memory', '/api/memory/learn', '/api/guides', '/api/guides/keep',
  ].includes(path);
}

/** One docker command, as the reset needs it. A test can play Docker. */
export type Docker = (args: string[]) => Promise<{ code: number; out: string; err: string }>;

/** The two volumes that hold everything of a visitor: his files and sign-ins, and his terminal. */
export const DEMO_VOLUMES = ['buddy-home', 'jarjarblink-terminal'];
export const DEMO_CONTAINERS = ['buddy-computer', 'jarjarblink-terminal', 'jarjarblink-workshop', 'jarjarblink-workshop-checks'];

const listed = async (docker: Docker, args: string[], what: string) => {
  const r = await docker(args).catch((e: unknown) => { throw new Error(`Docker could not be asked about ${what}: ${e instanceof Error ? e.message : e}`); });
  if (r.code) throw new Error(`Docker could not be asked about ${what}: ${r.err.trim() || `it answered ${r.code}`}`);
  return r.out.split(/\s+/).filter(Boolean);
};

/**
 * Removes containers and then proves they are gone. If Docker cannot be asked,
 * or one is still there, this throws: the demo stays closed rather than let a
 * visitor into somebody else's machine.
 */
export async function removeContainers(docker: Docker, names = DEMO_CONTAINERS) {
  for (const name of names) await docker(['rm', '-f', name]).catch(() => null);
  const ids = await listed(docker, ['ps', '-aq', '--filter', 'label=jarjarblink=workshop'], 'the workshop');
  if (ids.length) await docker(['rm', '-f', ...ids]).catch(() => null);
  for (const name of names) {
    const left = await listed(docker, ['ps', '-aq', '--filter', `name=^${name}$`], `the container ${name}`);
    if (left.length) throw new Error(`the container ${name} is still there`);
  }
  const workshop = await listed(docker, ['ps', '-aq', '--filter', 'label=jarjarblink=workshop'], 'the workshop');
  if (workshop.length) throw new Error('a workshop container is still there');
}

/** Removes both volumes and then proves they are gone. Only ever called in demo mode. */
export async function removeVolumes(docker: Docker, volumes = DEMO_VOLUMES) {
  for (const volume of volumes) await docker(['volume', 'rm', '-f', volume]).catch(() => null);
  for (const volume of volumes) {
    const left = await listed(docker, ['volume', 'ls', '-q', '-f', `name=^${volume}$`], `the volume ${volume}`);
    if (left.includes(volume)) throw new Error(`the volume ${volume} is still there`);
  }
}

/** The reset, in order. Each step is the server's own; this only keeps the order. */
export type ResetSteps = {
  stopJobs: () => void | Promise<void>;
  closeConnections: () => void | Promise<void>;
  removeContainers: () => Promise<void>;
  removeVolumes: () => Promise<void>;
  clearNotes: () => Promise<void>;
  clearGuides: () => Promise<void>;
  clearRest: () => Promise<void>;
  verify: () => Promise<void>;
};

export async function runReset(steps: ResetSteps) {
  await steps.stopJobs();
  await steps.closeConnections();
  await steps.removeContainers();
  await steps.removeVolumes();
  await steps.clearNotes();
  await steps.clearGuides();
  await steps.clearRest();
  await steps.verify();
}

/** The page's presence socket, as the visit needs it. */
export type Presence = { send: (text: string) => void; close: () => void };
type Visit = {
  token: string;
  /** Said to the page, so it can clear what a previous visitor left in this browser. It opens nothing. */
  id: string;
  startedAt: number;
  lastActivity: number;
  leftAt: number | null;
  warned: boolean;
  maxWarned: boolean;
  conns: Set<Presence>;
};

export class Demo {
  state: 'closed' | 'free' | 'visit' = 'closed';
  private cfg: DemoConfig;
  private port: number;
  private steps: ResetSteps;
  private now: () => number;
  private log: (text: string) => void;
  private working: () => boolean;
  private visit: Visit | null = null;
  private resetting: Promise<void> | null = null;
  private retryAt = 0;
  private failures = 0;

  constructor(cfg: DemoConfig, port: number, steps: ResetSteps, opts: { now?: () => number; log?: (text: string) => void; working?: () => boolean } = {}) {
    this.cfg = cfg;
    this.port = port;
    this.steps = steps;
    this.now = opts.now ?? Date.now;
    this.log = opts.log ?? ((text) => console.log(text));
    this.working = opts.working ?? (() => false);
  }

  get idleMinutes() { return this.cfg.idleMs / 60_000; }
  get maxMinutes() { return this.cfg.maxMs / 60_000; }
  private get secure() { return this.cfg.host !== 'localhost' && this.cfg.host !== '127.0.0.1'; }
  private cookieName() { return `jarjarblink_demo_${this.port}`; }
  private cookies(v: Visit) {
    const tail = `; SameSite=Strict; Path=/${this.secure ? '; Secure' : ''}`;
    return [`${this.cookieName()}=${v.token}; HttpOnly${tail}`, `jarjarblink_demo_visit=${v.id}${tail}`];
  }

  /** Is this request from the visitor whose visit it is now? An old visitor's cookie opens nothing. */
  knows(req: IncomingMessage) {
    const v = this.visit;
    if (!v || this.state !== 'visit') return false;
    return (req.headers.cookie ?? '').split(';').some((c) => {
      const i = c.indexOf('=');
      if (c.slice(0, i).trim() !== this.cookieName()) return false;
      const a = Buffer.from(c.slice(i + 1).trim()), b = Buffer.from(v.token);
      return a.length === b.length && timingSafeEqual(a, b);
    });
  }

  /**
   * The page asks to come in. The visitor whose visit it is comes back (a
   * reload keeps the visit); when the machine is clean and free, a new visit
   * starts; anybody else waits. Nobody comes in while a reset runs or after
   * one failed.
   */
  admit(req: IncomingMessage): { kind: 'in'; cookies: string[] } | { kind: 'busy' | 'closed' } {
    if (this.state === 'visit' && this.visit && this.knows(req)) {
      this.visit.leftAt = null;
      this.touch();
      return { kind: 'in', cookies: this.cookies(this.visit) };
    }
    if (this.state !== 'free') return { kind: this.state === 'visit' ? 'busy' : 'closed' };
    const at = this.now();
    this.visit = {
      token: randomBytes(32).toString('hex'), id: randomBytes(12).toString('hex'),
      startedAt: at, lastActivity: at, leftAt: null, warned: false, maxWarned: false, conns: new Set(),
    };
    this.state = 'visit';
    this.log('Demo: a visit starts.');
    return { kind: 'in', cookies: this.cookies(this.visit) };
  }

  /** The page is here. False when the visit it belonged to is over. */
  connect(conn: Presence): boolean {
    const v = this.visit;
    if (!v || this.state !== 'visit') return false;
    v.conns.add(conn);
    v.leftAt = null;
    conn.send(JSON.stringify({ type: 'hello', visit: v.id, idleMinutes: this.idleMinutes, maxMinutes: this.maxMinutes }));
    if (v.warned) this.warn(v);
    return true;
  }

  disconnect(conn: Presence) {
    const v = this.visit;
    if (!v || !v.conns.delete(conn)) return;
    // The grace: a reload or a brief loss of connection is not leaving.
    if (!v.conns.size && v.leftAt === null) v.leftAt = this.now();
  }

  /** What the page says: "stay" from the warning, or that the visitor did something. Only from this visit's page. */
  message(conn: Presence, text: string) {
    if (!this.visit?.conns.has(conn)) return;
    try {
      const m = JSON.parse(text) as { type?: unknown };
      if (m.type === 'stay' || m.type === 'activity') this.touch();
    } catch { /* not for the visit */ }
  }

  /** Which visit it is now, so a socket of an old visit cannot touch the next one. */
  visitId() { return this.state === 'visit' ? this.visit?.id ?? null : null; }
  touchIf(id: string | null) { if (id && this.visitId() === id) this.touch(); }

  /** The visitor did something. The 10 minutes start again. */
  touch() {
    const v = this.visit;
    if (!v || this.state !== 'visit') return;
    v.lastActivity = this.now();
    v.leftAt = null;
    if (v.warned) {
      v.warned = false;
      for (const c of v.conns) c.send(JSON.stringify({ type: 'active' }));
    }
  }

  private warn(v: Visit) {
    const idleLeft = this.cfg.idleMs - (this.now() - v.lastActivity);
    const maxLeft = this.cfg.maxMs ? this.cfg.maxMs - (this.now() - v.startedAt) : Infinity;
    const left = Math.max(0, Math.min(idleLeft, maxLeft));
    const why = maxLeft < idleLeft ? 'max' : 'idle';
    for (const c of v.conns) c.send(JSON.stringify({ type: 'warn', why, secondsLeft: Math.ceil(left / 1000) }));
  }

  /** Called every second by the server; a test calls it with its own clock. */
  check() {
    const at = this.now();
    if (this.state === 'closed') {
      if (!this.resetting && at >= this.retryAt) void this.reset('again');
      return;
    }
    const v = this.visit;
    if (!v) return;
    // A job really working while the visitor watches is not idleness. One
    // waiting for the visitor is: then the warning and the reset still come.
    if (v.conns.size && this.working()) {
      v.lastActivity = at;
      if (v.warned) { v.warned = false; for (const c of v.conns) c.send(JSON.stringify({ type: 'active' })); }
    }
    if (this.cfg.maxMs && at - v.startedAt >= this.cfg.maxMs) return void this.reset('max');
    if (v.leftAt !== null && at - v.leftAt >= this.cfg.graceMs) return void this.reset('left');
    if (at - v.lastActivity >= this.cfg.idleMs) return void this.reset('idle');
    const warnWindow = this.cfg.idleMs - this.cfg.warnMs;
    if (!v.warned && at - v.lastActivity >= this.cfg.warnMs) { v.warned = true; this.warn(v); }
    if (this.cfg.maxMs && !v.maxWarned && this.cfg.maxMs - (at - v.startedAt) <= warnWindow) { v.maxWarned = true; this.warn(v); }
  }

  /**
   * Erases everything, then lets the next visitor in. New requests are refused
   * from the first moment (the state is closed before anything is stopped),
   * and if the reset fails the demo stays closed, says why in the log, and
   * tries again. Also run when the server starts, in case it stopped during
   * a visit.
   */
  reset(why: 'start' | 'left' | 'idle' | 'max' | 'again'): Promise<void> {
    if (this.resetting) return this.resetting;
    const v = this.visit;
    this.visit = null;
    this.state = 'closed';
    if (v) {
      for (const c of v.conns) { c.send(JSON.stringify({ type: 'reset', why })); c.close(); }
      v.conns.clear();
    }
    this.log(`Demo: resetting (${why}).`);
    this.resetting = runReset(this.steps).then(
      () => {
        this.failures = 0;
        this.state = 'free';
        this.log('Demo: clean. The next visitor can come in.');
      },
      (e: unknown) => {
        this.failures++;
        this.state = 'closed';
        this.retryAt = this.now() + this.cfg.retryMs * Math.min(this.failures, 10);
        this.log(`Demo: the reset failed, so the demo stays closed and will try again. ${e instanceof Error ? e.message : e}`);
      },
    ).finally(() => { this.resetting = null; });
    return this.resetting;
  }
}

/** Where the page may come from in demo mode: the public address, over HTTPS, and this machine for trials. */
export function demoOrigins(cfg: DemoConfig, port: number): string[] {
  const origins = [`http://localhost:${port}`, `http://127.0.0.1:${port}`];
  if (cfg.host !== 'localhost' && cfg.host !== '127.0.0.1') origins.push(`https://${cfg.host}`);
  if (cfg.origin) origins.push(cfg.origin);
  return origins;
}
