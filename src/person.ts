import { HeldSign, Showing, Swing } from './presence.ts';
import type { Sight } from './eyes.ts';

/*
 * What can be seen of you, and what is meant for him. It is all worked out on this computer, from numbers that are
 * forgotten at once. Everything here has the name of something visible (smiling, turned away, a hand at the chin),
 * because he reacts to what you do and never guesses how you feel.
 */
type Look = Extract<Sight, { kind: 'face' }>['face'];
type HandSight = Extract<Sight, { kind: 'hand' }>;
/** Where your face is, from -1 to 1 like everything he sees. w and h are half its width and height. */
type Box = { x: number; y: number; w: number; h: number };

/** Around your face: a hand here scratches, holds up your chin or a cup, or puts your glasses right. */
function atFace(hand: { x: number; y: number; size: number }, f: Box, fist: boolean) {
  // A hand stretched out towards the camera may cover your face. It looks much larger than one that touches it.
  if (hand.size > f.w * (fist ? 1.8 : 2.5)) return false;
  return Math.abs(hand.x - f.x) < f.w * 1.3 + .05 && hand.y - f.y > -1.3 * f.h && hand.y - f.y < 1.5 * f.h;
}
/** Hands on a keyboard or a desk are at the bottom of the picture. */
const low = (f: Box | null) => (f ? Math.max(.5, Math.min(.8, f.y + f.h + .15)) : .5);

export type Meant = { /** Held up for you to see, not only passing by */ raised: boolean; /** At your face */ face: boolean; sign: string | null; waved: boolean; showing: boolean; /** A fist that may take hold of him */ fist: boolean };
/** Tells a hand that is shown to him from one that types, scratches, holds a pen or helps you talk. */
export class Hands {
  private held = new HeldSign();
  private fists = new HeldSign();
  private wave = new Swing(.14, 3, 2000);
  private thing = new Showing();
  private since: { x: number; y: number; t: number } | null = null;
  private up = false;
  private lastIn = -Infinity;
  private openAt = -Infinity;
  private fistAt = -Infinity;
  private ready = false;

  /** talking: you are, so your hands are talking too. speaking: he is, and a raised hand must stop him quickly. */
  update(s: HandSight, f: Box | null, now: number, { talking = false, speaking = false } = {}): Meant {
    const h = s.hand, score = s.score ?? 1, up = s.up ?? true, fist = s.sign === 'Closed_Fist';
    const face = !!h && !!f && atFace(h, f, fist || s.fingers === 0), clear = !!h && !face && h.size >= .1 && h.y < low(f);
    // A cup on its way to your mouth passes by. Something meant for him stops first, and may move after that.
    if (clear) { this.lastIn = now; if (!this.since || (!this.up && Math.hypot(h.x - this.since.x, h.y - this.since.y) > .15)) this.since = { x: h.x, y: h.y, t: now }; if (now - this.since.t >= 600) this.up = true; }
    else if (now - this.lastIn > 300) { this.since = null; this.up = false; }
    if (s.fingers >= 3 || s.sign === 'Open_Palm') this.openAt = now;
    const stop = speaking && s.sign === 'Open_Palm';
    // These signs point up when they are meant. A hand seen from above or from the side only looks like one.
    const sign = clear && h.size >= .13 && score >= (stop ? .5 : .6) && (up || fist || s.sign.startsWith('Thumb')) && !(talking && !stop && !s.sign.startsWith('Thumb')) ? s.sign : '';
    const shown = this.held.update(sign, now, stop ? 300 : talking ? 800 : fist ? 700 : 500, h);
    // To take hold of him, the fist has to be there first and wait a moment: one that flies past is not meant.
    if (this.fists.update(clear && fist && score >= .6 ? 'Closed_Fist' : '', now, talking ? 600 : 420, h, 3)) this.ready = true;
    if (clear && (fist || s.fingers === 0)) this.fistAt = now;
    if (now - this.fistAt > 300) this.ready = false;
    return {
      raised: this.up && !talking, face, sign: shown, fist: this.ready && clear,
      waved: this.wave.update(clear && up && !talking && !s.sign.startsWith('Thumb') && now - this.openAt < 400 ? h.x : null, now),
      // Something shown to him is closer to the camera than you are.
      showing: !shown && this.thing.update(clear && !talking && (!f || h.size > f.w * 1.8) ? h : null, s.sign, now),
    };
  }
}

/** How something is when you do nothing special. Learned in the first seconds, then followed slowly, for each person anew. */
export class Rest {
  at: number | null = null;
  private first: number[] = [];
  private from = 0;
  private last = 0;
  private down: number;
  private up: number;
  /** down, up: how slowly it follows a lower and a higher value, in ms */
  constructor(down: number, up: number) { this.down = down; this.up = up; }
  update(v: number, now: number): number | null {
    const dt = Math.min(250, now - this.last);
    this.last = now;
    if (this.at !== null) return (this.at += (v - this.at) * (1 - Math.exp(-dt / (v < this.at ? this.down : this.up))));
    if (!this.first.length) this.from = now;
    this.first.push(v);
    if (now - this.from < 3000 || this.first.length < 6) return null;
    return (this.at = this.first.sort((a, b) => a - b)[this.first.length >> 1]!);
  }
}

/** Notices that your lips move as in talking. Only needed while the microphone is off. */
export class Lips {
  private seen: { v: number; t: number }[] = [];
  private at = -Infinity;
  update(jaw: number, now: number): boolean {
    this.seen.push({ v: jaw, t: now });
    while (this.seen.length && now - this.seen[0]!.t > 1400) this.seen.shift();
    const n = this.seen.length, mean = this.seen.reduce((a, x) => a + x.v, 0) / n;
    if (n >= 4 && Math.sqrt(this.seen.reduce((a, x) => a + (x.v - mean) ** 2, 0) / n) > .04) this.at = now;
    return now - this.at < 600;
  }
}

/** A smile that is held, compared with your own face at rest: some faces always look a little like smiling. */
export class Smile {
  on = false;
  private rest = new Rest(4000, 90_000);
  private soft: number | null = null;
  private noise = 0;
  private sure = 0;
  private last = 0;
  private talkedAt = -Infinity;
  private endedAt = -Infinity;

  /** Returns true once, when a smile begins. facing: towards the screen. talking: then the mouth moves anyway. */
  update(v: number, facing: boolean, talking: boolean, now: number): boolean {
    const dt = Math.min(250, now - this.last), rest = this.rest.update(v, now);
    this.last = now;
    if (talking) this.talkedAt = now;
    this.soft = this.soft === null ? v : this.soft + (v - this.soft) * (1 - Math.exp(-dt / 250));
    if (!this.on) this.noise += (Math.abs(v - this.soft) - this.noise) * (1 - Math.exp(-dt / 4000));
    if (rest === null) return false;
    const more = this.soft - rest, enough = Math.max(Math.min(.28, (1 - rest) * .65), this.noise * 3);
    if (this.on) {
      if (more < enough * .5) { this.on = false; this.endedAt = now; this.sure = 0; }
      return false;
    }
    // The smoothed value lags behind, so a twitch that is already over must not go on counting.
    const counts = more > enough && v - rest > enough * .6 && facing && now - this.talkedAt > 800 && now - this.endedAt > 1500;
    this.sure = Math.max(0, this.sure + (counts ? dt : -dt * 1.5));
    if (this.sure < 800) return false;
    return (this.on = true);
  }
}

/**
 * quiet: you look up or aside, or hold your chin, and hardly move. Then he leaves you in peace.
 * turned: you are turned away, perhaps to somebody else.
 */
export class Posture {
  state: 'usual' | 'quiet' | 'turned' = 'usual';
  private up = new Rest(40_000, 40_000);
  private side = new Rest(40_000, 40_000);
  private sure = 0;
  private away = 0;
  private last = 0;
  private since = 0;
  private path: { x: number; y: number; t: number }[] = [];
  /** It went on too long to mean anything, such as a second screen. It has to end before it counts again. */
  private over = false;

  /** hand: at your face. busy: you talk or type. Returns how long you were turned away, at the moment you come back. */
  update(f: NonNullable<Look>, hand: boolean, busy: boolean, now: number): number | null {
    const dt = Math.min(250, now - this.last);
    this.last = now;
    this.path.push({ x: f.x, y: f.y, t: now });
    while (now - this.path[0]!.t > 1500) this.path.shift();
    const wide = (k: 'x' | 'y') => Math.max(...this.path.map((p) => p[k])) - Math.min(...this.path.map((p) => p[k]));
    const still = Math.max(wide('x'), wide('y')) < .09;
    this.away = Math.max(0, Math.min(1500, this.away + (f.facing ? -dt * 2.5 : dt)));
    const was = this.state, turned = was === 'turned' ? this.away > 0 : this.away >= 1500;
    let aside = false;
    if (f.looks && f.facing) {
      const up = this.up.update(f.looks.up, now), side = this.side.update(f.looks.side, now);
      aside = up !== null && side !== null && (f.looks.up - up > .25 || Math.abs(f.looks.side - side) > .3);
    }
    // A blink looks like a glance down, so one picture never decides.
    this.sure = busy || turned ? 0 : Math.max(0, Math.min(3500, this.sure + ((aside || hand) && still ? dt : -dt * 2)));
    const quiet = was === 'quiet' ? this.sure > 1500 : this.sure >= 2500;
    this.state = turned ? 'turned' : quiet ? 'quiet' : 'usual';
    if (this.state !== was) { this.since = now; this.over = false; }
    if (this.state !== 'usual' && now - this.since > (this.state === 'quiet' && !hand ? 25_000 : 60_000)) this.over = true;
    if (turned && was !== 'turned') this.turnedAt = now - 1500;
    return was === 'turned' && !turned ? now - this.turnedAt : null;
  }
  private turnedAt = 0;
  /** Whether he should hold back now */
  get holds() { return this.state !== 'usual' && !this.over; }
}

/** What he knows at the moment you smile */
export type Around = { facing: boolean; talking: boolean; /** ms since his last word */ silent: number; /** You share your screen */ screen: boolean };
/** What a smile belongs to. Right after his words it is for him, whatever is on the screen. */
export function belongs(a: Around): 'him' | 'screen' | 'nobody' {
  if (!a.facing || a.talking) return 'nobody';
  return a.silent < 6000 || !a.screen ? 'him' : 'screen';
}

/** Keeps the last few things he saw you do as plain facts, for a look that happens anyway. */
export class Facts {
  private kept: { text: string; at: number }[] = [];
  add(text: string, now: number) { this.kept = [...this.kept.filter((f) => f.text !== text), { text, at: now }].slice(-3); }
  /** Only what has just happened: older things would be taken for news. */
  recent(now: number) { return this.kept.filter((f) => now - f.at < 12_000).map((f) => `${Math.round((now - f.at) / 1000)} s ago: ${f.text}`); }
  clear() { this.kept = []; }
}
