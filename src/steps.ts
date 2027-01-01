import type { Found } from '../server/find.ts';

const W = 96, H = 54;
/** So many small squares must be different before it counts as something you did. Fewer is a blinking cursor or a clock. */
const FEW = 10, MANY = W * H * .04;
const LONGEST = 5000;
/** How long the screen must be calm, in ms. A new page is clearly a step done. A few letters may be the start of a word. */
const calm = (n: number) => (n >= MANY ? 350 : n >= FEW * 3 ? 600 : 1000);

/**
 * Notices on this computer that you did something, while he guides you step by step.
 * Everything is compared with the picture he answered to, so a click made while he was still talking is not lost.
 */
export class StepWatch {
  private base: Uint8Array | null = null;
  /** What he covered in the picture he answered to */
  then: Found[] = [];
  private last: Uint8Array | null = null;
  private stillSince = 0;
  private changedSince: number | null = null;
  private lookedAt = -Infinity;
  private gap = 0;
  /** The last change was a new page or something as large. */
  large = false;

  /** He has just looked. hidden: what he himself covered at that moment. */
  looked(picture: Uint8Array, hidden: Found[], now: number) {
    this.base = this.last = picture;
    this.then = hidden;
    this.stillSince = this.lookedAt = now;
    this.changedSince = null;
  }
  /** Nothing to do several times in a row, such as a video that plays: look less often. */
  result(step: boolean) { this.gap = step ? 0 : Math.min(15_000, Math.max(900, this.gap * 1.8)); }
  /** "look": you did something and the screen is calm again. "gone": so much is different that his thread points at nothing. */
  update(picture: Uint8Array, hidden: Found[], placeChanged: boolean, now: number): 'look' | 'gone' | null {
    if (!this.base || !this.last) return null;
    const all = [...this.then, ...hidden];
    if (different(this.last, picture, all) >= FEW / 2) this.stillSince = now;
    this.last = picture;
    const n = different(this.base, picture, all);
    this.large = n >= MANY;
    if (!placeChanged && n < FEW) { this.changedSince = null; return null; }
    this.changedSince ??= now;
    if (now - this.lookedAt >= this.gap && (now - Math.max(this.stillSince, this.changedSince) >= calm(n) || now - this.changedSince > LONGEST)) return 'look';
    return n >= MANY ? 'gone' : null;
  }
}
/** Did he cover this place himself? */
export const covered = (p: Found, by: Found[]) => by.some((h) => p.x + p.width > h.x && p.x < h.x + h.width && p.y + p.height > h.y && p.y < h.y + h.height);
function different(a: Uint8Array, b: Uint8Array, hidden: Found[]) {
  let n = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 3;
    if (Math.abs(a[i]! - b[i]!) + Math.abs(a[i + 1]! - b[i + 1]!) + Math.abs(a[i + 2]! - b[i + 2]!) < 40) continue;
    if (!hidden.some((h) => (x + 1) / W > h.x && x / W < h.x + h.width && (y + 1) / H > h.y && y / H < h.y + h.height)) n++;
  }
  return n;
}
/** What he and his thread cover: his window, and the way from there to what he shows. */
export function covers(him: Found | null, place: Found | null): Found[] {
  if (!him) return [];
  if (!place) return [him];
  const x = him.x + him.width / 2, y = him.y + him.height / 2, edge = .015;
  const l = Math.min(x, place.x - edge), t = Math.min(y, place.y - edge), r = Math.max(x, place.x + place.width + edge), b = Math.max(y, place.y + place.height + edge);
  return [him, { x: l, y: t, width: r - l, height: b - t }];
}
/** The points of a small picture (48 by 32) of this place that he does not cover himself. The picture leaves out a tenth on each side. */
export function uncovered(place: Found, hidden: Found[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < 48 * 32; i++) {
    const x = place.x + place.width * (.1 + .8 * ((i % 48) + .5) / 48), y = place.y + place.height * (.1 + .8 * (Math.floor(i / 48) + .5) / 32);
    if (!hidden.some((h) => x >= h.x && x <= h.x + h.width && y >= h.y && y <= h.y + h.height)) out.push(i);
  }
  return out;
}
const canvas = typeof document === 'undefined' ? null : Object.assign(document.createElement('canvas'), { width: W, height: H });
export function small(from: CanvasImageSource): Uint8Array {
  const g = canvas!.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(from, 0, 0, W, H);
  const d = g.getImageData(0, 0, W, H).data, out = new Uint8Array(W * H * 3);
  for (let i = 0, o = 0; i < d.length; i += 4) { out[o++] = d[i]!; out[o++] = d[i + 1]!; out[o++] = d[i + 2]!; }
  return out;
}
