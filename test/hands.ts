// Fast carrying and real throws, seen by a camera that is often wrong for several pictures in a row.
export function rng(seed: number) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
type G = { holding: boolean; carried: boolean; update(h: { x: number; y: number } | null, s: string, t: number, f?: number): { event: string | null; vx: number; vy: number } };
/** What the camera makes of the hand. blur: 0 to 1 */
function see(r: () => number, real: 'fist' | 'open', blur: number, mem: { left: number; f: number; lost: boolean }) {
  if (mem.left > 0) mem.left--;
  else if (r() < .06 + blur * .22) { mem.left = Math.floor(r() * 4); mem.lost = r() < .4; mem.f = real === 'fist' ? 1 + Math.floor(r() * 3) : Math.floor(r() * 3); return mem; }
  else return { lost: false, f: real === 'fist' ? (r() < .8 ? 0 : 1) : r() < .8 ? 4 : 3 };
  return mem;
}
const sign = (r: () => number, f: number, real: string) => (f === 0 && real === 'fist' && r() < .5 ? 'Closed_Fist' : f === 4 && r() < .6 ? 'Open_Palm' : '');
export function carry(g: G, seed: number, fps: number, hz: number, seconds = 6) {
  const r = rng(seed), mem = { left: 0, f: 0, lost: false }, dt = 1000 / fps;
  let t = 0;
  for (; t < 400; t += dt) g.update({ x: 0, y: 0 }, 'Closed_Fist', t, 0);
  for (const from = t; t < from + seconds * 1000; t += dt) {
    const p = (t - from) / 1000 * hz * 6.283, amp = .7, x = amp * Math.sin(p), v = Math.abs(Math.cos(p)) * hz / 1.5, s = see(r, 'fist', Math.min(1, v), mem);
    const e = g.update(s.lost ? null : { x: x + (r() - .5) * .02, y: .1 * Math.cos(p * 1.3) }, s.lost ? '' : sign(r, s.f, 'fist'), t, s.lost ? 0 : s.f);
    if (e.event === 'release') return (t - from) / 1000;
  }
  return null;
}
export function toss(g: G, seed: number, fps: number, ms: number) {
  const r = rng(seed), mem = { left: 0, f: 0, lost: false }, dt = 1000 / fps, reach = .85;
  let t = 0;
  for (; t < 400; t += dt) g.update({ x: -.45, y: 0 }, 'Closed_Fist', t, 0);
  const from = t, opens = ms * (.6 + r() * .35), stays = 250 + r() * 400;
  for (; t < from + ms + 1500; t += dt) {
    const k = (t - from) / ms, x = k < 1 ? -.45 + reach * (.5 - .5 * Math.cos(k * Math.PI)) : .4 - Math.min(.3, (k - 1) * .25), real = t - from > opens ? 'open' : 'fist', blur = k < 1 ? Math.min(1, Math.sin(k * Math.PI) * 420 / ms) : .1;
    const s = see(r, real, blur, mem), gone = t - from > ms + stays;
    const e = g.update(s.lost || gone ? null : { x: x + (r() - .5) * .02, y: 0 }, s.lost ? '' : sign(r, s.f, real), t, s.lost ? 0 : s.f);
    if (e.event === 'release') return { late: t - from - opens, speed: Math.hypot(e.vx, e.vy) };
  }
  return null;
}
