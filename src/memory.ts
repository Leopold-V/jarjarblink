import type { Change, Note, Section } from '../server/memory.ts';
import type { Turn } from '../server/types.ts';

const HEADERS = { 'X-Buddy': '1', 'Content-Type': 'application/json' };
const GROUPS: [Section, string][] = [['you', 'About you'], ['likes', 'How you like things'], ['projects', 'Projects'], ['lately', 'Lately']];
/** What the page writes for you when you make a gesture or hand him something */
const isStage = (t: Turn) => t.role === 'user' && /^\([\s\S]*\)$/.test(t.text.trim());

/** His notes as seen from the page: the list you can change, and the moment he brings it up to date. */
export class Notes {
  list: Note[] = [];
  /** How many there are, for the closed part of the settings */
  onCount: (n: number) => void = () => {};
  /** What was said while he was not to remember stays forgotten. */
  set on(on: boolean) { if (on && !this.active) this.skip = true; this.active = on; }
  get on() { return this.active; }
  private active = true;
  private skip = false;
  private gone: string[] = [];
  private upTo = 0;
  private triedAt = -Infinity;
  /** Shortest time until he tries again, in ms */
  private pause = 60_000;
  private busy = false;
  private box: HTMLElement;

  constructor(box: HTMLElement) { this.box = box; }

  async refresh() {
    const r = await fetch('/api/memory', { headers: HEADERS }).then((x) => (x.ok ? x.json() : null)).catch(() => null) as { notes: Note[] } | null;
    if (r) this.set(r.notes);
  }
  private set(list: Note[]) {
    const changed = JSON.stringify(list) !== JSON.stringify(this.list);
    this.list = list;
    this.onCount(list.length);
    // Never redraw under your cursor.
    if (changed && !this.box.contains(document.activeElement)) this.draw();
  }
  async change(c: Change & { byHimself?: boolean }, draw = false): Promise<boolean> {
    const r = await fetch('/api/memory', { method: 'POST', headers: HEADERS, body: JSON.stringify(c) }).then((x) => (x.ok ? x.json() : null)).catch(() => null) as { notes: Note[] } | null;
    if (!r) return false;
    // Otherwise he would write it down again from the same conversation.
    if (c.op === 'forget') this.gone.push(c.text);
    if (c.op === 'clear') { this.gone.push(...this.list.map((n) => n.text)); this.skip = true; }
    const different = JSON.stringify(r.notes) !== JSON.stringify(this.list);
    this.list = r.notes;
    this.onCount(r.notes.length);
    if (draw || !this.box.contains(document.activeElement)) this.draw();
    return different;
  }
  /** The sentence he prepared last time, if there is one. */
  async hello(language: string): Promise<string> {
    const r = await fetch('/api/memory/hello', { method: 'POST', headers: HEADERS, body: JSON.stringify({ language }) }).then((x) => (x.ok ? x.json() : null)).catch(() => null) as { hello: string } | null;
    return r?.hello ?? '';
  }
  /** Goes through what is new since last time. Only when there is something to go through. */
  async learn(turns: Turn[], language: string): Promise<string[]> {
    if (this.skip) { this.skip = false; this.upTo = turns.length; }
    if (!this.on || this.busy || performance.now() - this.triedAt < this.pause) return [];
    // A long day goes in parts, from its beginning, so that nothing of it is skipped.
    let end = this.upTo;
    for (let size = 0; end < turns.length && end - this.upTo < 40 && size < 15_000; end++) size += Math.min(1200, turns[end]!.text.length) + 8;
    const fresh = turns.slice(this.upTo, end), more = end < turns.length;
    if (fresh.reduce((n, t) => n + (t.role === 'user' && !isStage(t) ? t.text.length : 0), 0) < 60) { if (more) this.upTo = end; return []; }
    this.busy = true;
    this.triedAt = performance.now();
    // When it does not work he tries again later, less and less often. Nothing counts as done until then.
    this.pause = Math.min(3_600_000, this.pause * 2);
    try {
      const r = await fetch('/api/memory/learn', { method: 'POST', headers: HEADERS, body: JSON.stringify({ language, turns: fresh, gone: this.gone.slice(-40) }) });
      if (!r.ok) return [];
      const got = (await r.json()) as { notes: Note[]; learned: string[] };
      this.upTo = end;
      this.pause = more ? 0 : 60_000;
      this.set(got.notes);
      return got.learned;
    } catch { return []; } finally { this.busy = false; }
  }

  draw() {
    const parts: HTMLElement[] = [];
    for (const [section, title] of GROUPS) {
      const notes = this.list.filter((n) => n.section === section);
      if (!notes.length) continue;
      const head = document.createElement('h4'), ul = document.createElement('ul');
      head.textContent = title;
      for (const n of notes) {
        const li = document.createElement('li'), text = document.createElement('textarea'), off = document.createElement('button');
        text.value = n.text;
        text.rows = 1;
        text.maxLength = section === 'lately' ? 600 : 300;
        text.setAttribute('aria-label', `Note: ${n.text}`);
        text.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); text.blur(); } if (e.key === 'Escape') { e.stopPropagation(); text.value = n.text; text.blur(); } };
        text.onchange = () => { const to = text.value.trim(); void this.change(to ? { op: 'change', from: n.text, to } : { op: 'forget', text: n.text }, true); };
        off.textContent = 'Forget';
        off.setAttribute('aria-label', `Forget: ${n.text}`);
        off.onclick = () => void this.change({ op: 'forget', text: n.text }, true);
        li.append(text, off);
        ul.append(li);
      }
      parts.push(head, ul);
    }
    if (!parts.length) { const p = document.createElement('p'); p.className = 'hint'; p.textContent = 'Nothing yet. Tell him about your work, or say "remember that...".'; parts.push(p); }
    const all = document.createElement('button');
    let sure = false;
    all.textContent = 'Forget everything';
    all.onclick = () => { if (!sure) { sure = true; all.textContent = 'Forget all of it, for good?'; setTimeout(() => { sure = false; all.textContent = 'Forget everything'; }, 5000); return; } void this.change({ op: 'clear' }, true); };
    if (this.list.length) parts.push(all);
    this.box.replaceChildren(...parts);
  }
}
