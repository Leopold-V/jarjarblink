import type { Found } from '../server/find.ts';

/** What his thread runs around, from 0 to 1 of the screen. lines: for a block of text, where each line begins and ends, from top to bottom. */
export type Fitted = Found & { /** Free space above and below, so that his thread can run in the middle of it. Left out where there is a border. */ above?: number; below?: number; lines?: { top: number; bottom: number; left: number; right: number }[] };
type Picture = { data: ArrayLike<number>; width: number; height: number };
export type Cut = { left: boolean; top: boolean; right: boolean; bottom: boolean };

/**
 * The AI says about where something is. What is really drawn there decides where his thread goes: it never cuts through a word,
 * and it takes in what was outside his close-up. Costs nothing, because it only looks at pixels on this computer.
 * cut: the sides where the thing ran out of the close-up, so it probably goes on.
 */
export function fit(p: Picture, f: Found, cut: Cut): Fitted {
  const W = p.width, H = p.height, d = p.data;
  let l = Math.round(f.x * W), t = Math.round(f.y * H), r = Math.round((f.x + f.width) * W), b = Math.round((f.y + f.height) * H);
  l = Math.max(1, l); t = Math.max(1, t); r = Math.min(W - 2, r); b = Math.min(H - 2, b);
  if (r - l < 4 || b - t < 4) return f;
  const start = { l, t, r, b };
  // Ink is where a pixel differs clearly from its neighbour. That works on dark, light and coloured backgrounds alike.
  const light = (i: number) => d[i]! * .3 + d[i + 1]! * .59 + d[i + 2]! * .11;
  const ink = (x: number, y: number) => { const i = (y * W + x) * 4, v = light(i); return Math.abs(v - light(i + 4)) > 26 || Math.abs(v - light(i + W * 4)) > 26; };
  /** 0: empty, 1: something is drawn there, 2: a line along all of it, such as the border of a cell or a button */
  // The corners don't count: there, the borders of the other two sides pass.
  const kind = (from: number, to: number, at: (v: number) => boolean): 0 | 1 | 2 => {
    let n = 0, run = 0, longest = 0;
    for (let v = from + 3; v <= to - 3; v++) if (at(v)) { n++; longest = Math.max(longest, ++run); } else run = 0;
    // In one piece: letters above each other are no border.
    return longest > (to - from - 6) * .7 ? 2 : n ? 1 : 0;
  };
  const row = (y: number) => kind(l, r, (x) => ink(x, y));
  // An upright line is only a side of something when there is a line across at its top or bottom. Otherwise it is a tall letter.
  let framed = false;
  for (let k = -4; k <= 4; k++) for (const y of [t + k, b + k]) if (y > 0 && y < H - 1 && row(y) === 2) framed = true;
  const column = (x: number) => { const k = kind(t, b, (y) => ink(x, y)); return k === 2 && !framed ? 1 : k; };
  const unit = H / 1080, block = b - t > 52 * unit;
  /** Moves one side outwards until it stands in a gap. When there is none within reach, it stays where it was. */
  const grow = (at: number, step: -1 | 1, end: number, look: (v: number) => 0 | 1 | 2, gap: number, reach: number) => {
    let clear = 0;
    // Between two letters it may well be right already. On top of a letter it certainly is not.
    if (!block && [0, 1, 2, 3].some((n) => look(at + step * n) === 0)) reach = Math.min(reach, 40);
    for (let v = at, n = 0; n <= reach; v += step, n++) {
      if (v <= 0 || v >= end - 1) return v - step;
      const k = look(v);
      if (k === 2) return n > 1 ? v - step * (clear + 1) : at;
      clear = k ? 0 : clear + 1;
      if (clear >= gap) return v - step * (clear - 1);
    }
    return at;
  };
  // Between words there is a small gap, between columns of a page a large one.
  const wide = block ? 17 * unit : Math.max(4, (b - t) * .4), across = (c: boolean) => (c ? W * .7 : block ? W * .3 : Math.max(40, (b - t) * 6)), down = (c: boolean) => (c ? H * .5 : 26 * unit);
  const line = 2 * unit, lines = 30 * unit;
  for (let i = 0; i < 2; i++) {
    t = grow(t, -1, H, row, cut.top ? lines : line, down(cut.top));
    b = grow(b, 1, H, row, cut.bottom ? lines : line, down(cut.bottom));
    l = grow(l, -1, W, column, wide, across(cut.left));
    r = grow(r, 1, W, column, wide, across(cut.right));
  }
  // Something that covers most of the screen now is not what he meant.
  if ((r - l) * (b - t) > W * H * .6) ({ l, t, r, b } = start);
  const free = (at: number, step: -1 | 1) => {
    let n = 0;
    while (n < 20 * unit && at + step * (n + 1) > 0 && at + step * (n + 1) < H - 1) { const k = row(at + step * (n + 1)); if (k === 2 && n < 2) return undefined; if (k) break; n++; }
    return n / H;
  };
  const back = (): Fitted => { const above = free(t, -1), below = free(b, 1); return { x: l / W, y: t / H, width: (r - l) / W, height: (b - t) / H, ...(above === undefined ? {} : { above }), ...(below === undefined ? {} : { below }) }; };
  if (!block) return back();
  // A block: leave out empty edges, then find its lines. Borders inside mean a table or a picture, which keeps its simple shape.
  const found: { top: number; bottom: number; left: number; right: number }[] = [];
  let open = -1, border = false;
  for (let y = t; y <= b + 1; y++) {
    const k = y > b ? 0 : row(y);
    if (k === 2) border = true;
    if (k && open < 0) open = y;
    if (!k && open >= 0) {
      let a = l, z = r;
      const drawn = (x: number) => { for (let v = open; v < y; v++) if (ink(x, v)) return true; return false; };
      while (a < r && !drawn(a)) a++;
      while (z > a && !drawn(z)) z--;
      if (y - open > 3 * unit && z > a) found.push({ top: open, bottom: y, left: a, right: z });
      open = -1;
    }
  }
  if (!found.length) return back();
  t = found[0]!.top; b = found.at(-1)!.bottom; l = Math.min(...found.map((x) => x.left)); r = Math.max(...found.map((x) => x.right));
  if (border || found.length < 2) return back();
  return { ...back(), lines: found.slice(0, 60).map((x) => ({ top: x.top / H, bottom: x.bottom / H, left: x.left / W, right: x.right / W })) };
}
