import type { Found } from '../server/find.ts';
import type { SharedScreen } from './eyes.ts';
import type { Show } from './reply.ts';

const pixels = document.createElement('canvas');
pixels.width = 48; pixels.height = 32;

/** "Show me": he finds the exact place on your shared screen, flies next to it, and puts his thread around it. You do the rest. */
export class Guide {
  /** True while his thread is out there */
  showing = false;
  onChange: (showing: boolean) => void = () => {};
  onLost: (what: string) => void = () => {};
  /** Set while he talks: the thread stays at least until he is done. */
  busy: () => boolean = () => false;
  private host: BuddyApp;
  private screen: SharedScreen;
  private turn = 0;
  private quietSince = 0;
  private place: Found | null = null;
  private seen: Uint8ClampedArray | null = null;
  private changes = 0;

  constructor(host: BuddyApp, screen: SharedScreen) { this.host = host; this.screen = screen; setInterval(() => this.watch(), 400); }

  /** Looks from close by. A second, wider look when it is not where he thought. */
  async find(show: Show): Promise<Found | null> {
    for (const part of [.36, .8]) {
      const crop = this.screen.closeUp(show.x, show.y, part);
      if (!crop) return null;
      const found = await fetch('/api/find', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Buddy': '1' }, body: JSON.stringify({ what: show.what, picture: crop.picture }), signal: AbortSignal.timeout(25_000) })
        .then((r) => (r.ok ? (r.json() as Promise<{ found: Found | null }>) : null)).catch(() => null);
      if (!found) return null;
      const f = found.found;
      if (f) return { x: crop.x + f.x * crop.width, y: crop.y + f.y * crop.height, width: f.width * crop.width, height: f.height * crop.height };
    }
    return null;
  }
  /** Goes there, unless you or he moved on in the meantime. Showing the wrong place would be worse than showing none. */
  async show(what: string, where: Promise<Found | null>, before: () => Promise<void>) {
    const mine = ++this.turn, place = await where;
    if (mine !== this.turn) return;
    if (!place) { this.onLost(what); return; }
    await before();
    if (mine !== this.turn) return;
    this.place = place;
    this.seen = null;
    this.changes = 0;
    this.arrived = this.quietSince = performance.now();
    this.showing = true;
    this.host.show(place);
    this.onChange(true);
  }
  end() {
    this.turn++;
    if (!this.showing) return;
    this.showing = false;
    this.place = null;
    this.host.unshow();
    this.onChange(false);
  }
  private watch() {
    if (!this.showing || !this.place) return;
    const now = performance.now();
    if (this.busy()) this.quietSince = now;
    if (now - this.quietSince > 7000 || !this.screen.on) return this.end();
    // You scrolled, or changed what he shows: then his thread would point at the wrong thing.
    const look = this.sample();
    if (!look) return;
    if (!this.seen) { if (now - this.arrived > 1300) this.seen = look; return; }
    let different = 0;
    for (let i = 0; i < look.length; i += 4) if (Math.abs(look[i]! - this.seen[i]!) + Math.abs(look[i + 1]! - this.seen[i + 1]!) + Math.abs(look[i + 2]! - this.seen[i + 2]!) > 60) different++;
    this.changes = different / (look.length / 4) > .08 ? this.changes + 1 : 0;
    if (this.changes >= 2) this.end();
  }
  private arrived = 0;
  /** The app says when he is there and his thread goes out. */
  there() { this.quietSince = this.arrived = performance.now(); this.seen = null; }
  private sample() {
    const v = this.screen.picture, p = this.place!;
    if (!v?.videoWidth) return null;
    const g = pixels.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(v, p.x * v.videoWidth, p.y * v.videoHeight, Math.max(2, p.width * v.videoWidth), Math.max(2, p.height * v.videoHeight), 0, 0, 48, 32);
    return g.getImageData(0, 0, 48, 32).data;
  }
}
