import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { compare, type PullNews, type Said, type SeenPull } from '../src/pulls.ts';

/** What GitHub says now, as plain data. look answers null when no project is connected: then nothing is asked of GitHub. */
export type FreshPulls = { repository: string; pulls: SeenPull[] };
export type Look = (remembered: { repository: string; numbers: number[] } | null) => Promise<FreshPulls | null>;
type Kept = { repository: string; pulls: SeenPull[]; pending: PullNews[] };

const KINDS = new Set(['review', 'comment', 'checks', 'merged', 'closed']);
const said = (x: any): x is Said => !!x && typeof x.id === 'string' && typeof x.by === 'string' && typeof x.mine === 'boolean';
const pull = (x: any): x is SeenPull => !!x && Number.isSafeInteger(x.number) && typeof x.title === 'string' && typeof x.open === 'boolean' && typeof x.merged === 'boolean' && typeof x.head === 'string'
  && ['none', 'running', 'passed', 'failed'].includes(x.checks) && (x.toldFailed === undefined || typeof x.toldFailed === 'string')
  && Array.isArray(x.comments) && x.comments.every(said) && Array.isArray(x.reviews) && x.reviews.every(said);
const news = (x: any): x is PullNews => !!x && typeof x.id === 'string' && KINDS.has(x.kind) && Number.isSafeInteger(x.number) && typeof x.link === 'string' && x.link.startsWith('https://github.com/');

/**
 * He looks at his pull requests now and then while the app is open, and keeps what he saw on this
 * computer, next to his notes, so each piece of news is told once and not again after a restart.
 * News that has not reached the window yet waits in the same file. The news itself does nothing:
 * it starts no job and changes nothing on GitHub.
 */
export class PullWatch {
  private file: string;
  private look: Look;
  private busy: () => boolean;
  private every: number;
  private wait: number;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  constructor(file: string, look: Look, busy: () => boolean, every = 10 * 60_000) {
    this.file = resolve(file);
    this.look = look;
    this.busy = busy;
    this.every = this.wait = every;
  }

  /** The first look comes soon after opening, so news from while he was closed is not kept waiting. */
  start(first = 30_000) { this.schedule(first); }
  stop() { if (this.timer) clearTimeout(this.timer); this.timer = null; }
  private schedule(ms: number) {
    this.stop();
    this.timer = setTimeout(() => void this.round().then((next) => this.schedule(next)), ms);
    this.timer.unref?.();
  }
  /** One change at a time, so the window taking the news never races a look. */
  private change<T>(what: () => Promise<T>): Promise<T> {
    const mine = this.queue.then(what);
    this.queue = mine.catch(() => {});
    return mine;
  }
  private async read(): Promise<Kept | null> {
    let text: string;
    try { text = await readFile(this.file, 'utf8'); } catch { return null; }
    try {
      const k = JSON.parse(text);
      if (typeof k?.repository === 'string' && Array.isArray(k.pulls) && k.pulls.every(pull) && Array.isArray(k.pending) && k.pending.every(news)) return k as Kept;
    } catch { /* below */ }
    // What cannot be read is not believed: the next look only remembers, and tells nothing.
    console.warn(`This cannot be read any more, so pull request news starts over: ${this.file}`);
    return null;
  }
  private async write(k: Kept) {
    await mkdir(dirname(this.file), { recursive: true });
    await writeFile(`${this.file}.new`, JSON.stringify(k, null, 1) + '\n');
    await rename(`${this.file}.new`, this.file);
  }

  /** News the window has not shown yet. Read straight from the file, which is only ever replaced whole. */
  async pending(): Promise<PullNews[]> { return (await this.read())?.pending ?? []; }
  /** The window has shown these. They are not told again. */
  heard(ids: readonly string[]): Promise<void> {
    return this.change(async () => {
      const k = await this.read();
      if (k?.pending.some((n) => ids.includes(n.id))) await this.write({ ...k, pending: k.pending.filter((n) => !ids.includes(n.id)) });
    });
  }
  /** You disconnected the project. Connecting again is a first look, which only remembers. */
  forget(): Promise<void> { return this.change(() => rm(this.file, { force: true })); }

  /**
   * One look. Answers how long to wait before the next: calmly, sooner after a round skipped for a
   * job, and longer and longer after an error or a rate limit. An error is silent for the owner
   * and leaves what was remembered exactly as it was.
   */
  round(): Promise<number> {
    return this.change(async () => {
      if (this.busy()) return 2 * 60_000;
      try {
        const kept = await this.read();
        const fresh = await this.look(kept ? { repository: kept.repository, numbers: kept.pulls.map((p) => p.number) } : null);
        if (!fresh) return this.every;
        const same = kept?.repository === fresh.repository;
        const { news: found, next } = compare(same ? kept.pulls : [], fresh.pulls, fresh.repository);
        const pending = [...(same ? kept.pending : []), ...found.filter((n) => !(same && kept.pending.some((x) => x.id === n.id)))];
        await this.write({ repository: fresh.repository, pulls: next, pending });
        return (this.wait = this.every);
      } catch (e) {
        console.error('Pull request news:', e instanceof Error ? e.message : 'it did not work');
        return (this.wait = Math.min(this.wait * 2, 60 * 60_000));
      }
    });
  }
}
