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

/** Fires once when a hand sign has been held long enough, then waits for it to be released. */
export class HeldSign {
  private sign = '';
  private since = 0;
  private fired = false;

  update(sign: string, now: number, hold = 350): string | null {
    if (sign !== this.sign) {
      this.sign = sign;
      this.since = now;
      this.fired = false;
    }
    if (!sign || this.fired || now - this.since < hold) return null;
    this.fired = true;
    return sign;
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

/** A closed fist takes hold of him, and he follows until the hand opens. */
export class Grab {
  holding = false;
  /** Whether he was really carried, or the fist was only held out */
  carried = false;
  private since: number | null = null;
  private lastFist = 0;
  private lastHand = 0;
  private at = { x: 0, y: 0 };
  private from = { x: 0, y: 0 };

  update(hand: { x: number; y: number } | null, sign: string, now: number): { event: 'grab' | 'move' | 'release' | null; dx: number; dy: number } {
    const nothing = { event: null, dx: 0, dy: 0 } as const;
    if (hand) this.lastHand = now;
    if (sign === 'Closed_Fist') this.lastFist = now;
    if (!this.holding) {
      if (!hand || sign !== 'Closed_Fist') { if (now - this.lastFist > 200) this.since = null; return nothing; }
      this.since ??= now;
      if (now - this.since < 220) return nothing;
      this.holding = true;
      this.carried = false;
      this.at = { x: hand.x, y: hand.y };
      this.from = this.at;
      return { event: 'grab', dx: 0, dy: 0 };
    }
    // A fast fist blurs and is lost for a moment: he must not fall for that. An open hand lets go at once.
    if (sign === 'Open_Palm' || now - this.lastHand > 600 || (hand && now - this.lastFist > 450)) {
      this.holding = false;
      this.since = null;
      return { event: 'release', dx: 0, dy: 0 };
    }
    if (!hand) return nothing;
    const dx = hand.x - this.at.x, dy = hand.y - this.at.y;
    this.at = { x: hand.x, y: hand.y };
    if (Math.hypot(hand.x - this.from.x, hand.y - this.from.y) > .09) this.carried = true;
    return this.carried ? { event: 'move', dx, dy } : nothing;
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
