// People at their desk, as a webcam and its hand model might report them: wrong for several pictures in a row, and not
// always sure. The chances are estimates, because no recordings of real hands were at hand. They are the same for before and after.
import type { Sight } from '../src/eyes.ts';
import { Hands, Lips } from '../src/person.ts';
import { Grab, Swing } from '../src/presence.ts';
import { rng } from './hands.ts';

type HandSight = Extract<Sight, { kind: 'hand' }>;
type Seen = { hand: HandSight; jaw: number; /** With the microphone on */ talking: boolean };
export const FACE = { x: 0, y: -.1, w: .17, h: .3 };
const FINGERS: Record<string, number> = { Open_Palm: 4, Closed_Fist: 0, Thumb_Up: 0, Thumb_Down: 0, Victory: 2, ILoveYou: 2, Pointing_Up: 1 };
const gone: HandSight = { kind: 'hand', hand: null, sign: '', fingers: 0, score: 0, up: false };

/** What the model makes of a hand. It stays with one answer for a few pictures. likely: chance of each sign, the rest is none. */
function model(r: () => number, likely: Record<string, number>, sure: [number, number], upright: number) {
  let until = 0, sign = '', score = 0, up = true, fingers = 0;
  return (t: number, x: number, y: number, size: number): HandSight => {
    if (t > until) {
      let p = r();
      sign = Object.keys(likely).find((k) => (p -= likely[k]!) < 0) ?? '';
      score = sure[0] + r() * (sure[1] - sure[0]);
      fingers = FINGERS[sign] ?? Math.floor(r() * 4);
      up = r() < upright;
      until = t + 60 + r() * 420;
    }
    return { kind: 'hand', hand: { x: x + (r() - .5) * .02, y: y + (r() - .5) * .02, size }, sign: score > .5 ? sign : '', fingers, score, up };
  };
}
type Scene = (r: () => number) => (t: number) => Seen;
const quietly = (hand: HandSight): Seen => ({ hand, jaw: .01, talking: false });
export const CASUAL: Record<string, Scene> = {
  typing: (r) => { const m = model(r, { Closed_Fist: .15, Open_Palm: .06, Thumb_Up: .05, Pointing_Up: .05 }, [.4, .8], .2); return (t) => quietly(Math.sin(t / 2300) > -.5 ? m(t, .15 * Math.sin(t / 700) + .1 * Math.sin(t / 130), .8 + .08 * Math.sin(t / 210), .2) : gone); },
  'talking with the hands': (r) => {
    const m = model(r, { Open_Palm: .4, Closed_Fist: .12, Victory: .05, Thumb_Up: .05 }, [.4, .9], .6), f = 4 + r() * 5, a = .12 + r() * .2;
    return (t) => { const on = Math.sin(t / 1900) > -.4; return { hand: on ? m(t, .35 * Math.sin(t / 1700) + a * Math.sin(t / 1000 * f), .45 + .22 * Math.sin(t / 1000 * f * .8 + 1), .24) : gone, jaw: on ? .12 + .12 * Math.sin(t / 45) * Math.sin(t / 310) : .01, talking: on }; };
  },
  // The hard case: he can't know that you talk, because the microphone is off and he doesn't see your lips move.
  'the same, unheard': (r) => { const talk = CASUAL['talking with the hands']!(r); return (t) => quietly(talk(t).hand); },
  'pen in the hand': (r) => { const m = model(r, { Closed_Fist: .25, Pointing_Up: .2, Thumb_Up: .12, Victory: .04 }, [.4, .75], .5); return (t) => quietly(m(t, .45 + .05 * Math.sin(t / 400), .5 + .2 * Math.sin(t / 2600), .17)); },
  'hand at the chin': (r) => { const m = model(r, { Closed_Fist: .5, Open_Palm: .06, Thumb_Up: .08 }, [.5, .95], .9); return (t) => quietly(t % 20_000 < 15_000 ? m(t, .06, .22 + .01 * Math.sin(t / 900), .2) : gone); },
  'drinking from a cup': (r) => { const m = model(r, { Thumb_Up: .3, Closed_Fist: .3 }, [.45, .85], .7); return (t) => { const p = t % 12_000; return quietly(p > 4000 ? gone : m(t, .25 - .2 * Math.sin(p / 4000 * Math.PI), .95 - .8 * Math.sin(p / 4000 * Math.PI) ** .5, .22)); }; },
  'scratching, hair, glasses': (r) => { const m = model(r, { Open_Palm: .2, Closed_Fist: .15, Victory: .08, Pointing_Up: .1 }, [.4, .8], .9); return (t) => { const p = t % 10_000; return quietly(p > 2200 ? gone : m(t, .16 + .05 * Math.sin(t / 90), .7 - .9 * Math.sin(p / 2200 * Math.PI), .21)); }; },
};
/** Something meant for him, beginning at 1 s */
export const MEANT: Record<string, { want: string; is: Scene }> = {
  ...Object.fromEntries((['Open_Palm', 'Thumb_Up', 'Thumb_Down', 'ILoveYou'] as const).map((sign) => [sign, { want: `sign ${sign}`, is: (r) => { const m = model(r, { [sign]: .85 }, [.6, .95], .97), x = .5 + r() * .15, y = r() * .3; return (t) => quietly(t < 1000 || t > 2700 ? gone : m(t, x, y, .25)); } } satisfies { want: string; is: Scene }])),
  waving: { want: 'wave', is: (r) => { const m = model(r, { Open_Palm: .7 }, [.5, .9], .95), f = 9 + r() * 4; return (t) => quietly(t < 1000 || t > 3200 ? gone : m(t, .5 + .22 * Math.sin(t / 1000 * f), 0, .25)); } },
  'taking hold': { want: 'grab', is: (r) => { const m = model(r, { Closed_Fist: .85 }, [.6, .95], .9); return (t) => quietly(t < 1000 || t > 3000 ? gone : m(t, .45 + Math.max(0, t - 1900) * .0002, .25, .18)); } },
};

/** How main.ts used what he saw before: one picture above 0.5 was enough, and every hand was for him. */
export class Before {
  private sign = ''; private since = 0; private fired = false; private handAt = -Infinity; private thing: { x: number; y: number; t: number } | null = null; private quiet = 0;
  private wave = new Swing(.08, 2, 1500); private grab = new Grab();
  update(s: HandSight, t: number): string[] {
    const h = s.hand, g = this.grab.update(h, s.sign, t, s.fingers);
    if (this.grab.holding || g.event) { this.handAt = t; return g.event === 'grab' ? ['grab'] : []; }
    const waved = this.wave.update(h && !s.sign.startsWith('Thumb') ? h.x : null, t);
    if (s.sign !== this.sign) { this.sign = s.sign; this.since = t; this.fired = false; }
    const sign = s.sign && !this.fired && t - this.since >= 350;
    if (sign) this.fired = true;
    if (!h) { this.thing = null; return []; }
    const out = t - this.handAt > 1500 ? ['look'] : [];
    this.handAt = t;
    if (waved) return [...out, 'wave'];
    if (sign) return s.sign === 'Pointing_Up' ? out : [...out, `sign ${s.sign}`];
    if (s.sign || h.size < .28) { this.thing = null; return out; }
    if (!this.thing || Math.hypot(h.x - this.thing.x, h.y - this.thing.y) > .16) this.thing = { x: h.x, y: h.y, t };
    if (t - this.thing.t > 1300 && t > this.quiet) { this.quiet = t + 20_000; out.push('show'); }
    return out;
  }
}
/** And how it uses them now */
export class After {
  private hands = new Hands(); private lips = new Lips(); private grab = new Grab(); private handAt = -Infinity;
  private mic: boolean;
  constructor(mic = true) { this.mic = mic; }
  update(s: HandSight, t: number, seen: Seen): string[] {
    const lips = this.lips.update(seen.jaw, t), m = this.hands.update(s, FACE, t, { talking: this.mic ? seen.talking : lips });
    const mine = this.grab.holding || m.fist, g = this.grab.update(mine ? s.hand : null, mine ? s.sign : '', t, s.fingers);
    if (this.grab.holding || g.event) { this.handAt = t; return g.event === 'grab' ? ['grab'] : []; }
    if (!s.hand || !(m.raised || m.sign || m.waved)) return [];
    const out = t - this.handAt > 1500 ? ['look'] : [];
    this.handAt = t;
    if (m.waved) out.push('wave');
    else if (m.sign && m.sign !== 'Pointing_Up') out.push(`sign ${m.sign}`);
    else if (m.showing) out.push('show');
    return out;
  }
}
/** Plays a scene and lists everything he does. fps: pictures of the hand in a second */
export function play(scene: Scene, who: { update(s: HandSight, t: number, seen: Seen): string[] }, seed: number, fps: number, ms = 60_000) {
  const r = rng(seed), at = scene(r), out: string[] = [];
  for (let t = 0; t < ms; t += 1000 / fps) { const seen = at(t); out.push(...who.update(seen.hand, t, seen)); }
  return out;
}

/** You at your desk in a tiny picture, as live vision compares them. Hands and their sleeves are lighter than you. */
const WIDE = 48, HIGH = 32;
export function picture(r: () => number, hand: { x: number; y: number; size: number } | null, cup = false): Uint8Array {
  const out = new Uint8Array(WIDE * HIGH * 3);
  for (let y = 0; y < HIGH; y++) for (let x = 0; x < WIDE; x++) {
    // What he sees is mirrored, the picture is not.
    const hx = hand ? (1 - hand.x) / 2 * WIDE : 0, hy = hand ? (1 + hand.y) / 2 * HIGH : 0, half = hand ? hand.size / 2 * WIDE * .8 : 0;
    const on = !!hand && Math.abs(x - hx) < half && y > hy - hand.size / 2 * HIGH, mug = cup && x > 4 && x < 14 && y > 20;
    const v = mug ? 220 : on ? 190 : Math.abs(x - 24) < 9 && y > 8 ? 90 : 60;
    out.fill(Math.max(0, Math.min(255, v + (r() - .5) * 6)), (y * WIDE + x) * 3, (y * WIDE + x) * 3 + 3);
  }
  return out;
}
/** How often live vision looks in a minute of a scene. He finds nothing worth saying, unless `interesting`. */
export function looks(w: { update(p: Uint8Array, t: number, cover?: Uint8Array | null): boolean; looked(t: number): void; result(i: boolean): void }, scene: Scene, seed: number, cover: ((h: { x: number; y: number; size: number }[]) => Uint8Array | null) | null, interesting = false) {
  const r = rng(seed), at = scene(r), times: number[] = [];
  let hands: { x: number; y: number; size: number; t: number }[] = [];
  for (let t = 0; t < 60_000; t += 150) {
    const hand = at(t).hand.hand;
    // One picture in four, the hand is not found.
    if (hand && r() > .25) hands.push({ ...hand, t });
    if (t % 300) continue;
    hands = hands.filter((h) => t - h.t < 2000);
    if (w.update(picture(r, hand), t, cover?.(hands) ?? null)) { w.looked(t); w.result(interesting); if (t > 0) times.push(t); }
  }
  return times.length;
}
