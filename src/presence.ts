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
        return now - this.leftAt > 60_000 ? 'returned' : null;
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

/** Notices a hand moving from side to side. Positions go from -1 to 1. */
export class Wave {
  private x: number | null = null;
  private direction = 0;
  private turns: number[] = [];
  private quietUntil = 0;

  update(x: number | null, now: number): boolean {
    if (x === null) return false;
    if (this.x === null) { this.x = x; return false; }
    const moved = x - this.x;
    if (Math.abs(moved) < 0.07) return false;
    const direction = Math.sign(moved);
    if (this.direction && direction !== this.direction) this.turns.push(now);
    this.direction = direction;
    this.x = x;
    this.turns = this.turns.filter((t) => now - t < 1800);
    if (this.turns.length < 2 || now < this.quietUntil) return false;
    this.turns = [];
    this.quietUntil = now + 4000;
    return true;
  }
}
