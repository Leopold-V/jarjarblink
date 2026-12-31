import { expect, test } from 'vitest';
import { fit } from '../src/fit.ts';

const W = 960, H = 540, none = { left: false, top: false, right: false, bottom: false };
/** A dark page with "words": little upright strokes, 6 pixels apart, as wide and high as asked. */
function page() {
  const data = new Uint8Array(W * H * 4).fill(20);
  const dot = (x: number, y: number) => data.fill(230, (y * W + x) * 4, (y * W + x) * 4 + 4);
  return {
    p: { data, width: W, height: H },
    word(x: number, y: number, w: number, h = 9) { for (let i = 0; i < w; i += 6) for (let k = 0; k < h; k++) { dot(x + i, y + k); if (!k || k === h - 1) dot(x + i + 1, y + k); } },
    frame(x: number, y: number, w: number, h: number) { for (let i = 0; i <= w; i++) { dot(x + i, y); dot(x + i, y + h); } for (let i = 0; i <= h; i++) { dot(x, y + i); dot(x + w, y + i); } },
  };
}
const box = (l: number, t: number, r: number, b: number) => ({ x: l / W, y: t / H, width: (r - l) / W, height: (b - t) / H });
const pixels = (f: { x: number; y: number; width: number; height: number }) => [f.x * W, f.y * H, (f.x + f.width) * W, (f.y + f.height) * H].map(Math.round);

test('a block that is wider than his close-up is taken in whole, line by line', () => {
  const g = page();
  g.word(20, 100, 30); g.word(80, 100, 300); g.word(20, 100 + 14, 30);
  g.word(80, 114, 700); g.word(80, 128, 120); g.word(80, 142, 500);
  const f = fit(g.p, box(200, 99, 545, 152), { ...none, left: true, right: true }), [l, , r] = pixels(f);
  expect(l).toBeGreaterThan(74); expect(l).toBeLessThan(82);
  expect(r).toBeGreaterThan(770); expect(r).toBeLessThan(785);
  expect(f.lines).toHaveLength(4);
  expect(f.lines!.map((x) => Math.round(x.right * W / 100))).toEqual([4, 8, 2, 6]);
});
test('his thread knows how much room there is between two lines', () => {
  const g = page();
  for (let i = 0; i < 3; i++) g.word(80, 100 + i * 14, 300);
  const f = fit(g.p, box(78, 113, 384, 124), none);
  expect(Math.round(f.above! * H)).toBeLessThan(6);
  expect(Math.round(f.below! * H)).toBeLessThan(6);
  expect(f.lines).toBeUndefined();
});
test('a cell or a button keeps its border, and its neighbours stay out', () => {
  const g = page();
  g.frame(100, 100, 80, 20); g.frame(188, 100, 80, 20); g.word(110, 105, 50); g.word(198, 105, 50);
  expect(pixels(fit(g.p, box(188, 100, 268, 120), none))).toEqual([188, 100, 268, 120]);
  const [l, , r] = pixels(fit(g.p, box(192, 103, 264, 117), none));
  expect(l).toBeGreaterThanOrEqual(188); expect(r).toBeLessThanOrEqual(268);
});
test('an edge through a word moves to its end, but not to the next column', () => {
  const g = page();
  g.word(100, 100, 120); g.word(300, 100, 120);
  const [l, , r] = pixels(fit(g.p, box(130, 98, 181, 111), none));
  expect(l).toBeGreaterThan(90); expect(l).toBeLessThan(102);
  expect(r).toBeGreaterThan(213); expect(r).toBeLessThan(230);
});
test('on a busy picture or an empty page it keeps what the AI said', () => {
  const g = page(), empty = box(300, 200, 500, 300);
  expect(pixels(fit(g.p, empty, none))).toEqual([300, 200, 500, 300]);
  for (let i = 0; i < g.p.data.length; i++) g.p.data[i] = (i * 7919) % 251;
  const [l, t, r, b] = pixels(fit(g.p, box(300, 200, 400, 230), none));
  expect([l, r]).toEqual([300, 400]);
  expect(Math.abs(t! - 200) + Math.abs(b! - 230)).toBeLessThan(4);
});
