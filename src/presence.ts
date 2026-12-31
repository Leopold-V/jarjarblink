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
