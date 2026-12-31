/** His thread of light: one line that changes shape to show what he is doing. */
export const POINTS = 220;
export type Figure = 'coil' | 'ring' | 'lens' | 'loop' | 'wave' | 'rest' | 'check' | 'ask';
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

/** Where the point u (0 to 1) of a figure is at time t, in seconds. z is towards you. */
export function figure(name: Figure, u: number, t: number, loud: number, voice: number[]): Point {
  switch (name) {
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
  }
}
/** In these figures the line closes on itself, so its ends don't fade. */
export const CLOSED: Partial<Record<Figure, boolean>> = { ring: true, loop: true };
