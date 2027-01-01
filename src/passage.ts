/**
 * From the small view to the full one and back. He flies to where he will be, draws himself into a point of light,
 * and the room opens out of that light. Going back, the room closes into him.
 */
const still = matchMedia('(prefers-reduced-motion: reduce)');
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** Two pictures later, the new layout is really on the screen. A hidden window draws nothing, so never wait for long. */
const drawn = () => Promise.race([new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))), wait(250)]);
const SOFT = 'cubic-bezier(.25, .7, .15, 1)';

export class Passage {
  busy = false;
  private face: HTMLElement;
  private swap: (small: boolean) => void;
  constructor(face: HTMLElement, swap: (small: boolean) => void) { this.face = face; this.swap = swap; }

  private middle() { const r = this.face.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
  /** Light spreading from a point, or going back into it */
  private light(x: number, y: number, open: boolean, ms: number) {
    const far = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)) + 220, s = document.body.style;
    s.setProperty('--lx', `${x}px`);
    s.setProperty('--ly', `${y}px`);
    return document.body.animate([{ '--lr': open ? '190px' : `${far}px` }, { '--lr': open ? `${far}px` : '0px' }] as unknown as Keyframe[], { duration: ms, easing: open ? 'cubic-bezier(.3, .25, .2, 1)' : 'cubic-bezier(.55, 0, .6, 1)', fill: 'both' });
  }
  /** What is around him appears once the light has reached it. */
  private around(ms: number, delay: number) {
    for (const el of document.querySelectorAll('header, aside, #form, .senses, #say, #desk')) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms, delay, easing: 'ease-out', fill: 'backwards' });
  }

  /** In the app, `host` moves the window. */
  async open(host: BuddyApp | undefined, computer: boolean) {
    if (this.busy) return;
    const page = document.body.classList;
    if (still.matches) { this.swap(false); return; }
    this.busy = true;
    try {
      let from = this.middle();
      if (host) {
        page.add('gathering');
        await host.open(computer);
        page.add('spark');
        await wait(140);
        page.add('dark');
        from = (await host.grow()) ?? from;
      }
      this.swap(false);
      if (host) await drawn();
      const to = this.middle();
      page.add('opening');
      page.remove('gathering', 'spark', 'dark');
      const light = this.light(from.x, from.y, true, 760);
      this.face.animate([{ transform: `translate(${from.x - to.x}px, ${from.y - to.y}px) scale(.12)`, opacity: 0 }, { opacity: 1, offset: .15 }, { transform: 'none', opacity: 1 }], { duration: 760, easing: SOFT });
      this.around(420, 240);
      await Promise.race([light.finished, wait(1200)]);
      light.cancel();
    } finally { page.remove('gathering', 'spark', 'dark', 'opening'); this.busy = false; }
  }
  async close(host: BuddyApp | undefined) {
    if (this.busy) return;
    const page = document.body.classList;
    if (still.matches || !host) { this.swap(true); return; }
    this.busy = true;
    try {
      const at = this.middle();
      page.add('opening');
      const light = this.light(at.x, at.y, false, 460);
      this.face.animate([{ transform: 'none', opacity: 1 }, { transform: 'scale(.9)', opacity: 1, offset: .55 }, { transform: 'scale(.12)', opacity: 0 }], { duration: 470, easing: 'ease-in', fill: 'forwards' });
      await wait(480);
      page.add('dark', 'asleep', 'spark');
      for (const a of this.face.getAnimations()) a.cancel();
      light.cancel();
      page.remove('opening');
      this.swap(true);
      await host.shrink(at.x, at.y);
      await drawn();
      page.remove('dark');
      await drawn();
      page.remove('asleep', 'spark');
    } finally { page.remove('dark', 'asleep', 'spark', 'opening'); this.busy = false; }
  }
  /** Between him and his computer: he goes to his new place, and the screen lights up. */
  turn(change: () => void) {
    const page = document.body.classList;
    if (this.busy || still.matches || page.contains('simple')) return change();
    const a = this.face.getBoundingClientRect();
    change();
    const b = this.face.getBoundingClientRect();
    if (!a.width || !b.width) return;
    const size = Math.min(a.width / b.width, a.height / b.height);
    this.face.animate([{ transform: `translate(${a.left + a.width / 2 - b.left - b.width / 2}px, ${a.top + a.height / 2 - b.top - b.height / 2}px) scale(${size})` }, { transform: 'none' }], { duration: 620, easing: SOFT });
    document.getElementById('desk')!.animate([{ opacity: 0, transform: 'translateY(14px) scale(.985)' }, { opacity: 1, transform: 'none' }], { duration: 480, delay: 90, easing: SOFT, fill: 'backwards' });
    for (const el of document.querySelectorAll('aside, #form, .senses, #say')) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 360, delay: 120, easing: 'ease-out', fill: 'backwards' });
  }
}
