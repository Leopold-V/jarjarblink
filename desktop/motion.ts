/** Where his middle may be. Infinity on a side that leads to another screen. */
export type Limits = { left: number; right: number; top: number; bottom: number };
export type Moment = { x: number; y: number; vx: number; vy: number; hitX: boolean; hitY: boolean; landed: boolean };

/**
 * How he moves when a hand carries or throws him. It runs in the app itself and not in the page, because the page stops
 * for a moment each time it looks for your hand, and he would move in jerks. Speeds are in pixels per millisecond.
 */
export class Motion {
  mode: 'still' | 'carried' | 'flying' | 'going' = 'still';
  x = 0; y = 0; vx = 0; vy = 0;
  private tx = 0;
  private ty = 0;

  take(x: number, y: number) { this.mode = 'carried'; this.x = this.tx = x; this.y = this.ty = y; this.vx = this.vy = 0; }
  /** Your hand moved: he goes there smoothly, whenever the news arrives. */
  pull(dx: number, dy: number) { if (this.mode === 'carried') { this.tx += dx; this.ty += dy; } }
  toss(x: number, y: number, vx: number, vy: number) { this.mode = 'flying'; this.x = x; this.y = y; this.vx = vx; this.vy = vy; }
  /** Goes somewhere by himself, unhurried, and stops there. */
  go(x: number, y: number, tx: number, ty: number) { this.mode = 'going'; this.x = x; this.y = y; this.tx = tx; this.ty = ty; this.vx = this.vy = 0; }
  stop() { this.mode = 'still'; this.vx = this.vy = 0; }

  step(ms: number, l: Limits): Moment {
    const dt = Math.min(ms, 60), keep = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
    let hitX = false, hitY = false, landed = false;
    if (this.mode === 'carried') {
      // Beyond the edge the goal is not kept, or he would stick there until your hand came all the way back.
      this.tx = keep(this.tx, l.left, l.right);
      this.ty = keep(this.ty, l.top, l.bottom);
      [this.x, this.vx] = glide(this.x, this.vx, this.tx, dt);
      [this.y, this.vy] = glide(this.y, this.vy, this.ty, dt);
    } else if (this.mode === 'going') {
      [this.x, this.vx] = glide(this.x, this.vx, this.tx, dt, 130);
      [this.y, this.vy] = glide(this.y, this.vy, this.ty, dt, 130);
      if (Math.hypot(this.tx - this.x, this.ty - this.y) < 1.5 && Math.hypot(this.vx, this.vy) < .04) { this.x = this.tx; this.y = this.ty; landed = true; this.stop(); }
    } else if (this.mode === 'flying') {
      const slow = Math.exp(-dt / 560);
      this.vx *= slow; this.vy *= slow;
      this.x += this.vx * dt; this.y += this.vy * dt;
      const x = keep(this.x, l.left, l.right), y = keep(this.y, l.top, l.bottom);
      if (x !== this.x) { hitX = Math.abs(this.vx) > .15; this.vx *= -.62; this.x = x; }
      if (y !== this.y) { hitY = Math.abs(this.vy) > .15; this.vy *= -.62; this.y = y; }
      if (Math.hypot(this.vx, this.vy) < .05) { landed = true; this.stop(); }
    }
    return { x: this.x, y: this.y, vx: this.vx, vy: this.vy, hitX, hitY, landed };
  }
}

/** Follows a goal without overshooting, the same way whatever the time between two steps (a damped spring). */
function glide(at: number, speed: number, goal: number, dt: number, time = 85): [number, number] {
  const w = 2 / time, x = w * dt, k = 1 / (1 + x + .48 * x * x + .235 * x * x * x), away = at - goal, push = (speed + w * away) * dt;
  return [goal + (away + push) * k, (speed - w * push) * k];
}
