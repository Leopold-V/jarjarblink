import { Glass, VOICE, type EyeShape } from './glass.ts';
import type { Mood } from './reply.ts';

type Look = { top: string; bottom: string; w: number; h: number; arch: number; tilt: number; odd: number; head: number; lean: number };
/** Every mood is one shape of light. arch: bends the eyes up, tilt: leans them, odd: makes one larger, head: turns the glass. */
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
export type Phase = 'idle' | 'listening' | 'thinking' | 'speaking';
type Move = { kind: 'nod' | 'shake' | 'sway' | 'wink' | 'flinch'; at: number };
const LENGTH: Record<Move['kind'], number> = { nod: 700, shake: 850, sway: 1500, wink: 460, flinch: 650 };
const rgb = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255);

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
  private el: HTMLElement;
  private glass = new Glass();
  private shape = Object.fromEntries((['w', 'h', 'arch', 'tilt', 'odd'] as const).map((k) => [k, new Spring(LOOKS.sleepy[k], 190, 17)])) as Record<'w' | 'h' | 'arch' | 'tilt' | 'odd', Spring>;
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
  private hand = { x: 0, y: 0, glow: 0, until: 0 };
  private ripples: { x: number; y: number; at: number }[] = [];
  private fog = 1;
  private cleared = 0;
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
    this.el = el;
    el.append(this.glass.canvas);
    this.set('calm');
    this.loop();
  }

  set(mood: Mood) {
    if (this.mood === 'sleepy' && mood !== 'sleepy') this.cleared = 0;
    this.mood = mood;
    for (const d of new Set([document, this.el.ownerDocument])) {
      d.documentElement.style.setProperty('--light', LOOKS[mood].top);
      d.documentElement.style.setProperty('--glow', LOOKS[mood].bottom);
    }
  }
  lookAt(x: number, y: number, ms = 1500) {
    const f = (v: number) => Math.max(-1, Math.min(1, v));
    this.target = { x: f(x), y: f(y), until: performance.now() + ms };
  }
  /** Follows the tilt of your head and leans in when you do. */
  mirror(tilt: number, lean: number) { this.you = { tilt, lean, until: performance.now() + 700 }; }
  /** Your hand glows on his glass, from -1 to 1 in both directions. */
  touch(x: number, y: number) {
    const fresh = performance.now() > this.hand.until + 500;
    const goal = { x: x * .8, y: -y * .42 };
    this.hand.x = fresh ? goal.x : this.hand.x + (goal.x - this.hand.x) * .55;
    this.hand.y = fresh ? goal.y : this.hand.y + (goal.y - this.hand.y) * .55;
    this.hand.until = performance.now() + 260;
    if (fresh) this.ripple(x, y);
  }
  ripple(x: number, y: number) { this.ripples.push({ x: x * .8, y: -y * .42, at: performance.now() }); }
  hear(level: number) { this.level = Math.max(this.level, level); }
  sayWord() { this.word = .6 + Math.random() * .4; }
  play(kind: Move['kind']) { if (!this.moves.some((m) => m.kind === kind)) this.moves.push({ kind, at: performance.now() }); }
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
    const age = t - this.start, goal = LOOKS[age < 900 ? 'sleepy' : this.mood], ease = 1 - Math.exp(-dt / 200);
    const w = this.shape.w.to(goal.w, dt), h = this.shape.h.to(goal.h, dt), arch = this.shape.arch.to(goal.arch, dt), tilt = this.shape.tilt.to(goal.tilt, dt), odd = this.shape.odd.to(goal.odd, dt);
    rgb(goal.top).forEach((v, i) => (this.top[i]! += (v - this.top[i]!) * ease));
    rgb(goal.bottom).forEach((v, i) => (this.bottom[i]! += (v - this.bottom[i]!) * ease));

    // Asleep, the glass mists over. Awake, it clears from the middle outwards.
    const asleep = goal === LOOKS.sleepy;
    if (asleep) { this.fog += (1 - this.fog) * (1 - Math.exp(-dt / 1600)); if (age > 900) this.cleared = Math.max(0, this.cleared - dt / 2500); }
    else { this.cleared = Math.min(1.7, this.cleared + dt / 750); if (this.cleared >= 1.7) this.fog = 0; }

    const thinking = this.phase === 'thinking';
    let aim: { x: number; y: number };
    if (thinking) aim = { x: .2, y: -.25 };
    else if (t < this.target.until) aim = this.target;
    else {
      if (t > this.wander.next) {
        const straight = Math.random() < .65;
        this.wander = { x: straight ? 0 : Math.random() * 1.2 - .6, y: straight ? 0 : Math.random() * .7 - .35, next: t + 1300 + Math.random() * 3000 };
      }
      aim = asleep ? { x: 0, y: .2 } : this.wander;
    }
    const gx = this.gx.to(aim.x, dt), gy = this.gy.to(aim.y, dt);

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

    // 0: one drop in the middle, 1: two eyes. He opens and thinks by moving between them.
    const apart = this.apart.to(age < 900 ? 0 : thinking ? .42 : 1, dt), spin = thinking ? t / 420 : 0;
    const heard = this.phase === 'speaking' ? (this.voice?.() ?? []) : [];
    const beat = heard.length ? Math.max(...heard) : 0;
    const eyes = [-1, 1].map((side) => {
      const big = 1 + (side > 0 ? odd : -odd * .55), orbit = thinking ? { x: Math.cos(spin) * side, y: Math.sin(spin) * side * .8 } : { x: side, y: 0 };
      const shut = side < 0 ? Math.max(b, wink) : b, squeeze = 1 - shut * .94;
      return {
        x: orbit.x * .36 * apart + gx * .17 + shake * .1, y: orbit.y * .36 * apart + .05 - gy * .11 - nod * .06,
        w: w * big * (1 + shut * .22 + loud * .1), h: h * big * squeeze * (1 - flinch * .6) * (1 + loud * .16 + beat * .05),
        arch, tilt: tilt * side, round: 1,
      } satisfies EyeShape;
    }) as [EyeShape, EyeShape];

    this.bars = this.bars.map((v, i) => {
      const goalBar = this.phase === 'speaking' ? (heard.length ? heard[Math.round(i / (VOICE - 1) * (heard.length - 1))]! : this.word * (1 - i / VOICE)) : 0;
      return v + (goalBar - v) * (1 - Math.exp(-dt / 45));
    });
    this.hand.glow += ((t < this.hand.until ? 1 : 0) - this.hand.glow) * (1 - Math.exp(-dt / 130));
    this.ripples = this.ripples.filter((r) => t - r.at < 2200);
    this.glass.draw({
      eyes, top: this.top, bottom: this.bottom, merge: Math.max(0, 1 - apart), power: asleep ? .6 : 1,
      fog: this.fog, clear: this.cleared, hand: this.hand, ripples: this.still ? [] : this.ripples.map((r) => ({ x: r.x, y: r.y, age: (t - r.at) / 1000 })),
      lean: { x: gx, y: gy }, voice: this.bars,
    }, t / 1000, this.view.devicePixelRatio || 1);

    const breath = this.still ? 0 : Math.sin(t / 1700);
    this.glass.canvas.style.transform = `perspective(1100px) translate3d(${gx * 8 + shake * 22}px, ${breath * 3 + nod * 10}px, 0) rotateX(${(-gy * 5 - nod * 9).toFixed(2)}deg) rotateY(${(gx * 8 + shake * 16).toFixed(2)}deg) rotateZ(${(roll + sway * 8).toFixed(2)}deg) scale(${(1 + near).toFixed(3)})`;
  }
}
