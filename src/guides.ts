import type { Stored } from '../server/guides.ts';
import { LIMITS, readGuide, writeGuide, type Hint, type KeptGuide } from './guide.ts';

const HEADERS = { 'X-Buddy': '1', 'Content-Type': 'application/json' };
function make<K extends keyof HTMLElementTagNameMap>(tag: K, more: Partial<HTMLElementTagNameMap[K]> = {}, ...inside: Node[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  Object.assign(e, more);
  e.append(...inside);
  return e;
}
const steps = (g: KeptGuide) => make('ol', {}, ...g.steps.map((s) => make('li', { textContent: s.what ? `${s.say} (${s.what})` : s.say })));

/** The guides he kept, as seen from the page: the list in the settings, and files that come and go. */
export class KeptGuides {
  list: Stored[] = [];
  /** How many there are, for the closed part of the settings */
  onCount: (n: number) => void = () => {};
  onStart: (g: Stored) => void = () => {};
  onKept: (g: Stored) => void = () => {};
  private box: HTMLElement;
  private opened: HTMLElement;
  constructor(box: HTMLElement, opened: HTMLElement) { this.box = box; this.opened = opened; }

  async refresh() {
    const r = await this.call('/api/guides');
    if (!r) return;
    const changed = JSON.stringify(r.guides) !== JSON.stringify(this.list);
    this.list = r.guides;
    this.onCount(r.guides.length);
    // Never redraw under your cursor.
    if (changed && !this.box.contains(document.activeElement)) this.draw();
  }
  private async call(path: string, body?: object) {
    return fetch(path, { headers: HEADERS, ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}) }).then((r) => (r.ok ? r.json() : null)).catch(() => null) as Promise<{ guides: Stored[]; kept?: Stored } | null>;
  }
  private async change(body: object, path = '/api/guides') {
    const r = await this.call(path, body);
    if (r) { this.list = r.guides; this.onCount(r.guides.length); }
    this.draw();
    return r?.kept ?? null;
  }
  /** Writes down what he has just shown. */
  keep(goal: string, shown: Hint[], language: string) { return this.change({ goal, steps: shown.slice(-80), language }, '/api/guides/keep'); }

  /** A file from somebody else: you see everything it says before it is kept. */
  async open(file: File) {
    const g = file.size > LIMITS.file * 4 ? null : readGuide(await file.text().catch(() => ''));
    const close = () => this.opened.replaceChildren();
    if (!g) return this.opened.replaceChildren(make('p', { className: 'hint', textContent: `${file.name} is not a guide that he can read.` }));
    const yes = make('button', { textContent: 'Keep it', className: 'main' }), no = make('button', { textContent: "Don't keep it" });
    no.onclick = close;
    yes.onclick = async () => {
      yes.disabled = true;
      const kept = await this.change({ op: 'add', text: writeGuide(g) });
      if (!kept) return this.opened.replaceChildren(make('p', { className: 'hint', textContent: 'It could not be kept. He keeps at most 60 guides.' }));
      close();
      this.onKept(kept);
    };
    this.opened.replaceChildren(make('h4', { textContent: g.name }), make('p', { className: 'hint', textContent: g.goal }), make('p', { className: 'hint', textContent: 'Read the steps first. He uses them only as hints, but somebody else may have written them.' }), steps(g), make('div', { className: 'row' }, no, yes));
    this.opened.scrollIntoView({ block: 'nearest' });
  }

  draw() {
    if (!this.list.length) return this.box.replaceChildren(make('p', { className: 'hint', textContent: 'Nothing yet. After he has guided you through something, he asks whether to keep it.' }));
    this.box.replaceChildren(make('ul', {}, ...this.list.map((g) => {
      const name = make('input', { value: g.name, maxLength: LIMITS.name });
      name.setAttribute('aria-label', `Name of the guide: ${g.name}`);
      name.onkeydown = (e) => { if (e.key === 'Enter') name.blur(); if (e.key === 'Escape') { e.stopPropagation(); name.value = g.name; name.blur(); } };
      name.onchange = () => { if (name.value.trim()) void this.change({ op: 'rename', id: g.id, name: name.value }); else name.value = g.name; };
      const start = make('button', { textContent: 'Start' }), save = make('button', { textContent: 'Save as file' }), off = make('button', { textContent: 'Delete' });
      for (const [b, what] of [[start, 'Start'], [save, 'Save as file'], [off, 'Delete']] as const) b.setAttribute('aria-label', `${what}: ${g.name}`);
      start.onclick = () => this.onStart(g);
      save.onclick = () => {
        const url = URL.createObjectURL(new Blob([writeGuide({ ...g, foreign: false })], { type: 'text/markdown' }));
        make('a', { href: url, download: `${g.id}.md` }).click();
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      };
      let sure = false;
      off.onclick = () => { if (sure) return void this.change({ op: 'remove', id: g.id }); sure = true; off.textContent = 'Delete for good?'; setTimeout(() => { sure = false; off.textContent = 'Delete'; }, 5000); };
      return make('li', {}, name, make('details', {}, make('summary', { textContent: `${g.steps.length} ${g.steps.length === 1 ? 'step' : 'steps'}${g.foreign ? ', from a file' : ''}` }), steps(g)), make('div', { className: 'row' }, start, save, off));
    })));
  }
}
