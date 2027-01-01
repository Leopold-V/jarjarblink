export type PresenceEvent = 'arrived' | 'returned' | 'left' | null;

/** Turns a flickering "is there a face?" signal into calm events. Times are in milliseconds. */
export class Presence {
  here = false;
  private seenSince = 0;
  private lastSeen = -Infinity;
  private leftAt: number | null = null;

  update(face: boolean, now: number): PresenceEvent {
    if (face) {
      if (now - this.lastSeen > 1000) this.seenSince = now;
      this.lastSeen = now;
      if (!this.here && now - this.seenSince >= 600) {
        this.here = true;
        if (this.leftAt === null) return 'arrived';
        return now - this.leftAt > 300_000 ? 'returned' : null;
      }
    } else if (this.here && now - this.lastSeen > 8000) {
      this.here = false;
      this.leftAt = this.lastSeen;
      return 'left';
    }
    return null;
  }
}

/**
 * Fires once when a hand sign has been held long enough, then waits for it to be released. Every picture is a small
 * piece of evidence: one that was misread neither starts a sign nor ends it.
 */
export class HeldSign {
  private sign = '';
  private sure = 0;
  private seen = 0;
  private last = 0;
  private fired = false;
  private at: { x: number; y: number } | null = null;

  /** hand: where it is. A sign that wanders about belongs to a hand that is doing something else. */
  update(sign: string, now: number, hold = 500, hand: { x: number; y: number } | null = null, pictures = 3): string | null {
    // After a long gap nobody knows what the hand did meanwhile.
    const dt = Math.min(now - this.last, 250);
    this.last = now;
    // Once it has counted, a sign may move: only letting go ends it, or it would count twice.
    const strayed = !this.fired && !!hand && !!this.at && Math.hypot(hand.x - this.at.x, hand.y - this.at.y) > .22;
    if (this.sign && sign === this.sign && !strayed) { this.sure = Math.min(hold, this.sure + dt); this.seen++; }
    else if (this.sign && !strayed && (this.sure -= dt * (sign ? 3 : 1.5)) > 0) return null;
    else { this.sign = sign; this.sure = 0; this.seen = sign ? 1 : 0; this.fired = false; this.at = sign ? hand : null; }
    if (!this.sign || this.fired || this.sure < hold || this.seen < pictures) return null;
    this.fired = true;
    return this.sign;
  }
}

/** Notices something moving back and forth: a waving hand, a nodding or a shaking head. */
export class Swing {
  private at: number | null = null;
  private direction = 0;
  private turns: number[] = [];
  private quietUntil = 0;
  private lastSeen = 0;
  private step: number;
  private needed: number;
  private within: number;

  /** step: smallest movement that counts, needed: changes of direction, within: time for all of them. */
  constructor(step: number, needed: number, within: number) {
    this.step = step;
    this.needed = needed;
    this.within = within;
  }
  update(value: number | null, now: number): boolean {
    // Fast movement blurs the picture and hides the hand for a moment: that must not restart the count.
    if (value === null) {
      if (now - this.lastSeen > 700) { this.at = null; this.direction = 0; this.turns = []; }
      return false;
    }
    this.lastSeen = now;
    if (this.at === null) { this.at = value; return false; }
    const moved = value - this.at;
    // Follow slow drift, so only quick movement counts.
    if (Math.abs(moved) < this.step) { this.at += moved * 0.08; return false; }
    const direction = Math.sign(moved);
    if (this.direction && direction !== this.direction) this.turns.push(now);
    this.direction = direction;
    this.at = value;
    this.turns = this.turns.filter((t) => now - t < this.within);
    if (this.turns.length < this.needed || now < this.quietUntil) return false;
    this.turns = [];
    this.quietUntil = now + 2500;
    return true;
  }
}

/** Notices a hand that holds something close to the camera and keeps it still. */
export class Showing {
  private from: { x: number; y: number; since: number } | null = null;
  private quietUntil = 0;

  update(hand: { x: number; y: number; size: number } | null, sign: string, now: number): boolean {
    if (!hand || sign || hand.size < 0.28) { this.from = null; return false; }
    if (!this.from || Math.hypot(hand.x - this.from.x, hand.y - this.from.y) > 0.16) this.from = { x: hand.x, y: hand.y, since: now };
    if (now - this.from.since < 1300 || now < this.quietUntil) return false;
    this.quietUntil = now + 20_000;
    return true;
  }
}

export type Hold = { event: 'grab' | 'move' | 'release' | null; dx: number; dy: number; /** On release: how fast the hand was going, per ms */ vx: number; vy: number };
/** The speed of a hand that throws: about a third of the picture in half a second */
const FAST = .0013;
const NOTHING: Hold = { event: null, dx: 0, dy: 0, vx: 0, vy: 0 };
/**
 * A closed fist takes hold of him, and he follows until the hand clearly opens. A moving fist is blurred and hard to
 * recognise, so not being sure of the fist is no reason to let go.
 */
export class Grab {
  holding = false;
  /** Whether he was really carried, or the fist was only held out */
  carried = false;
  /** What he can show you: he sees a fist, he has a firm hold, or he is losing your hand */
  state(now: number): 'none' | 'aim' | 'held' | 'lost' {
    return this.holding ? (now - this.lastHand > 130 ? 'lost' : 'held') : this.since !== null ? 'aim' : 'none';
  }
  private since: number | null = null;
  private lastFist = 0;
  private lastHand = 0;
  private lastTime = 0;
  /**
   * How much must speak for an open hand, in ms, before he lets go. It costs the throw nothing: its force is taken from
   * just before. Chosen by simulating thousands of fast moves and throws with a camera that is often wrong.
   */
  sure = 110;
  private open = 0;
  private at = { x: 0, y: 0 };
  private from = { x: 0, y: 0 };
  private path: { x: number; y: number; t: number }[] = [];

  /** The fastest the hand went just before letting go. It slows down while it opens, but that is not what you meant. */
  private throwing(now: number) {
    let best = { vx: 0, vy: 0 };
    for (let i = 2; i < this.path.length; i++) {
      const a = this.path[i - 2]!, b = this.path[i]!, dt = b.t - a.t;
      if (now - b.t > 520 || dt < 20) continue;
      const v = { vx: (b.x - a.x) / dt, vy: (b.y - a.y) / dt };
      if (Math.hypot(v.vx, v.vy) > Math.hypot(best.vx, best.vy)) best = v;
    }
    return best;
  }
  /** Where your hand was going when he last saw it */
  private recent() {
    const b = this.path.at(-1), a = this.path.at(-4) ?? this.path[0];
    return a && b && b.t > a.t ? { vx: (b.x - a.x) / (b.t - a.t), vy: (b.y - a.y) / (b.t - a.t) } : { vx: 0, vy: 0 };
  }
  private drop(now: number): Hold {
    this.holding = false;
    this.since = null;
    this.open = 0;
    return { event: 'release', dx: 0, dy: 0, ...(this.carried ? this.throwing(now) : { vx: 0, vy: 0 }) };
  }
  /** fingers: how many are stretched out, not counting the thumb */
  update(hand: { x: number; y: number } | null, sign: string, now: number, fingers = sign === 'Open_Palm' ? 4 : 0): Hold {
    if (hand) this.lastHand = now;
    if (!this.holding) {
      // The thumb signs also fold the four fingers.
      const fist = !!hand && (sign === 'Closed_Fist' || (sign === '' && fingers === 0 && this.since !== null));
      if (fist) this.lastFist = now;
      if (!fist) { if (now - this.lastFist > 200) this.since = null; return NOTHING; }
      this.since ??= now;
      if (now - this.since < 180) return NOTHING;
      this.holding = true;
      this.carried = false;
      this.open = 0;
      this.lastTime = now;
      this.at = this.from = { x: hand!.x, y: hand!.y };
      this.path = [{ ...this.at, t: now }];
      return { ...NOTHING, event: 'grab' };
    }
    if (!hand) {
      const v = this.throwing(this.lastHand), gone = now - this.lastHand, fast = this.carried && Math.hypot(v.vx, v.vy) > FAST;
      if (gone > 1100) { this.path = []; return this.drop(now); }
      // Swung out of the picture, or lost while it was opening: that is a throw. Otherwise it is only a blur, and he waits.
      const leaving = (Math.abs(this.at.x) > .8 && this.at.x * v.vx > 0) || (Math.abs(this.at.y) > .8 && this.at.y * v.vy > 0);
      if (fast && gone > 420 && (leaving || this.open > this.sure * .5)) return this.drop(this.lastHand);
      // Meanwhile he goes on the way your hand was going, slower and slower, instead of stopping dead.
      const t = Math.min(now - this.lastTime, 60), on = Math.exp(-gone / 130);
      this.lastTime = now;
      if (!this.carried || gone > 320) return NOTHING;
      const go = this.recent(), dx = go.vx * t * on, dy = go.vy * t * on;
      this.at = { x: this.at.x + dx, y: this.at.y + dy };
      return { ...NOTHING, event: 'move', dx, dy };
    }
    // A blurred fist often looks half open for a few pictures. So every picture counts a little, for or against.
    const time = Math.min(now - this.lastTime, 70);
    this.open = sign === 'Closed_Fist' ? 0 : Math.max(0, this.open + time * (sign === 'Open_Palm' ? 1.4 : fingers >= 4 ? 1.1 : fingers === 3 ? .2 : fingers === 2 ? 0 : -2));
    if (this.open >= this.sure) return this.drop(now);
    this.lastTime = now;
    const dx = hand.x - this.at.x, dy = hand.y - this.at.y;
    this.at = { x: hand.x, y: hand.y };
    this.path.push({ ...this.at, t: now });
    if (this.path.length > 24) this.path.shift();
    if (Math.hypot(hand.x - this.from.x, hand.y - this.from.y) > .07) this.carried = true;
    return this.carried ? { ...NOTHING, event: 'move', dx, dy } : NOTHING;
  }
}

/** Decides when a gesture deserves words, so he talks to you without chattering. */
export class Manners {
  private lastAny = -Infinity;
  private last = new Map<string, number>();
  private gap: number;
  private same: number;

  /** gap: shortest time between two remarks, same: before remarking on the same gesture again. */
  constructor(gap = 7000, same = 25_000) { this.gap = gap; this.same = same; }
  tune(gap: number, same: number) { this.gap = gap; this.same = same; }
  mayTalk(about: string, now: number): boolean {
    if (now - this.lastAny < this.gap || now - (this.last.get(about) ?? -Infinity) < this.same) return false;
    this.lastAny = now;
    this.last.set(about, now);
    return true;
  }
}
