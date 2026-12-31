import type { Mood } from './reply.ts';

type Look = { light: string; lid: number; low: number; tilt: number; iris: number; lift: number; odd: number; head: number; lean: number };
/**
 * Every mood is one set of numbers. He has no mouth or eyebrows: shutters, lens opening and the angle of his head do the work.
 * lid/low: how far the shutters close, tilt: their angle, iris: lens opening, odd: right lens pushed forward, head: tilt in degrees.
 */
export const LOOKS: Record<Mood, Look> = {
  calm:      { light: '#dfe6e2', lid: .13, low: .05, tilt: 0,   iris: 1,    lift: 0,   odd: 0,  head: 0,   lean: 0 },
  happy:     { light: '#ffd49a', lid: .1,  low: .27, tilt: 3,   iris: 1.18, lift: -8,  odd: 0,  head: 2,   lean: .02 },
  curious:   { light: '#93dcc6', lid: .04, low: .02, tilt: 0,   iris: 1.22, lift: -6,  odd: 1,  head: -6,  lean: .05 },
  thinking:  { light: '#b9b8f2', lid: .27, low: .16, tilt: -3,  iris: .72,  lift: 0,   odd: .5, head: 4,   lean: -.02 },
  surprised: { light: '#ffffff', lid: -.05, low: -.05, tilt: 0, iris: .55,  lift: -16, odd: 0,  head: 0,   lean: -.05 },
  worried:   { light: '#ffa583', lid: .2,  low: .08, tilt: 13,  iris: 1.1,  lift: 6,   odd: 0,  head: -3,  lean: 0 },
  focused:   { light: '#f2c65c', lid: .27, low: .2,  tilt: -9,  iris: .8,   lift: 0,   odd: 0,  head: 0,   lean: .06 },
  sleepy:    { light: '#76808a', lid: .72, low: .16, tilt: 2,   iris: .9,   lift: 12,  odd: 0,  head: 5,   lean: -.04 },
};
const EYES = [330, 670], EYE_Y = 268, BARS = 21, BLADES = 7;

const eye = (x: number, i: number) => `
<g class="unit">
  <circle cx="${x}" cy="${EYE_Y}" r="132" fill="url(#ring)"/><circle cx="${x}" cy="${EYE_Y}" r="131" fill="none" stroke="#8b9299" stroke-opacity=".55" stroke-width="1.5"/>
  <circle cx="${x}" cy="${EYE_Y}" r="115" fill="#0a0b0d"/><circle cx="${x}" cy="${EYE_Y}" r="109" fill="none" stroke="#5c636a" stroke-width="7" stroke-dasharray="1.6 7.92"/>
  <circle cx="${x}" cy="${EYE_Y}" r="101" fill="url(#well)"/>
  <g clip-path="url(#lens${i})">
    <g class="core"><circle r="74" fill="#07080a"/><circle class="light" r="66" fill="none" stroke-width="11"/><circle r="59" fill="url(#steel)"/><path class="blades" fill="none" stroke="#0b0c0e" stroke-width="2"/><path class="pupil" fill="#030304"/><circle class="light spark" r="5"/></g>
    <g class="glass"><ellipse cx="${x - 36}" cy="${EYE_Y - 46}" rx="35" ry="19" transform="rotate(-38 ${x - 36} ${EYE_Y - 46})" fill="url(#shine)"/><path d="M${x + 24} ${EYE_Y + 76} A80 80 0 0 0 ${x + 76} ${EYE_Y + 24}" fill="none" stroke="#fff" stroke-opacity=".16" stroke-width="5" stroke-linecap="round"/></g>
    <g class="up"><rect x="-150" y="-300" width="300" height="300" fill="url(#shutter)"/><path d="M-150 -1H150" stroke="#a4abb2" stroke-width="2.5"/><path d="M-150 -22H150" stroke="#14161a" stroke-width="2"/></g>
    <g class="low"><rect x="-150" width="300" height="300" fill="url(#shutter2)"/><path d="M-150 1H150" stroke="#7d848b" stroke-width="2"/></g>
  </g>
  <circle cx="${x}" cy="${EYE_Y}" r="102" fill="none" stroke="#000" stroke-opacity=".7" stroke-width="4"/>
</g>`;

const SVG = `<svg viewBox="0 0 1000 600" aria-hidden="true"><defs>
<linearGradient id="shell" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#596068"/><stop offset=".12" stop-color="#40464d"/><stop offset=".75" stop-color="#2a2e33"/><stop offset="1" stop-color="#1b1e22"/></linearGradient>
<linearGradient id="plate" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#0f1114"/><stop offset="1" stop-color="#1c1f23"/></linearGradient>
<linearGradient id="ring" x1=".2" y1="0" x2=".8" y2="1"><stop stop-color="#7b838b"/><stop offset=".45" stop-color="#3a4046"/><stop offset="1" stop-color="#1a1d21"/></linearGradient>
<radialGradient id="well" cy=".42"><stop offset=".55" stop-color="#17191d"/><stop offset="1" stop-color="#050607"/></radialGradient>
<linearGradient id="steel" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#5d656d"/><stop offset="1" stop-color="#2a2f34"/></linearGradient>
<linearGradient id="shutter" x1="0" y1="0" x2="0" y2="1"><stop offset=".55" stop-color="#2b2f34"/><stop offset="1" stop-color="#555c64"/></linearGradient>
<linearGradient id="shutter2" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#454b52"/><stop offset=".35" stop-color="#24282c"/></linearGradient>
<linearGradient id="shine" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#fff" stop-opacity=".5"/><stop offset="1" stop-color="#fff" stop-opacity=".04"/></linearGradient>
<linearGradient id="post" x1="0" x2="1"><stop stop-color="#15171a"/><stop offset=".4" stop-color="#5a6169"/><stop offset="1" stop-color="#15171a"/></linearGradient>
${EYES.map((x, i) => `<clipPath id="lens${i}"><circle cx="${x}" cy="${EYE_Y}" r="102"/></clipPath>`).join('')}</defs>
<rect x="455" y="470" width="90" height="140" fill="url(#post)"/><path d="M440 520H560M440 545H560M440 570H560" stroke="#0c0d0f" stroke-width="7"/>
<g class="head">
  <rect x="62" y="196" width="60" height="150" rx="16" fill="url(#ring)"/><rect x="878" y="196" width="60" height="150" rx="16" fill="url(#ring)"/>
  <path d="M190 96H810L904 178V396L800 492H200L96 396V178Z" fill="url(#shell)" stroke="#0c0d0f" stroke-width="3" stroke-linejoin="round"/>
  <path d="M192 99H808L900 180" fill="none" stroke="#a9b0b7" stroke-opacity=".6" stroke-width="2.5"/>
  <path d="M222 138H778L858 206V352L786 404H214L142 352V206Z" fill="url(#plate)" stroke="#0a0b0d" stroke-width="3"/>
  <g fill="#14161a" stroke="#6f777f" stroke-width="1.5"><circle cx="206" cy="118" r="6"/><circle cx="794" cy="118" r="6"/><circle cx="222" cy="470" r="6"/><circle cx="778" cy="470" r="6"/></g>
  ${EYES.map(eye).join('')}
  <rect x="368" y="424" width="264" height="42" rx="21" fill="#07080a" stroke="#555c64" stroke-width="1.5"/><g class="voice">${Array.from({ length: BARS }, (_, i) => `<rect class="light bar" x="${390 + i * 10.6}" width="5" rx="2.5"/>`).join('')}</g>
</g></svg>`;

export type Phase = 'idle' | 'listening' | 'thinking' | 'speaking';
type Move = { kind: 'nod' | 'shake' | 'sway' | 'wink' | 'flinch'; at: number };
const LENGTH: Record<Move['kind'], number> = { nod: 700, shake: 800, sway: 1300, wink: 420, flinch: 600 };

/** Moves like a small motor: quick, with a slight overshoot. */
class Servo {
  value = 0;
  private speed = 0;
  private k: number;
  private damping: number;
  constructor(k: number, damping: number) { this.k = k; this.damping = damping; }
  to(goal: number, dt: number) {
    for (let left = dt / 1000; left > 0; left -= .008) {
      const s = Math.min(.008, left);
      this.speed += ((goal - this.value) * this.k - this.speed * this.damping) * s;
      this.value += this.speed * s;
    }
    return this.value;
  }
}
const mix = (a: string, b: string, k: number) => '#' + [1, 3, 5].map((i) => { const p = parseInt(a.slice(i, i + 2), 16), q = parseInt(b.slice(i, i + 2), 16); return Math.round(p + (q - p) * k).toString(16).padStart(2, '0'); }).join('');

export class Face {
  mood: Mood = 'calm';
  phase: Phase = 'idle';
  /** The window that draws him. It changes when he floats, because hidden tabs stop drawing. */
  view: Window = window;
  /** Reads how loud each part of his voice is right now, from 0 to 1. Null when he makes no sound. */
  voice: (() => number[]) | null = null;
  private el: HTMLElement;
  private parts: { unit: SVGElement[]; core: SVGElement[]; blades: SVGElement[]; pupil: SVGElement[]; glass: SVGElement[]; up: SVGElement[]; low: SVGElement[]; light: SVGElement[]; bar: SVGElement[]; head: SVGElement };
  private now = { ...LOOKS.calm };
  private light: string = LOOKS.calm.light;
  private gx = new Servo(420, 30);
  private gy = new Servo(420, 30);
  private roll = new Servo(90, 14);
  private near = new Servo(60, 13);
  private target = { x: 0, y: 0, until: 0 };
  private wander = { x: 0, y: 0, next: 0 };
  private you = { tilt: 0, lean: 0, until: 0 };
  private blink = 0;
  private nextBlink = 1500;
  private level = 0;
  private word = 0;
  private narrow = 0;
  private bars = new Array<number>(BARS).fill(0);
  private moves: Move[] = [];
  private prev = performance.now();
  private still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(el: HTMLElement) {
    this.el = el;
    el.innerHTML = SVG;
    const all = (s: string) => [...el.querySelectorAll<SVGElement>(s)];
    this.parts = { unit: all('.unit'), core: all('.core'), blades: all('.blades'), pupil: all('.pupil'), glass: all('.glass'), up: all('.up'), low: all('.low'), light: all('.light'), bar: all('.bar'), head: all('.head')[0]! };
    this.set('calm');
    this.loop(this.prev);
  }

  set(mood: Mood) {
    this.mood = mood;
    for (const d of new Set([document, this.el.ownerDocument])) d.documentElement.style.setProperty('--light', LOOKS[mood].light);
  }
  lookAt(x: number, y: number, ms = 1500) {
    const f = (v: number) => Math.max(-1, Math.min(1, v));
    this.target = { x: f(x), y: f(y), until: performance.now() + ms };
  }
  /** Follows the tilt of your head and leans in when you do. */
  mirror(tilt: number, lean: number) { this.you = { tilt, lean, until: performance.now() + 700 }; }
  hear(level: number) { this.level = Math.max(this.level, level); }
  sayWord() { this.word = .6 + Math.random() * .4; }
  /** Closes the lens a little, as if focusing on something. */
  focus() { this.narrow = 1; }
  play(kind: Move['kind']) { if (!this.moves.some((m) => m.kind === kind)) this.moves.push({ kind, at: performance.now() }); }
  /** Moves the drawing loop to another window. */
  moveTo(view: Window) { this.view = view; this.set(this.mood); this.loop(performance.now()); }

  private token = 0;
  private loop(start: number) {
    const token = ++this.token;
    this.prev = start;
    const step = () => { if (token !== this.token) return; this.draw(performance.now()); this.view.requestAnimationFrame(step); };
    step();
  }

  private draw(t: number) {
    const dt = Math.min(120, t - this.prev);
    this.prev = t;
    const n = this.now, goal = LOOKS[this.mood], k = 1 - Math.exp(-dt / 90);
    for (const p of ['lid', 'low', 'tilt', 'iris', 'lift', 'odd', 'head', 'lean'] as const) n[p] += (goal[p] - n[p]) * k;
    this.light = mix(this.light, goal.light, 1 - Math.exp(-dt / 140));
    if (Math.abs(parseInt(this.light.slice(1), 16) - parseInt(goal.light.slice(1), 16)) < 0x060606) this.light = goal.light;

    const seen = t < this.target.until;
    let aim: { x: number; y: number };
    if (this.phase === 'thinking') aim = { x: .45 + Math.sin(t / 900) * .15, y: -.55 };
    else if (seen) aim = this.target;
    else {
      if (t > this.wander.next) {
        const straight = Math.random() < .65;
        this.wander = { x: straight ? 0 : Math.random() * 1.2 - .6, y: straight ? 0 : Math.random() * .7 - .35, next: t + 1200 + Math.random() * 3000 };
      }
      aim = this.wander;
    }
    const gx = this.gx.to(aim.x, dt), gy = this.gy.to(aim.y, dt);

    let nod = 0, shake = 0, sway = 0, wink = 0, flinch = 0;
    this.moves = this.moves.filter((m) => {
      const p = (t - m.at) / LENGTH[m.kind];
      if (p >= 1) return false;
      const fade = Math.sin(p * Math.PI);
      if (m.kind === 'nod') nod = Math.sin(p * Math.PI * 3) * fade;
      if (m.kind === 'shake') shake = Math.sin(p * Math.PI * 4) * fade;
      if (m.kind === 'sway') sway = Math.sin(p * Math.PI * 4) * fade;
      if (m.kind === 'wink') wink = fade;
      if (m.kind === 'flinch') flinch = fade;
      return true;
    });
    const you = t < this.you.until ? this.you : { tilt: 0, lean: 0 };
    const roll = this.roll.to(n.head + you.tilt * .7, dt), near = this.near.to(n.lean + you.lean * .09 - flinch * .05, dt);

    if (t > this.nextBlink) { this.blink = 1; this.nextBlink = t + (Math.random() < .12 ? 220 : 2600 + Math.random() * 4200); }
    this.blink = Math.max(0, this.blink - dt / 150);
    const b = this.still ? 0 : Math.sin(this.blink * Math.PI);
    this.level *= Math.exp(-dt / 160);
    this.narrow *= Math.exp(-dt / 900);
    const loud = this.phase === 'listening' ? this.level : 0;

    EYES.forEach((x, i) => {
      const side = i ? -1 : 1, odd = i ? n.odd : 0, size = 1 + odd * .07 + loud * .02;
      const lid = Math.min(1, Math.max(n.lid + odd * -.04 + flinch * .3 - loud * .08, b * .56, i ? 0 : wink * .62));
      const low = Math.min(1, Math.max(n.low + flinch * .25, b * .46, i ? 0 : wink * .42));
      this.parts.unit[i]!.setAttribute('transform', `translate(${x} ${EYE_Y + n.lift - odd * 12}) scale(${size}) translate(${-x} ${-EYE_Y})`);
      this.parts.core[i]!.setAttribute('transform', `translate(${x + gx * 31 + side * 3} ${EYE_Y + gy * 27})`);
      this.parts.glass[i]!.setAttribute('transform', `translate(${gx * -5} ${gy * -4})`);
      const focus = 1 + Math.sin(t / 2100 + i) * .03;
      const r = Math.max(11, 31 * n.iris * focus * (1 + loud * .3) * (1 - this.narrow * .35)), turn = r / 31 * .9;
      let hole = '', blades = '';
      for (let j = 0; j < BLADES; j++) {
        const a = turn + j / BLADES * Math.PI * 2, c = Math.cos(a) * r, s = Math.sin(a) * r;
        hole += `${j ? 'L' : 'M'}${c.toFixed(1)} ${s.toFixed(1)}`;
        blades += `M${c.toFixed(1)} ${s.toFixed(1)}L${(Math.cos(a + .95) * 59).toFixed(1)} ${(Math.sin(a + .95) * 59).toFixed(1)}`;
      }
      this.parts.pupil[i]!.setAttribute('d', hole + 'Z');
      this.parts.blades[i]!.setAttribute('d', blades);
      this.parts.up[i]!.setAttribute('transform', `translate(${x} ${EYE_Y - 104 + lid * 208}) rotate(${side * -n.tilt})`);
      this.parts.low[i]!.setAttribute('transform', `translate(${x} ${EYE_Y + 104 - low * 208}) rotate(${side * n.tilt * .3})`);
    });

    const power = this.mood === 'sleepy' ? .5 : 1;
    for (const l of this.parts.light) {
      if (l.classList.contains('spark') || l.classList.contains('bar')) l.setAttribute('fill', this.light);
      else { l.setAttribute('stroke', this.light); l.setAttribute('stroke-opacity', String(power * (.82 + .18 * Math.sin(t / 1400)))); }
    }
    this.word *= Math.exp(-dt / 170);
    const heard = this.phase === 'speaking' ? this.voice?.() : null;
    this.parts.bar.forEach((bar, i) => {
      const d = Math.abs(i - (BARS - 1) / 2) / ((BARS - 1) / 2);
      let v = 0;
      if (this.phase === 'speaking') v = heard ? (heard[Math.round(d * (heard.length - 1))] ?? 0) : this.word * (1 - d * .8) * (.6 + .4 * Math.sin(t / 45 + i));
      else if (this.phase === 'listening') v = .06 + loud * (1 - d) * .6;
      else if (this.phase === 'thinking') v = .05 + .28 * Math.max(0, Math.sin(t / 260 - i * .5));
      this.bars[i] = this.bars[i]! + (v - this.bars[i]!) * (1 - Math.exp(-dt / 35));
      const h = 4 + this.bars[i]! * 28;
      bar.setAttribute('height', h.toFixed(1));
      bar.setAttribute('y', (445 - h / 2).toFixed(1));
      bar.setAttribute('opacity', String(this.phase === 'idle' ? .28 * power : .95));
    });
    const breath = this.still ? 0 : Math.sin(t / 1700) * 3;
    this.parts.head.setAttribute('transform', `translate(${gx * 12 + shake * 26} ${breath + gy * 9 + nod * 16}) rotate(${roll + gx * 1.2 + sway * 7} 500 480) translate(500 300) scale(${1 + near}) translate(-500 -300)`);
  }
}
