/** His thread of light: one line that changes shape to show what he is doing. */
export const POINTS = 220;
export type Figure = 'work' | 'coil' | 'ring' | 'lens' | 'loop' | 'wave' | 'rest' | 'check' | 'ask' | 'heart' | 'star' | 'bang' | 'spiral' | 'note' | 'cup' | 'aim' | 'lock';
export type Point = [x: number, y: number, z: number];
const TAU = Math.PI * 2;

/** Walks along straight lines at an even pace. */
function path(corners: [number, number][], u: number): Point {
  const lengths = corners.slice(1).map((c, i) => Math.hypot(c[0] - corners[i]![0], c[1] - corners[i]![1]));
  let left = u * lengths.reduce((a, b) => a + b, 0);
  for (let i = 0; i < lengths.length; i++) {
    if (left <= lengths[i]! || i === lengths.length - 1) {
      const k = Math.min(1, left / lengths[i]!), a = corners[i]!, b = corners[i + 1]!;
      return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, 0];
    }
    left -= lengths[i]!;
  }
  return [0, 0, 0];
}
const QUESTION: [number, number][] = [
  ...Array.from({ length: 19 }, (_, i): [number, number] => { const a = Math.PI * (1.05 - i / 18 * 1.45); return [Math.cos(a) * .125, .15 + Math.sin(a) * .125]; }),
  [.02, .0], [0, -.04], [0, -.1],
];

const STAR = Array.from({ length: 11 }, (_, i): [number, number] => { const a = Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? .115 : .27; return [Math.cos(a) * r, Math.sin(a) * r]; });
const round = (x: number, y: number, rx: number, ry: number, from: number, to: number, n = 16) => Array.from({ length: n + 1 }, (_, i): [number, number] => { const a = from + (to - from) * i / n; return [x + Math.cos(a) * rx, y + Math.sin(a) * ry]; });
const NOTE: [number, number][] = [...round(-.075, -.15, .075, .055, 0, TAU), [0, .2], [.05, .15], [.13, .1], [.14, .02]];
const CUP: [number, number][] = [[-.17, .1], [-.16, -.08], ...round(-.09, -.09, .07, .07, Math.PI, Math.PI * 1.5, 6), ...round(.05, -.09, .07, .07, -Math.PI / 2, 0, 6), [.13, .06], ...round(.13, 0, .085, .06, Math.PI / 2, -Math.PI / 2, 10), [.13, .1], [-.17, .1]];

/** At work his eyes go along line after line, like reading: in small steps to the right, then quickly back. From -1 to 1 */
export function reading(t: number) {
  const p = (t / 2.3) % 1, steps = 4, k = p / .86 * steps, n = Math.min(steps - 1, Math.floor(k)), f = Math.min(1, (k - n) / .35);
  return p < .86 ? -1 + 2 * (n + f * f * (3 - 2 * f)) / steps : Math.cos((p - .86) / .14 * Math.PI);
}
/** At work a spark runs along his thread, again and again. How bright it is at the point u, from 0 to 1 */
export function spark(u: number, t: number) {
  const head = (t / 1.7) % 1.35, behind = head - u;
  return behind < 0 ? Math.exp(-((behind / .018) ** 2)) : Math.exp(-behind / .13);
}
/** Where the point u (0 to 1) of a figure is at time t, in seconds. z is towards you. */
export function figure(name: Figure, u: number, t: number, loud: number, voice: number[]): Point {
  switch (name) {
    // At work he is still himself, only closer together and quicker.
    case 'work': { const [x, y, z] = figure('coil', u, t * 2.1, 0, []); return [x * .86, y * .86, z]; }
    // At ease he winds around his eyes, never twice the same way
    case 'coil': {
      const a = TAU * 2.35 * u + t * .42, lean = 1.12 * Math.sin(TAU * u * .9 + t * .31), turn = u * 2.4 + t * .13;
      const r = .4 + .035 * Math.sin(a * 1.7 + t * .8), x = Math.cos(a) * r, y = Math.sin(a) * Math.cos(lean) * r;
      return [x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn), Math.sin(a) * Math.sin(lean)];
    }
    case 'ring': {
      const a = TAU * u - Math.PI / 2, r = .385 + loud * .05 + Math.sin(a * 5 + t * 9) * loud * .016;
      return [Math.cos(a) * r, Math.sin(a) * r, 0];
    }
    // Two turns that draw closer while he makes sure of your hand
    case 'aim': {
      const a = TAU * u * 2 + t * 5, r = .4 + .035 * Math.sin(a * .5 + t * 9);
      return [Math.cos(a) * r, Math.sin(a) * r * .94, Math.sin(a * .5) * .4];
    }
    // Locked: three turns on top of each other, one firm ring
    case 'lock': {
      const a = TAU * u * 3 - Math.PI / 2 + t * .5;
      return [Math.cos(a) * .335, Math.sin(a) * .335, 0];
    }
    case 'lens': {
      const a = TAU * u * 2 + t * 1.6, step = Math.min(1, Math.max(0, (u - .38) / .24)), r = .295 + .07 * step * step * (3 - 2 * step) + Math.sin(t * 5) * .008;
      return [Math.cos(a) * r, Math.sin(a) * r, 0];
    }
    case 'loop': {
      const a = TAU * u, d = 1 + Math.sin(a) ** 2;
      return [.47 * Math.cos(a) / d, .5 * Math.sin(a) * Math.cos(a) / d, Math.sin(a) * .8];
    }
    case 'wave': {
      const x = u * 2 - 1, i = Math.abs(x) * (voice.length - 1), n = Math.floor(i);
      const k = (1 - Math.cos((i - n) * Math.PI)) / 2, v = (voice[n] ?? 0) + ((voice[n + 1] ?? 0) - (voice[n] ?? 0)) * k, ends = 1 - x ** 4;
      return [x * .56, -.27 + (Math.sin(x * 11 + t * 8) * .1 + Math.sin(x * 19 - t * 12) * .045) * v * ends, 0];
    }
    case 'rest': return [(u - .5) * .56, -.19 + Math.sin(u * 5 + t * .9) * .012, 0];
    case 'check': return path([[-.19, .0], [-.062, -.132], [-.045, -.142], [-.028, -.132], [.23, .18]], u);
    case 'ask': return path(QUESTION, u);
    case 'heart': { const a = TAU * u + Math.PI, s = .0165 * (1 + Math.max(0, Math.sin(t * 6)) * .07); return [16 * Math.sin(a) ** 3 * s, (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) * s + .02, 0]; }
    case 'star': { const p = path(STAR, u), a = Math.sin(t * 2.2) * .16; return [p[0] * Math.cos(a) - p[1] * Math.sin(a), p[0] * Math.sin(a) + p[1] * Math.cos(a), 0]; }
    case 'bang': return [0, .27 - u * .32, 0];
    case 'spiral': { const a = TAU * 3.2 * u - t * 3, r = .03 + u * .26; return [Math.cos(a) * r, Math.sin(a) * r, 0]; }
    case 'note': return path(NOTE, u);
    case 'cup': return path(CUP, u);
  }
}
/** In these figures the line closes on itself, so its ends don't fade. */
export const CLOSED: Partial<Record<Figure, boolean>> = { ring: true, lock: true, loop: true, heart: true, star: true, cup: true };
