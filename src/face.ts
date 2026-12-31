import type { Mood } from './reply.ts';

type Look = { color: string; lid: number; low: number; tilt: number; pupil: number; curve: number; wide: number; open: number; brow: number; browTilt: number; odd: number };
/** Every mood is one set of numbers. The face eases from one to the next. */
export const LOOKS: Record<Mood, Look> = {
  calm:      { color: '#f4b942', lid: .16, low: .02, tilt: 0,   pupil: 1,    curve: 26,  wide: 90,  open: 0,  brow: 0,   browTilt: 0,   odd: 0 },
  happy:     { color: '#ff8f66', lid: .06, low: .2,  tilt: 0,   pupil: 1.15, curve: 62,  wide: 130, open: 14, brow: -22, browTilt: 0,   odd: 0 },
  curious:   { color: '#74c7b5', lid: .02, low: 0,   tilt: -4,  pupil: 1.2,  curve: 14,  wide: 60,  open: 0,  brow: -26, browTilt: -10, odd: 1 },
  thinking:  { color: '#a7b7ec', lid: .3,  low: .12, tilt: -6,  pupil: .88,  curve: -4,  wide: 58,  open: 0,  brow: -4,  browTilt: 8,   odd: 1 },
  surprised: { color: '#ff9dc0', lid: -.1, low: 0,   tilt: 0,   pupil: .66,  curve: 0,   wide: 40,  open: 46, brow: -52, browTilt: 0,   odd: 0 },
  worried:   { color: '#a3b8c6', lid: .2,  low: .06, tilt: 13,  pupil: 1.08, curve: -34, wide: 78,  open: 0,  brow: -14, browTilt: -20, odd: 0 },
  focused:   { color: '#e9a23b', lid: .32, low: .16, tilt: -11, pupil: .92,  curve: 4,   wide: 70,  open: 0,  brow: 16,  browTilt: 16,  odd: 0 },
  sleepy:    { color: '#a29dd0', lid: .7,  low: .05, tilt: 4,   pupil: 1,    curve: 10,  wide: 56,  open: 0,  brow: 12,  browTilt: -6,  odd: 0 },
};
const darker = (c: string) => '#' + c.slice(1).match(/../g)!.map((h) => Math.round(parseInt(h, 16) * .8).toString(16).padStart(2, '0')).join('');
const SVG = `<svg viewBox="0 0 1000 600" aria-hidden="true"><defs>
<clipPath id="eye0"><ellipse cx="320" cy="270" rx="128" ry="150"/></clipPath><clipPath id="eye1"><ellipse cx="680" cy="270" rx="128" ry="150"/></clipPath></defs>
<g class="head">${[0, 1].map((i) => `<g clip-path="url(#eye${i})"><ellipse cx="${320 + i * 360}" cy="270" rx="128" ry="150" fill="#fff"/>
<g class="iris"><circle r="68" fill="#3b2f63"/><circle class="pupil" r="42" fill="#120e1c"/><circle cx="-24" cy="-27" r="16" fill="#fff"/><circle cx="22" cy="24" r="7" fill="#fff" opacity=".8"/></g>
<rect class="lid up" width="400" height="400"/><ellipse class="lid low" cx="${320 + i * 360}" rx="210" ry="200"/></g>`).join('')}
<path class="brow" fill="none" stroke="#1d1a26" stroke-width="20" stroke-linecap="round"/><path class="brow" fill="none" stroke="#1d1a26" stroke-width="20" stroke-linecap="round"/>
<path class="mouth" fill="#1d1a26" stroke="#1d1a26" stroke-width="16" stroke-linejoin="round"/></g></svg>`;

export type Phase = 'idle' | 'listening' | 'thinking' | 'speaking';

export class Face {
  mood: Mood = 'calm';
  phase: Phase = 'idle';
  /** The window that draws him. It changes when he floats, because hidden tabs stop drawing. */
  view: Window = window;
  private el: HTMLElement;
  private parts: Record<'iris' | 'pupil' | 'up' | 'low' | 'brow', SVGElement[]> & { head: SVGElement; mouth: SVGElement; lids: SVGElement[] };
  private now = { ...LOOKS.calm };
  private gaze = { x: 0, y: 0 };
  private target = { x: 0, y: 0, until: 0 };
  private wander = { x: 0, y: 0, next: 0 };
  private blink = 0;
  private nextBlink = 1500;
  private level = 0;
  private nod = 0;
  private word = 0;
  private wordOpen = 1;
  private prev = performance.now();
  private calmMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(el: HTMLElement) {
    this.el = el;
    el.innerHTML = SVG;
    const all = (s: string) => [...el.querySelectorAll<SVGElement>(s)];
    this.parts = { iris: all('.iris'), pupil: all('.pupil'), up: all('.up'), low: all('.low'), brow: all('.brow'), lids: all('.lid'), head: all('.head')[0]!, mouth: all('.mouth')[0]! };
    this.set('calm');
    this.loop(this.prev);
  }

  set(mood: Mood) {
    this.mood = mood;
    const c = LOOKS[mood].color;
    for (const l of this.parts.lids) l.style.fill = darker(c);
    for (const d of new Set([document, this.el.ownerDocument])) d.documentElement.style.setProperty('--skin', c);
  }
  lookAt(x: number, y: number, ms = 1500) {
    const f = (v: number) => Math.max(-1, Math.min(1, v));
    this.target = { x: f(x), y: f(y), until: performance.now() + ms };
  }
  hear(level: number) { this.level = Math.max(this.level, level); }
  nodOnce() { this.nod = 1; }
  sayWord() { this.word = 1; this.wordOpen = .65 + Math.random() * .5; }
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
    const n = this.now, goal = LOOKS[this.mood], k = 1 - Math.exp(-dt / 110);
    for (const p of ['lid', 'low', 'tilt', 'pupil', 'curve', 'wide', 'open', 'brow', 'browTilt', 'odd'] as const) n[p] += (goal[p] - n[p]) * k;

    let aim: { x: number; y: number };
    if (this.phase === 'thinking') aim = { x: .5, y: -.7 };
    else if (t < this.target.until) aim = this.target;
    else {
      if (t > this.wander.next) {
        const straight = Math.random() < .6;
        this.wander = { x: straight ? 0 : Math.random() * 1.4 - .7, y: straight ? 0 : Math.random() * .8 - .4, next: t + 900 + Math.random() * 2600 };
      }
      aim = this.wander;
    }
    const g = 1 - Math.exp(-dt / 65);
    this.gaze.x += (aim.x - this.gaze.x) * g;
    this.gaze.y += (aim.y - this.gaze.y) * g;

    if (t > this.nextBlink) { this.blink = 1; this.nextBlink = t + (Math.random() < .15 ? 230 : 2200 + Math.random() * 3600); }
    this.blink = Math.max(0, this.blink - dt / 170);
    const b = this.calmMotion ? 0 : Math.sin(this.blink * Math.PI);
    this.level *= Math.exp(-dt / 160);
    this.nod *= Math.exp(-dt / 240);
    // The mouth opens on each spoken word and flutters while it closes.
    this.word *= Math.exp(-dt / 190);
    const talk = this.phase === 'speaking' ? this.word * this.wordOpen * (.72 + .28 * Math.sin(t / 38)) : 0;
    const listen = this.phase === 'listening' ? 1 : 0, loud = this.level * listen;

    for (const i of [0, 1]) {
      const x = 320 + i * 360, side = i ? -1 : 1, odd = i ? n.odd * .16 : 0;
      const lid = Math.max(n.lid + odd - listen * .08 - loud * .12, b * 1.02);
      this.parts.iris[i]!.setAttribute('transform', `translate(${x + this.gaze.x * 50 + side * 4} ${274 + this.gaze.y * 62})`);
      this.parts.pupil[i]!.setAttribute('r', String(42 * n.pupil * (1 + loud * .28 + listen * .06)));
      this.parts.up[i]!.setAttribute('transform', `translate(${x - 200} ${120 + lid * 300 - 400}) rotate(${side * -n.tilt} 200 400)`);
      this.parts.low[i]!.setAttribute('cy', String(620 - n.low * 300 - b * 30));
      const y = 78 + n.brow - (i ? n.odd * 22 : 0) - listen * 8 - loud * 16 - talk * 5, bt = n.browTilt * side;
      this.parts.brow[i]!.setAttribute('d', `M${x - 78} ${y - bt + 8} Q${x} ${y - 20} ${x + 78} ${y + bt + 8}`);
    }
    const w = n.wide * (1 - talk * .22), o = n.open + talk * 52, c = n.curve, y = 492 - c * .3;
    this.parts.mouth.setAttribute('d', `M${500 - w} ${y} Q500 ${y + c * 1.5 - o * .35} ${500 + w} ${y} Q500 ${y + c * 1.5 + o * 1.9} ${500 - w} ${y}Z`);
    const breath = this.calmMotion ? 0 : Math.sin(t / 1300) * 5, sway = this.phase === 'speaking' && !this.calmMotion ? Math.sin(t / 420) * 1.2 : 0;
    this.parts.head.setAttribute('transform', `translate(${this.gaze.x * 13} ${breath + this.gaze.y * 9 + this.nod * 18}) rotate(${this.gaze.x * 1.6 - n.odd * 3 + sway} 500 320)`);
  }
}
