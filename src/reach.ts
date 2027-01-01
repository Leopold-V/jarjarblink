/**
 * His thread, reaching into his own computer: you see where he is working, like a hand on a desk.
 * It grows out of him, rests around the place, glides on to the next one, and goes back to him when he is done there.
 */
type Spot = { x: number; y: number };
const STAY = 1900, RING = 15;

export class Reach {
  /** Called when he lends his thread, and when he has it back */
  onLent: (out: boolean) => void = () => {};
  private svg: SVGSVGElement;
  private lines: SVGPathElement[];
  private ring: SVGPathElement;
  private ends: SVGLinearGradientElement;
  private from: () => Spot | null;
  private goal: Spot = { x: 0, y: 0 };
  private at: Spot = { x: 0, y: 0 };
  /** How much of it is out, from 0 to 1 */
  private out = 0;
  private until = 0;
  private last = 0;
  private running = false;
  private still = matchMedia('(prefers-reduced-motion: reduce)');

  constructor(from: () => Spot | null) {
    this.from = from;
    const box = document.createElement('div');
    box.innerHTML = `<svg id="reach" aria-hidden="true"><defs><linearGradient id="reachInk" gradientUnits="userSpaceOnUse"><stop stop-color="#7be7ff"/><stop offset=".55" stop-color="#b39bff"/><stop offset="1" stop-color="#ffb27a"/></linearGradient></defs>
      <path class="halo" pathLength="1"/><path class="line" pathLength="1"/><path class="ring"/></svg>`;
    this.svg = box.querySelector('svg')!;
    this.lines = [...this.svg.querySelectorAll<SVGPathElement>('.halo, .line')];
    this.ring = this.svg.querySelector('.ring')!;
    this.ends = this.svg.querySelector('linearGradient')!;
    document.body.append(this.svg);
  }

  /** In pixels of the page */
  to(p: Spot) {
    this.goal = p;
    this.until = performance.now() + STAY;
    if (this.running) return;
    this.at = { ...p };
    this.running = true;
    this.out = 0;
    this.last = performance.now();
    this.svg.style.display = 'block';
    this.onLent(true);
    requestAnimationFrame(this.draw);
  }
  /** Back to him at once, because the view changes */
  away() {
    if (!this.running) return;
    this.running = false;
    this.svg.style.display = '';
    this.onLent(false);
  }

  private draw = (now: number) => {
    if (!this.running) return;
    const him = this.from(), dt = Math.min(60, now - this.last), back = now > this.until;
    this.last = now;
    if (!him || (back && this.out <= .004)) return this.away();
    this.out = this.still.matches ? (back ? 0 : 1) : this.out + ((back ? 0 : 1) - this.out) * (1 - Math.exp(-dt / (back ? 130 : 110)));
    const k = this.still.matches ? 1 : 1 - Math.exp(-dt / 95);
    this.at.x += (this.goal.x - this.at.x) * k;
    this.at.y += (this.goal.y - this.at.y) * k;
    const { x, y } = this.at, dx = x - him.x, dy = y - him.y, far = Math.hypot(dx, dy) || 1, sway = this.still.matches ? 0 : Math.sin(now / 620) * 9;
    // It leaves him sideways and hangs a little, so it never looks like a ruler.
    const end = { x: x - dx / far * RING, y: y - dy / far * RING }, sag = Math.min(120, far * .16) + sway, n = (v: number) => v.toFixed(1);
    const d = `M${n(him.x)} ${n(him.y)}C${n(him.x + dx * .3)} ${n(him.y + dy * .05 + sag)} ${n(him.x + dx * .62)} ${n(him.y + dy * .95 + sag * .8)} ${n(end.x)} ${n(end.y)}`;
    for (const l of this.lines) { l.setAttribute('d', d); l.style.strokeDasharray = `${this.out.toFixed(4)} 2`; }
    for (const [a, v] of [['x1', him.x], ['y1', him.y], ['x2', x], ['y2', y]] as const) this.ends.setAttribute(a, n(v));
    const shown = Math.max(0, (this.out - .9) / .1), r = RING * (1.5 - .5 * shown);
    let ring = '';
    for (let i = 0; i <= 28; i++) { const a = i / 28 * Math.PI * 2, w = r + (this.still.matches ? 0 : Math.sin(a * 3 + now / 300) * .9); ring += `${i ? 'L' : 'M'}${n(x + Math.cos(a) * w)} ${n(y + Math.sin(a) * w)}`; }
    this.ring.setAttribute('d', `${ring}Z`);
    this.ring.style.opacity = shown.toFixed(3);
    requestAnimationFrame(this.draw);
  };
}
