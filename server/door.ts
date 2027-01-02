import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';

/**
 * The lock on this server. "Only from this computer" is not enough: a container of Docker Desktop can reach what listens on this computer too,
 * and could then press yes in your place. So every request needs a key that is new at each start, and only the window has it.
 * The window gets it as a cookie that not even its own page can read. Never log it, and never give it to a job, a container or the page.
 */
export class Door {
  private key: string;
  private name: string;
  private also: ((req: IncomingMessage) => boolean) | null;
  private keyOpens: boolean;
  /**
   * given: made by the desktop app, which opens the window with it.
   * also: another way in that the server itself decided, and only there: in the
   * hosted demo, the one visitor whose visit it is. Then the key opens nothing,
   * so nobody can slip past the visit with the link from the terminal.
   */
  constructor(port: number, given?: string, also: ((req: IncomingMessage) => boolean) | null = null) {
    this.key = given && /^[0-9a-f]{64}$/.test(given) ? given : randomBytes(32).toString('hex');
    // Cookies do not know ports: two of him side by side must not take each other's.
    this.name = `jarjarblink_${port}`;
    this.also = also;
    this.keyOpens = !also;
  }
  private right(key: string | null | undefined) { const a = Buffer.from(key ?? ''), b = Buffer.from(this.key); return a.length === b.length && timingSafeEqual(a, b); }
  /** Does this request come from his window, or from the demo visitor whose visit it is? */
  knows(req: IncomingMessage) {
    if (this.also?.(req)) return true;
    return this.keyOpens && (req.headers.cookie ?? '').split(';').some((c) => { const i = c.indexOf('='); return c.slice(0, i).trim() === this.name && this.right(c.slice(i + 1).trim()); });
  }
  /** The address that opens the door, once per window. Shown only where there is no desktop app. */
  get way() { return `/?key=${this.key}`; }
  get cookie() { return `${this.name}=${this.key}`; }
  /** For the address with the key: what to answer, or null when it is another one. */
  enter(url: URL): Record<string, string> | null {
    return this.keyOpens && url.pathname === '/' && this.right(url.searchParams.get('key')) ? { 'Set-Cookie': `${this.cookie}; HttpOnly; SameSite=Strict; Path=/`, Location: '/', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } : null;
  }
}
/** What somebody sees who comes without the key */
export const CLOSED = '<!doctype html><html lang="en"><meta charset="utf-8"><title>Jarjarblink</title><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0d101a;color:#e9ecf6;font:17px/1.5 system-ui"><p style="max-width:26rem;padding:2rem">This page opens only with the link in the terminal. It is a new one each time he starts.</p>';
