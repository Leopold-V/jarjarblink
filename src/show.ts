import type { Found } from '../server/find.ts';
import { fit, type Fitted } from './fit.ts';
import { covered, covers, uncovered } from './steps.ts';
import type { SharedScreen } from './eyes.ts';
import type { Show } from './reply.ts';

const pixels = document.createElement('canvas'), part = document.createElement('canvas');
pixels.width = 48; pixels.height = 32;

/** "Show me": he finds the exact place on your shared screen, flies next to it, and puts his thread around it. You do the rest. */
export class Guide {
  /** True while his thread is out there */
  showing = false;
  /** True while he guides you step by step: his thread stays until you have done the step. */
  patient = false;
  /** He has left his own place to show something. */
  private away = false;
  onChange: (showing: boolean) => void = () => {};
  onLost: (what: string) => void = () => {};
  /** Set while he talks: the thread stays at least until he is done. */
  busy: () => boolean = () => false;
  private host: BuddyApp;
  private screen: SharedScreen;
  private turn = 0;
  private quietSince = 0;
  private place: Fitted | null = null;
  private seen: Uint8ClampedArray | null = null;
  private changes = 0;

  constructor(host: BuddyApp, screen: SharedScreen) { this.host = host; this.screen = screen; setInterval(() => this.watch(), 400); }

  /** Looks from close by. A second, wider look when it is not where he thought, or when the first one failed.
   * whole: the screen before he flew anywhere, because he would cover part of it himself. */
  async find(show: Show, whole = this.screen.copy()): Promise<Fitted | null> {
    if (!whole) return null;
    await this.free();
    try { return await this.search(show, whole); } finally { this.searches--; this.waiting.shift()?.(); }
  }
  /** Three searches at a time: more at once only slow each other down. */
  private searches = 0;
  private waiting: (() => void)[] = [];
  private async free() { while (this.searches >= 3) await new Promise<void>((r) => this.waiting.push(r)); this.searches++; }
  private async search(show: Show, whole: HTMLCanvasElement): Promise<Fitted | null> {
    for (const part of [.36, .8]) {
      const crop = this.screen.closeUp(whole, show.x, show.y, part);
      const found = await fetch('/api/find', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Buddy': '1' }, body: JSON.stringify({ what: show.what, picture: crop.picture }), signal: AbortSignal.timeout(25_000) })
        .then((r) => (r.ok ? (r.json() as Promise<{ found: Found | null }>) : null)).catch(() => null);
      const f = found?.found;
      if (!f) continue;
      const place = { x: crop.x + f.x * crop.width, y: crop.y + f.y * crop.height, width: f.width * crop.width, height: f.height * crop.height };
      // Where it reaches the edge of the close-up, it goes on outside.
      const cut = { left: f.x < .025 && crop.x > 0, top: f.y < .025 && crop.y > 0, right: f.x + f.width > .975 && crop.x + crop.width < .999, bottom: f.y + f.height > .975 && crop.y + crop.height < .999 };
      return fit(whole.getContext('2d')!.getImageData(0, 0, whole.width, whole.height), place, cut);
    }
    return null;
  }
  /** Sets off towards the rough place. His thread waits until the exact one is found. */
  approach(at: { x: number; y: number }) { this.away = true; this.quietSince = performance.now(); this.host.approach(at.x, at.y); }
  /** Goes there, unless you or he moved on in the meantime. Showing the wrong place would be worse than showing none. */
  async show(show: Show, where: Promise<Fitted | null>, before: () => Promise<void>, whole: HTMLCanvasElement | null = null) {
    const mine = ++this.turn;
    this.coming = mine;
    try {
      let place = await where;
      if (mine !== this.turn) return;
      if (place) await before();
      // You scrolled since he looked: he searches again.
      if (place && whole && mine === this.turn && (await this.moved(place, whole))) place = await this.find(show);
      if (mine !== this.turn) return;
      if (!place) { this.onLost(show.what); return; }
      this.go(place);
    } finally { if (this.coming === mine) this.coming = 0; }
  }
  /** The place he is about to show, or 0 */
  private coming = 0;
  private async moved(place: Fitted, whole: HTMLCanvasElement) {
    const him = await this.host.where().catch(() => null), v = this.screen.picture;
    if (!v?.videoWidth) return false;
    // Only what he doesn't cover himself. When he covers nearly all of it, he can't tell.
    const free = uncovered(place, covers(him, this.at));
    return free.length > 48 * 32 * .2 && share(this.sample(whole, whole.width, whole.height, place), this.sample(v, v.videoWidth, v.videoHeight, place), free) > .12;
  }
  private landed: () => void = () => {};
  private landing: Promise<void> = Promise.resolve();
  /** He has arrived, and you had a moment to look at it. */
  async settled() {
    await Promise.race([this.landing, pause(3000)]);
    if (this.showing) await pause(this.arrived + 1400 - performance.now());
  }
  private go(place: Fitted) {
    this.landing = new Promise((r) => { this.landed = r; });
    this.place = place;
    this.seen = null;
    this.changes = 0;
    this.arrived = this.quietSince = performance.now();
    this.showing = this.away = true;
    this.host.show(place);
    this.onChange(true);
  }
  end() { this.back(false); }
  /** Takes his thread back and waits right there for the next step. */
  pause() { this.back(true); }
  /** What he shows is no longer there. If he is about to show the next thing, he goes on with that. */
  private lose() { if (this.coming) this.back(true, true); else this.end(); }
  private back(stay: boolean, goesOn = false) {
    if (!goesOn) this.turn++;
    this.landed();
    if (!(stay ? this.showing : this.away)) return;
    const was = this.showing;
    this.showing = false;
    if (!stay) this.away = false;
    this.place = null;
    this.host.unshow(stay);
    if (was) this.onChange(false);
  }
  /** What he shows now */
  get at() { return this.showing ? this.place : null; }
  /** Has what he shows changed since this picture was taken? */
  changedSince(picture: HTMLCanvasElement, hidden: Found[]): boolean {
    const v = this.screen.picture;
    if (!this.at || !v?.videoWidth) return false;
    // If he stood there himself, or his thread did, it is compared with how it looked once he had arrived.
    // Around a block of text his thread also runs inside this area, so only a larger change counts.
    const block = !!this.place?.lines, before = block || covered(this.at, hidden) ? this.seen : this.sample(picture, picture.width, picture.height);
    if (!before) return false;
    const now = this.sample(v, v.videoWidth, v.videoHeight);
    // A short word in a wide field is only a few hundredths of it. A blinking cursor is less.
    return share(before, now) > (block ? .12 : .015);
  }
  private watch() {
    const now = performance.now();
    if (this.busy() || this.patient) this.quietSince = now;
    // After the last step he flies home.
    if (this.away && !this.showing && now - this.quietSince > 2500) return this.end();
    if (!this.showing || !this.place) return;
    if (!this.screen.on) return this.end();
    if (now - this.quietSince > 7000) return this.end();
    // You scrolled, or changed what he shows: then his thread would point at the wrong thing.
    const v = this.screen.picture;
    if (!v?.videoWidth) return;
    const look = this.sample(v, v.videoWidth, v.videoHeight);
    if (!this.seen) { if (now - this.arrived > 1300) this.seen = look; return; }
    if (this.patient) return;
    this.changes = share(this.seen, look) > (this.place.lines ? .15 : .08) ? this.changes + 1 : 0;
    if (this.changes >= 2) this.lose();
  }
  private arrived = 0;
  /** The app says when he is there and his thread goes out. */
  there() { this.landed(); this.quietSince = this.arrived = performance.now(); this.seen = null; }
  private sample(from: CanvasImageSource, width: number, height: number, p: Found = this.place!) {
    // Only its inside: his thread runs along the edge. First in full size, so that a video and a copy of it give the same picture.
    const w = Math.max(2, Math.round(p.width * width * .8)), h = Math.max(2, Math.round(p.height * height * .8));
    part.width = w; part.height = h;
    part.getContext('2d')!.drawImage(from, Math.round((p.x + p.width * .1) * width), Math.round((p.y + p.height * .1) * height), w, h, 0, 0, w, h);
    const g = pixels.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(part, 0, 0, 48, 32);
    return g.getImageData(0, 0, 48, 32).data;
  }
}
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, Math.max(0, ms)));
/** How much of two small pictures is different, from 0 to 1 */
function share(a: Uint8ClampedArray, b: Uint8ClampedArray, only?: number[]) {
  let n = 0;
  if (only) { for (const k of only) if (differs(a, b, k * 4)) n++; return n / only.length; }
  for (let i = 0; i < a.length; i += 4) if (differs(a, b, i)) n++;
  return n / (a.length / 4);
}
const differs = (a: Uint8ClampedArray, b: Uint8ClampedArray, i: number) => Math.abs(a[i]! - b[i]!) + Math.abs(a[i + 1]! - b[i + 1]!) + Math.abs(a[i + 2]! - b[i + 2]!) > 60;
