import { Glass, HALF, STRIDE, type EyeShape } from './glass.ts';
import type { Mood } from './reply.ts';
import { CLOSED, figure, POINTS, reading, spark, type Figure } from './thread.ts';

type Look = { top: string; bottom: string; w: number; h: number; arch: number; tilt: number; odd: number; head: number; lean: number };
/** Every mood is one shape of light. arch: bends the eyes up, tilt: leans them, odd: makes one larger, head: turns him. */
export const LOOKS: Record<Mood, Look> = {
  calm:      { top: '#b4f0ff', bottom: '#6ea6ff', w: .105, h: .165, arch: 0,    tilt: 0,    odd: 0,   head: 0,  lean: 0 },
  happy:     { top: '#ffe6b0', bottom: '#ff9a86', w: .165, h: .05,  arch: .085, tilt: 0,    odd: 0,   head: 2,  lean: .03 },
  curious:   { top: '#c2ffe6', bottom: '#46d2c4', w: .115, h: .165, arch: 0,    tilt: .06,  odd: .28, head: -6, lean: .05 },
  thinking:  { top: '#e0d2ff', bottom: '#8580ff', w: .052, h: .052, arch: 0,    tilt: 0,    odd: 0,   head: 3,  lean: -.02 },
  surprised: { top: '#ffffff', bottom: '#a9dcff', w: .15,  h: .2,   arch: 0,    tilt: 0,    odd: 0,   head: 0,  lean: -.05 },
  worried:   { top: '#ffd0b0', bottom: '#ff7482', w: .13,  h: .085, arch: .02,  tilt: -.32, odd: 0,   head: -3, lean: 0 },
  focused:   { top: '#fff3b4', bottom: '#f5b146', w: .145, h: .062, arch: 0,    tilt: .16,  odd: 0,   head: 0,  lean: .06 },
  sleepy:    { top: '#9db0d2', bottom: '#5c6c96', w: .15,  h: .011, arch: -.04, tilt: 0,    odd: 0,   head: 4,  lean: -.04 },
};
/** How he wakes up, in ms: a spark, a line that stretches out, then he winds up and opens his eyes. */
export const SPARK = 420, LINE = 1050, WAKE = 1750;
/** The furthest his thread can be pulled */
const TOW = .3;
const VOICE = 8, SMALL = .56;
export type Phase = 'idle' | 'listening' | 'thinking' | 'speaking';
type Move = { kind: 'nod' | 'shake' | 'sway' | 'wink' | 'flinch'; at: number };
const LENGTH: Record<Move['kind'], number> = { nod: 700, shake: 850, sway: 1500, wink: 460, flinch: 650 };
const TAU = Math.PI * 2;
/** In these signs his eyes stay, or become the dot. In the others they step aside. */
const WITH_EYES: Figure[] = ['ask', 'bang', 'lens', 'coil'];
const rgb = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255);

/** The first second of his thread: a point of light that grows, then stretches into a trembling line. */
function birth(u: number, age: number): [number, number, number] {
  const a = u * TAU * 3, r = .004 + .022 * Math.min(1, age / SPARK);
  if (age < SPARK) return [Math.cos(a) * r, Math.sin(a) * r, 0];
  const p = Math.min(1, (age - SPARK) / (LINE - SPARK) * 1.5);
  return [(u - .5) * 1.1 * p, Math.sin(u * 22 - age / 45) * .035 * (1 - p) * Math.sin(u * Math.PI), 0];
}

/** Moves like something with weight: quick, with a slight overshoot. */
class Spring {
  value: number;
  private speed = 0;
  private k: number;
  private damping: number;
  constructor(value: number, k: number, damping: number) { this.value = value; this.k = k; this.damping = damping; }
  to(goal: number, dt: number) {
    for (let left = dt / 1000; left > 0; left -= .008) {
      const s = Math.min(.008, left);
      this.speed += ((goal - this.value) * this.k - this.speed * this.damping) * s;
      this.value += this.speed * s;
    }
    return this.value;
  }
}

export class Face {
  mood: Mood = 'calm';
  phase: Phase = 'idle';
  /** The window that draws him. It changes when he floats, because hidden tabs stop drawing. */
  view: Window = window;
  /** Reads how loud each part of his voice is right now, from 0 to 1. Empty when he makes no sound. */
  voice: (() => number[]) | null = null;
  private glass = new Glass();
  private shape = Object.fromEntries((['w', 'h', 'arch', 'tilt', 'odd'] as const).map((k) => [k, new Spring(LOOKS.sleepy[k], 190, 17)])) as Record<'w' | 'h' | 'arch' | 'tilt' | 'odd', Spring>;
  /** The colour of his mood */
  get light() { return LOOKS[this.mood].bottom; }
  private top = rgb(LOOKS.sleepy.top);
  private bottom = rgb(LOOKS.sleepy.bottom);
  private gx = new Spring(0, 260, 25);
  private gy = new Spring(0, 260, 25);
  private roll = new Spring(0, 90, 13);
  private near = new Spring(0, 60, 12);
  private apart = new Spring(0, 70, 11);
  private target = { x: 0, y: 0, until: 0 };
  private wander = { x: 0, y: 0, next: 0 };
  private you = { tilt: 0, lean: 0, until: 0 };
  /** How he is pulled along while you carry him: his thread trails behind */
  private tow = { x: 0, y: 0, at: -Infinity };
  private px = new Spring(0, 150, 8.5);
  private py = new Spring(0, 150, 8.5);
  private grip = new Spring(0, 160, 15);
  held = false;
  /** His thread is out, showing something on your screen */
  lent = false;
  /** He is doing a job for you */
  busy = false;
  private out = 0;
  /** Your hand in the air: he sees a fist, holds on to it, or is losing it */
  private lock: 'none' | 'aim' | 'held' | 'lost' = 'none';
  private flash = 0;
  private warn = 0;
  /** Returns true at the moment he gets hold of your hand. */
  catch_(state: 'none' | 'aim' | 'held' | 'lost') {
    const caught = state === 'held' && this.lock !== 'held' && this.lock !== 'lost';
    this.lock = state;
    if (caught) this.flash = 1;
    return caught;
  }
  private hand = { x: 0, y: 0, glow: 0, until: 0 };
  private ripples: { x: number; y: number; at: number }[] = [];
  private mist = 1;
  private points = Array.from({ length: POINTS }, (_, i) => figure('rest', i / (POINTS - 1), 0, 0, []));
  private data = new Float32Array(POINTS * STRIDE);
  private open = 1;
  private own = .3;
  private signal: { figure: Figure; until: number } | null = null;
  private spots = [-1, 1].map(() => ({ x: 0, y: 0, w: .01, h: .01 }));
  private hide = new Spring(1, 120, 20);
  private blink = 0;
  private nextBlink = 2500;
  private level = 0;
  private word = 0;
  private bars = new Array<number>(VOICE).fill(0);
  private moves: Move[] = [];
  private start = performance.now();
  private prev = this.start;
  private still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(el: HTMLElement) {
    el.append(this.glass.canvas);
    this.set('calm');
    this.loop();
  }

  /** Plays his awakening. Returns how long it takes. */
  wake() {
    if (this.still) { this.start = -Infinity; return 0; }
    this.start = this.prev = performance.now();
    this.mist = 0;
    this.hide = new Spring(0, 120, 20);
    this.apart = new Spring(0, 70, 11);
    this.nextBlink = this.start + WAKE + 550;
    this.points.forEach((p, i) => { const [x, y, z] = birth(i / (POINTS - 1), 0); p[0] = x; p[1] = y; p[2] = z; });
    this.ripples = [{ x: 0, y: 0, at: this.start + LINE }];
    return WAKE;
  }
  set(mood: Mood) {
    this.mood = mood;
    document.documentElement.style.setProperty('--light', LOOKS[mood].top);
  }
  lookAt(x: number, y: number, ms = 1500) {
    // One bad number here would stay in his movement and break his whole face.
    if (!Number.isFinite(x + y)) return;
    const f = (v: number) => Math.max(-1, Math.min(1, v));
    this.target = { x: f(x), y: f(y), until: performance.now() + ms };
  }
  /** Follows the tilt of your head and leans in when you do. */
  mirror(tilt: number, lean: number) { if (Number.isFinite(tilt + lean)) this.you = { tilt, lean, until: performance.now() + 700 }; }
  /** Tells him how fast he is being carried, in pixels per millisecond. */
  carry(vx: number, vy: number) {
    if (!Number.isFinite(vx + vy) || this.still) return;
    const speed = Math.hypot(vx, vy), k = speed ? TOW * Math.tanh(speed * .8) / speed : 0;
    this.tow = { x: vx * k, y: -vy * k, at: performance.now() };
  }
  /** Thrown: he turns over once or twice, always ending upright. */
  tumble(speed: number) {
    if (this.still) return;
    const turns = Math.min(2, Math.max(1, Math.round(Math.abs(speed) * .55)));
    this.roll360 = { turns: turns * Math.sign(speed), at: performance.now(), ms: 520 + turns * 330 };
  }
  private roll360 = { turns: 0, at: -Infinity, ms: 1 };
  /** Your hand leaves a glow next to him, from -1 to 1 in both directions. */
  touch(x: number, y: number) {
    if (!Number.isFinite(x + y)) return;
    const fresh = performance.now() > this.hand.until + 500;
    const goal = { x: x * HALF.x, y: -y * HALF.y };
    this.hand.x = fresh ? goal.x : this.hand.x + (goal.x - this.hand.x) * .55;
    this.hand.y = fresh ? goal.y : this.hand.y + (goal.y - this.hand.y) * .55;
    this.hand.until = performance.now() + 260;
    if (fresh) this.ripple(x, y);
  }
  ripple(x: number, y: number) { if (Number.isFinite(x + y)) this.ripples.push({ x: x * HALF.x, y: -y * HALF.y, at: performance.now() }); }
  hear(level: number) { this.level = Math.max(this.level, level); }
  sayWord() { this.word = .6 + Math.random() * .4; }
  play(kind: Move['kind']) { if (!this.moves.some((m) => m.kind === kind)) this.moves.push({ kind, at: performance.now() }); }
  /** Draws a sign with his thread for a moment: a check, a question mark, or a lens while he looks. */
  sign(figure: Figure, ms: number) { this.signal = { figure, until: performance.now() + ms }; }
  /** Moves the drawing loop to another window. */
  moveTo(view: Window) { this.view = view; this.set(this.mood); this.ripple(0, 0); this.loop(); }

  private token = 0;
  private loop() {
    const token = ++this.token;
    this.prev = performance.now();
    const step = () => { if (token !== this.token) return; this.draw(performance.now()); this.view.requestAnimationFrame(step); };
    step();
  }

  private draw(t: number) {
    const dt = Math.min(120, t - this.prev);
    this.prev = t;
    const age = t - this.start, waking = age < WAKE, goal = LOOKS[waking ? 'sleepy' : this.mood], ease = 1 - Math.exp(-dt / 200);
    const w = this.shape.w.to(goal.w, dt), h = this.shape.h.to(goal.h, dt), arch = this.shape.arch.to(goal.arch, dt), tilt = this.shape.tilt.to(goal.tilt, dt), odd = this.shape.odd.to(goal.odd, dt);
    rgb(goal.top).forEach((v, i) => (this.top[i]! += (v - this.top[i]!) * ease));
    rgb(goal.bottom).forEach((v, i) => (this.bottom[i]! += (v - this.bottom[i]!) * ease));

    // Asleep, he turns to mist.
    const asleep = !waking && !this.busy && goal === LOOKS.sleepy;
    this.mist += ((asleep ? 1 : 0) - this.mist) * (1 - Math.exp(-dt / (asleep ? 1400 : 380)));
    if (this.signal && t > this.signal.until) this.signal = null;
    const sign = this.signal?.figure ?? null, seconds = t / 1000;

    const thinking = this.phase === 'thinking', working = this.busy && !waking && !sign && !thinking && this.phase !== 'speaking' && this.lock === 'none' && this.level < .12;
    let aim: { x: number; y: number };
    if (thinking) aim = { x: 0, y: 0 };
    else if (t < this.target.until) aim = this.target;
    else if (working) aim = { x: this.still ? 0 : reading(seconds) * .62, y: .3 };
    else {
      if (t > this.wander.next) {
        const straight = Math.random() < .65;
        this.wander = { x: straight ? 0 : Math.random() * 1.2 - .6, y: straight ? 0 : Math.random() * .7 - .35, next: t + 1300 + Math.random() * 3000 };
      }
      aim = waking ? { x: 0, y: 0 } : asleep ? { x: 0, y: .2 } : this.wander;
    }
    const gx = this.gx.to(aim.x, dt), gy = this.gy.to(aim.y, dt);

    const towed = t - this.tow.at < 70 ? this.tow : { x: 0, y: 0 };
    const tug = { x: this.px.to(towed.x, dt), y: this.py.to(towed.y, dt) }, strain = Math.min(1, Math.hypot(tug.x, tug.y) / TOW), grip = this.grip.to(this.held || strain > .3 ? 1 : 0, dt);

    let nod = 0, shake = 0, sway = 0, wink = 0, flinch = 0;
    this.moves = this.moves.filter((m) => {
      const p = (t - m.at) / LENGTH[m.kind];
      if (p >= 1) return false;
      const fade = Math.sin(p * Math.PI);
      if (m.kind === 'nod') nod = Math.sin(p * Math.PI * 3) * fade;
      if (m.kind === 'shake') shake = Math.sin(p * Math.PI * 4) * fade;
      if (m.kind === 'sway') sway = Math.sin(p * Math.PI * 5) * fade;
      if (m.kind === 'wink') wink = fade;
      if (m.kind === 'flinch') flinch = fade;
      return true;
    });
    const you = t < this.you.until ? this.you : { tilt: 0, lean: 0 };
    const roll = this.roll.to(goal.head + you.tilt * .7, dt), near = this.near.to(goal.lean + you.lean * .1 - flinch * .06, dt);

    if (t > this.nextBlink) { this.blink = 1; this.nextBlink = t + (Math.random() < .12 ? 240 : 2600 + Math.random() * 4200); }
    this.blink = Math.max(0, this.blink - dt / 190);
    const b = this.still || thinking ? 0 : Math.sin(this.blink * Math.PI);
    this.level *= Math.exp(-dt / 160);
    this.word *= Math.exp(-dt / 170);
    const loud = this.phase === 'listening' ? this.level : 0;

    const heard = this.phase === 'speaking' ? (this.voice?.() ?? []) : [];
    const beat = heard.length ? Math.max(...heard) : 0;
    this.bars = this.bars.map((v, i) => {
      const to = this.phase === 'speaking' ? (heard.length ? heard[Math.round(i / (VOICE - 1) * (heard.length - 1))]! : this.word * (1 - i / VOICE)) : 0;
      return v + (to - v) * (1 - Math.exp(-dt / 45));
    });
    this.hand.glow += ((t < this.hand.until ? 1 : 0) - this.hand.glow) * (1 - Math.exp(-dt / 130));
    this.ripples = this.ripples.filter((r) => t - r.at < 2200);
    const waves = this.still ? [] : this.ripples.filter((r) => t >= r.at).map((r) => ({ x: r.x, y: r.y, age: (t - r.at) / 1000 }));

    // What the thread is showing now
    const lock = this.lock === 'none' ? null : this.lock === 'aim' ? 'aim' : 'lock';
    this.flash *= Math.exp(-dt / 230);
    this.out += ((this.lent ? 1 : 0) - this.out) * (1 - Math.exp(-dt / 150));
    this.warn += ((this.lock === 'lost' ? 1 : 0) - this.warn) * (1 - Math.exp(-dt / 60));
    // Losing your hand, his ring flickers and fades, so you know before he lets go.
    const firm = this.lock === 'lost' ? .42 + .3 * Math.sin(t / 38) : lock === 'lock' ? 1.25 : 1;
    const shown: Figure = lock ?? sign ?? (this.phase === 'speaking' ? 'wave' : thinking ? 'loop' : working ? 'work' : asleep ? 'rest' : this.phase === 'listening' ? 'ring' : 'coil');
    // Its own changing colours at ease and at work, his mood's colour when he speaks or signals
    this.own += ((shown === 'coil' || shown === 'work' ? .62 : shown === 'loop' ? .85 : lock === 'lock' ? 0 : .12) - this.own) * ease;
    this.open += ((CLOSED[shown] ? 0 : 1) - this.open) * ease;
    const shift = { x: gx * .05 + shake * .06, y: -gy * .035 - nod * .03 };
    for (let i = 0; i < POINTS; i++) {
      const u = i / (POINTS - 1), [fx, fy, fz] = waking && age < LINE ? birth(u, age) : figure(shown, u, this.still ? 0 : seconds, loud, this.bars), at = this.points[i]!;
      // One end follows the other, so it seems to pour from one figure into the next.
      const k = 1 - Math.exp(-dt / (waking && age < LINE ? 60 : lock === 'lock' ? 26 : shown === 'wave' ? 45 + u * 40 : 90 + u * 190));
      at[0] += (fx - at[0]) * k; at[1] += (fy - at[1]) * k; at[2] += (fz - at[2]) * k;
      // Carried, he draws himself together, and the part behind him trails like the tail of a comet.
      const snug = 1 - grip * .2, behind = strain > .02 ? Math.max(0, -(at[0] * tug.x + at[1] * tug.y) / (strain * TOW)) : 0, trail = -.35 + .9 * u * u + behind * 2.6;
      let x = at[0] * snug + shift.x * (1 + at[2] * .6) - tug.x * trail, y = at[1] * snug + shift.y * (1 + at[2] * .6) - tug.y * trail;
      // Stay inside the picture
      if (strain > .02) { x = HALF.x * .96 * Math.tanh(x / HALF.x / .96 * 1.04); y = Math.abs(y) < .4 ? y : Math.sign(y) * (.4 + .13 * Math.tanh((Math.abs(y) - .4) / .13)); }
      // It reaches for your hand
      const hx = this.hand.x - x, hy = this.hand.y - y, pull = Math.exp(-(hx * hx + hy * hy) * 9) * this.hand.glow * .55;
      x += hx * pull; y += hy * pull;
      for (const r of waves) {
        const vx = x - r.x, vy = y - r.y, l = Math.hypot(vx, vy) + 1e-4, front = l - r.age * .8;
        const w = Math.sin(front * 20) * Math.exp(-front * front * 60) * Math.exp(-r.age * 1.8) * .05;
        x += vx / l * w; y += vy / l * w;
      }
      const lit = shown === 'work' && !this.still ? spark(u, seconds) : 0;
      const end = 1 - this.open * (1 - Math.min(1, Math.sin(u * Math.PI) * 5)), depth = 1 + at[2] * .38;
      const hue = u * 1.25 + (this.still ? 0 : seconds * .07);
      const mood = i % 2 ? this.top : this.bottom;
      const rainbow = (c: number) => .56 + .44 * Math.cos(TAU * (hue + c));
      const o = i * STRIDE;
      this.data[o] = x; this.data[o + 1] = y;
      this.data[o + 2] = (.0088 + beat * .002 + loud * .003 + this.flash * .0045 + lit * .009) * (.45 + .55 * end) * depth;
      this.data[o + 3] = end * (.62 + at[2] * .34) * (1 - this.mist * .72) * 1.15 * firm * (1 - this.out) * (1 + this.flash * .8) * (shown === 'work' ? .52 + lit * 1.05 : 1);
      [0, .33, .67].forEach((c, j) => (this.data[o + 4 + j] = (mood[j]! + (this.top[j]! - mood[j]!) * .5) * (1 - this.own) + rainbow(c) * this.own));
      // Orange means: I am losing your hand.
      if (this.warn > .01) [1, .62, .25].forEach((v, j) => { this.data[o + 4 + j]! += (v - this.data[o + 4 + j]!) * this.warn; });
    }

    // While he thinks his eyes run along the loop. In a sign they step aside, or become the dot of the question mark.
    const hidden = this.hide.to(waking || (sign && !WITH_EYES.includes(sign)) ? 0 : 1, dt), apart = this.apart.to(waking ? 0 : 1, dt);
    const eyes = [-1, 1].map((side) => {
      const big = 1 + (side > 0 ? odd : -odd * .55), shut = side < 0 ? Math.max(b, wink) : b, squeeze = 1 - shut * .92;
      const run = figure('loop', (seconds * .16 + (side > 0 ? .5 : 0)) % 1, 0, 0, []);
      const spot = sign === 'ask' || sign === 'bang' ? { x: 0, y: -.2 } : thinking ? { x: run[0], y: run[1] } : { x: side * .155 * apart, y: this.phase === 'speaking' ? .06 : 0 };
      const go = this.spots[side < 0 ? 0 : 1]!, k = 1 - Math.exp(-dt / (thinking ? 110 : 130));
      go.x += (spot.x - go.x) * k; go.y += (spot.y - go.y) * k;
      const free = thinking || sign === 'ask' || sign === 'bang' ? 0 : 1, round = 1 - free;
      const ew = round ? .024 : w * SMALL * big * (1 + strain * .2) * (1 + shut * .22 + loud * .1), eh = round ? .024 : h * SMALL * big * squeeze * (1 - strain * .42) * (1 - flinch * .6) * (1 + loud * .14 + beat * .05);
      go.w += (ew - go.w) * (1 - Math.exp(-dt / 60)); go.h += (eh - go.h) * (1 - Math.exp(-dt / (shut > .02 ? 18 : 60)));
      return {
        x: go.x + (gx * .1 + shake * .07) * free + tug.x * .22, y: go.y + (-gy * .07 - nod * .05) * free + tug.y * .22,
        w: go.w * hidden, h: go.h * hidden, arch: arch * SMALL * free, tilt: tilt * side * free, round: 1,
      } satisfies EyeShape;
    }) as [EyeShape, EyeShape];

    this.glass.draw({
      eyes, thread: this.data, top: this.top, bottom: this.bottom, merge: Math.max(0, 1 - apart), power: (asleep ? .6 : 1) * Math.max(0, Math.min(1, hidden * 1.4)),
      mist: this.mist, hand: this.hand, ripples: waves, lean: { x: gx, y: gy },
    }, seconds, this.view.devicePixelRatio || 1);

    const over = Math.min(1, (t - this.roll360.at) / this.roll360.ms), tumbling = over < 1 ? this.roll360.turns * 360 * (1 - (1 - over) ** 2.4) : 0;
    const breath = this.still ? 0 : Math.sin(t / 1700);
    this.glass.canvas.style.transform = `translate3d(${gx * 5 + shake * 14}px, ${breath * 3 + nod * 8}px, 0) rotate(${(tumbling + roll + sway * 9 - tug.x * 48).toFixed(2)}deg) scale(${(1 + near * 1.3).toFixed(3)})`;
  }
}
