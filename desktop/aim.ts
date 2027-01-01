/** Where the mouse was lately. Kept for a few seconds in this program only, and only while a whole screen is shared. */
export type Spot = { x: number; y: number };
type Seen = Spot & { at: number; /** On him, so not on what is meant */ him: boolean };
const KEEP = 20_000, NEAR = 26;

/** People point first and talk while they do it, then the mouse moves on. So the place where it rested counts, not where it is now. */
export class Aim {
  private seen: Seen[] = [];
  see(x: number, y: number, him: boolean, now: number) {
    this.seen.push({ x, y, at: now, him });
    while (this.seen.length && now - this.seen[0]!.at > KEEP) this.seen.shift();
  }
  clear() { this.seen = []; }
  /** Where the mouse rested longest between these two moments. last: where it rested last, for someone who points, then goes to him and types. */
  rested(from: number, to: number, last = false): Spot | null {
    let best = null as { spot: Spot; time: number } | null, i = 0;
    const some = this.seen;
    while (i < some.length) {
      // One stay: until the mouse leaves the place where it began.
      const first = some[i]!;
      let j = i, time = 0;
      while (j < some.length && Math.hypot(some[j]!.x - first.x, some[j]!.y - first.y) <= NEAR && some[j]!.him === first.him) {
        const until = some[j + 1]?.at ?? to;
        time += Math.max(0, Math.min(until, to) - Math.max(some[j]!.at, from));
        j++;
      }
      const end = some[j - 1]!;
      // On equal terms the later one: that is where they ended up.
      if (!first.him && time > 0 && time >= (last ? 400 : best ? best.time * .8 : 250)) best = { spot: { x: end.x, y: end.y }, time };
      i = j;
    }
    return best ? best.spot : null;
  }
}
