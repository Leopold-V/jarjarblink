/** Decides when a look is worth it, so he notices things without watching every second. */
export class Watcher {
  private sent: Uint8Array | null = null;
  private latest: Uint8Array | null = null;
  private last = -Infinity;
  private stillSince = 0;
  private changedSince: number | null = null;
  private gap: number;
  private first: number;
  private enough: number;

  /** first: shortest time between looks, enough: how much of the picture must change (0 to 255). */
  constructor(first = 5000, enough = 7) { this.first = this.gap = first; this.enough = enough; }

  update(picture: Uint8Array, now: number): boolean {
    const moving = this.latest ? difference(this.latest, picture) > this.enough * .45 : false;
    this.latest = picture;
    if (moving) this.stillSince = now;
    const change = this.sent ? difference(this.sent, picture) : 255;
    if (change < this.enough) this.changedSince = null; else this.changedSince ??= now;
    // Something big shortens the wait.
    const wait = change > this.enough * 3 ? Math.min(this.gap, this.first) : this.gap;
    if (now - this.last < wait) return false;
    // Wait until the movement ends, so he sees the result and not a blur. But not forever.
    if (this.changedSince !== null) return now - this.stillSince > 450 || now - this.changedSince > 3000;
    return now - this.last > 60_000;
  }
  /** Changes how often he looks, without losing what he has seen. */
  tune(first: number, enough: number) { this.first = this.gap = first; this.enough = enough; }
  looked(now: number) { this.sent = this.latest; this.last = now; this.changedSince = null; }
  /** Nothing to say several times in a row: look less often. */
  result(interesting: boolean) { this.gap = interesting ? this.first : Math.min(20_000, this.gap * 1.5); }
  /** Look as soon as possible. */
  now() { this.last = -Infinity; this.sent = null; this.gap = this.first; }
}
function difference(a: Uint8Array, b: Uint8Array) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i]! - b[i]!);
  return sum / a.length;
}

const canvas = typeof document === 'undefined' ? null : Object.assign(document.createElement('canvas'), { width: 48, height: 32 });
/** A tiny copy of a picture, only used to notice change on this computer. */
export function sketch(video: HTMLVideoElement): Uint8Array {
  const g = canvas!.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(video, 0, 0, 48, 32);
  const d = g.getImageData(0, 0, 48, 32).data, out = new Uint8Array(4608);
  // All three colours count: a blue cup on a grey wall can be exactly as bright as the wall.
  for (let i = 0; i < 4608; i++) out[i] = d[Math.floor(i / 3) * 4 + (i % 3)]!;
  return out;
}
