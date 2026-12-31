type Spot = { x: number; y: number };
type Box = Spot & { width: number; height: number };

/** How far his middle stays from what he shows. His glow is about 180 wide, and it must not cover anything that matters. */
const ASIDE = 196, ABOVE = 168, EDGE = { x: 120, y: 110 };
/**
 * Where he goes to show something: next to it, on the side that is nearest to him. Beside it is better than above or below,
 * because his words stand above or below him. words: the side they must take, or null when any will do.
 */
export function beside(target: Box, him: Spot, area: Box): Spot & { words: 'up' | 'down' | null } {
  const keep = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
  const left = area.x + EDGE.x, right = area.x + area.width - EDGE.x, top = area.y + EDGE.y, bottom = area.y + area.height - EDGE.y;
  const cx = target.x + target.width / 2, cy = target.y + target.height / 2;
  const places = [
    { x: target.x + target.width + ASIDE, y: keep(cy, top, bottom), words: null, cost: 0 },
    { x: target.x - ASIDE, y: keep(cy, top, bottom), words: null, cost: 0 },
    { x: keep(cx, left, right), y: target.y + target.height + ABOVE, words: 'down' as const, cost: 500 },
    { x: keep(cx, left, right), y: target.y - ABOVE, words: 'up' as const, cost: 500 },
  ].filter((p) => p.x >= left && p.x <= right && p.y >= top && p.y <= bottom);
  const best = places.sort((a, b) => a.cost + Math.hypot(a.x - him.x, a.y - him.y) - b.cost - Math.hypot(b.x - him.x, b.y - him.y))[0];
  // It fills nearly the whole screen: he stays in a corner.
  return best ? { x: Math.round(best.x), y: Math.round(best.y), words: best.words } : { x: right, y: bottom, words: null };
}
/** Where his thread leaves him: at the edge of his eyes, towards what he shows. */
export function reach(him: Spot, target: Box): Spot {
  const x = target.x + target.width / 2 - him.x, y = target.y + target.height / 2 - him.y, l = Math.hypot(x, y) || 1;
  return { x: him.x + x / l * 100, y: him.y + y / l * 70 };
}
