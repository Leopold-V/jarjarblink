/** Decides when a look is worth it, so he notices things without watching every second. */
export class Watcher {
  private sent: Uint8Array | null = null;
  private latest: Uint8Array | null = null;
  /** When each part last moved */
  private moved: Float64Array | null = null;
  /** Parts your hand covered when he looked: what is behind it is only known once it is gone. */
  private behind: Uint8Array | null = null;
  private cover: Uint8Array | null = null;
  private last = -Infinity;
  private stillSince = 0;
  private changedSince: number | null = null;
  private asked = false;
  private gap: number;
  private first: number;
  private enough: number;
  private calm: number;

  /**
   * first: shortest time between looks, enough: how much of the picture must change (0 to 255).
   * calm: how long a part must be still before it counts, in ms. Hands that type or talk never are.
   */
  constructor(first = 5000, enough = 7, calm = 0) { this.first = this.gap = first; this.enough = enough; this.calm = calm; }

  /** cover: 1 where your hands are, which is no news either */
  update(picture: Uint8Array, now: number, cover: Uint8Array | null = null): boolean {
    const before = this.latest, n = picture.length;
    this.latest = picture;
    this.cover = cover;
    let moving = 0, change = 0, settled = 0;
    if (this.calm && this.moved?.length !== n) this.moved = new Float64Array(n).fill(-Infinity);
    for (let i = 0; i < n; i++) {
      const v = picture[i]!, step = before ? Math.abs(before[i]! - v) : 0;
      if (this.calm && step > 12) this.moved![i] = now;
      if (cover?.[i]) continue;
      moving += step;
      if (this.behind?.[i] && this.sent) { this.sent[i] = v; this.behind[i] = 0; }
      const d = this.sent ? Math.abs(this.sent[i]! - v) : 255;
      change += d;
      if (!this.calm || now - this.moved![i]! >= this.calm) settled += d;
    }
    if (moving / n > this.enough * .45) this.stillSince = now;
    change /= n; settled /= n;
    if (change < this.enough) this.changedSince = null; else this.changedSince ??= now;
    // Something big shortens the wait.
    const wait = this.asked || change > this.enough * 3 ? Math.min(this.gap, this.first) : this.gap;
    if (now - this.last < wait) return false;
    if (this.asked) return true;
    // Wait until the movement ends, so he sees the result and not a blur. But not forever.
    if (this.changedSince !== null) {
      if (this.calm) return settled >= this.enough || (change > this.enough * 3 && now - this.changedSince > 10_000);
      return now - this.stillSince > 450 || now - this.changedSince > 3000;
    }
    return now - this.last > 60_000;
  }
  /** Changes how often he looks, without losing what he has seen. */
  tune(first: number, enough: number) { this.first = this.gap = first; this.enough = enough; }
  looked(now: number) { this.sent = this.latest?.slice() ?? null; this.behind = this.cover?.slice() ?? null; this.last = now; this.changedSince = null; this.asked = false; }
  /** Nothing to say several times in a row: look less often. */
  result(interesting: boolean) { this.gap = interesting ? this.first : Math.min(20_000, this.gap * 1.5); }
  /** Live vision was just switched on: look as soon as possible. */
  now() { this.last = -Infinity; this.sent = null; this.gap = this.first; }
  /** There is a reason to look, but never sooner than the shortest time between two looks. */
  ask() { this.asked = true; }
}

const WIDE = 48, HIGH = 32;
/** The parts of the small picture where your hands were lately, with the arms below them. */
export function handsIn(hands: { x: number; y: number; size: number }[]): Uint8Array | null {
  if (!hands.length) return null;
  const out = new Uint8Array(WIDE * HIGH * 3);
  for (const h of hands) {
    // His picture of you is mirrored, the one from the camera is not.
    const x = (1 - h.x) / 2, top = (1 + h.y) / 2 - h.size * .75 - .03, half = h.size * .7 + .03;
    for (let r = Math.max(0, Math.floor(top * HIGH)); r < HIGH; r++) for (let c = Math.max(0, Math.floor((x - half) * WIDE)); c < Math.min(WIDE, Math.ceil((x + half) * WIDE)); c++) out.fill(1, (r * WIDE + c) * 3, (r * WIDE + c) * 3 + 3);
  }
  return out;
}
const canvas = typeof document === 'undefined' ? null : Object.assign(document.createElement('canvas'), { width: WIDE, height: HIGH });
/** A tiny copy of a picture, only used to notice change on this computer. */
export function sketch(video: HTMLVideoElement): Uint8Array {
  const g = canvas!.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(video, 0, 0, WIDE, HIGH);
  const d = g.getImageData(0, 0, WIDE, HIGH).data, out = new Uint8Array(WIDE * HIGH * 3);
  // All three colours count: a blue cup on a grey wall can be exactly as bright as the wall.
  for (let i = 0; i < out.length; i++) out[i] = d[Math.floor(i / 3) * 4 + (i % 3)]!;
  return out;
}
