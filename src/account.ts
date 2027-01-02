import type { Identity } from '../server/identity.ts';

const HEADERS = { 'X-Buddy': '1', 'Content-Type': 'application/json' };
function make<K extends keyof HTMLElementTagNameMap>(tag: K, more: Partial<HTMLElementTagNameMap[K]> = {}, ...inside: Node[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  Object.assign(e, more);
  e.append(...inside);
  return e;
}
const hint = (text: string, role = '') => { const p = make('p', { className: 'hint', textContent: text }); if (role) p.setAttribute('role', role); return p; };
/** Opens in your normal browser. */
const go = (url: string) => window.open(url, '_blank', 'noopener');

/** In a few words, for the closed part of the settings */
export const brief = (i: Identity | null) => !i ? '' : i.stage === 'nowhere' ? 'Only in the app' : i.stage === 'off' ? 'Not connected' : i.stage === 'made' ? 'One step left' : i.stage === 'wrong' ? 'Needs a look' : i.guarded ? `Has his own account, ${i.account}` : 'Connected, but your main branch is open';

/** His account on GitHub, in the settings. What he is allowed to do is decided in server/github.ts, not here. */
export class AccountView {
  now: Identity | null = null;
  private box: HTMLElement;
  private sum: HTMLElement;
  private timer = 0;
  private until = 0;
  constructor(box: HTMLElement, sum: HTMLElement) {
    this.box = box;
    this.sum = sum;
    // You come back from GitHub: then something may have changed.
    window.addEventListener('focus', () => { if (this.open && this.now && this.now.stage !== 'nowhere') void this.refresh(); });
  }
  private get open() { return this.box.closest('details')?.open && this.box.getClientRects().length > 0; }
  async refresh() {
    if (!this.now) { this.sum.textContent = 'Looking it up'; this.box.replaceChildren(hint('Looking it up on GitHub…', 'status')); }
    const r = await fetch('/api/github', { headers: HEADERS }).then((r) => (r.ok ? r.json() : null)).catch(() => null) as Identity | null;
    if (!r) { if (!this.now) this.box.replaceChildren(hint('His account could not be looked up. Close this part and open it again.')); this.sum.textContent = ''; return; }
    const changed = JSON.stringify(r) !== JSON.stringify(this.now);
    this.now = r;
    this.sum.textContent = brief(r);
    if (changed) this.draw();
  }
  /** While you are on GitHub, looks now and then whether you are done. */
  private watch() {
    clearInterval(this.timer);
    this.until = Date.now() + 15 * 60_000;
    this.timer = window.setInterval(() => { if (Date.now() > this.until || this.now?.stage === 'ready') return clearInterval(this.timer); void this.refresh(); }, 5000);
  }
  private post(path: string, body: object) {
    return fetch(path, { method: 'POST', headers: HEADERS, body: JSON.stringify(body) }).then(async (r) => ({ ok: r.ok, ...(await r.json()) })).catch(() => ({ ok: false, why: 'That did not work.' })) as Promise<{ ok: boolean; open?: string; why?: string }>;
  }

  private draw() {
    const i = this.now!, all: Node[] = [];
    if (i.stage === 'nowhere') return this.box.replaceChildren(hint('This works only in the app, where your system keeps his key safe.'));
    if (i.stage === 'off') {
      const project = make('input', { value: i.repository, placeholder: 'owner/name', spellcheck: false, autocomplete: 'off', maxLength: 140 }), start = make('button', { textContent: 'Create his account' }), say = hint(i.why ?? '', 'status');
      const label = make('label', {}, make('span', { textContent: 'Your project on GitHub' }), project), form = make('form', {}, label, start);
      form.onsubmit = async (e) => {
        e.preventDefault();
        if (!project.value.trim()) return project.focus();
        start.disabled = true;
        say.textContent = '';
        const r = await this.post('/api/github/begin', { project: project.value });
        start.disabled = false;
        if (!r.ok || !r.open) { say.textContent = r.why ?? 'That did not work.'; return project.focus(); }
        say.textContent = 'Your browser is open. Confirm his name there, then choose "Only select repositories" and this project.';
        go(r.open);
        this.watch();
      };
      return this.box.replaceChildren(hint('An account of his own, so that what he suggests for your project carries his name and not yours. He shows you every change first, and only you can merge.'), form, say);
    }
    const off = make('button', { textContent: 'Disconnect' });
    let sure = false;
    off.onclick = async () => {
      if (!sure) { sure = true; off.textContent = i.account ? 'Yes, disconnect him' : 'Yes, forget his key'; setTimeout(() => { sure = false; off.textContent = i.account ? 'Disconnect' : 'Start over'; }, 5000); return; }
      off.disabled = true;
      const r = await this.post('/api/github/disconnect', {});
      if (!r.ok) { off.disabled = false; return this.box.append(hint(r.why ?? 'That did not work.', 'status')); }
      await this.refresh();
      const last = make('button', { textContent: 'Delete it on GitHub too' });
      last.onclick = () => go(i.manage!);
      if (i.manage) this.box.prepend(hint('His key is gone from this computer. His account still exists on GitHub until you delete it there.', 'status'), last);
    };
    const row = make('div', { className: 'row' });
    if (!i.account) off.textContent = 'Start over';
    if (i.stage === 'made') {
      const next = make('button', { textContent: 'Let him in' });
      next.onclick = () => { go(i.install!); this.watch(); };
      all.push(hint(`His account ${i.account} exists. Now let him into ${i.repository}: choose "Only select repositories" and this project.`));
      row.append(next);
    } else if (i.stage === 'wrong') {
      const again = make('button', { textContent: 'Try again' });
      again.onclick = async () => { again.disabled = true; await this.refresh(); again.disabled = false; };
      all.push(hint(i.why ?? 'Something is not right.', 'status'));
      row.append(again);
    } else {
      all.push(make('p', { textContent: `He is ${i.account} on GitHub, for ${i.repository}.`.replaceAll('-', '\u2011') }));
      if (i.guarded !== true) {
        const fix = make('button', { textContent: 'Protect it on GitHub' });
        fix.onclick = () => { go(`https://github.com/${i.repository}/settings/branches`); };
        all.push(hint(i.guarded === false ? 'Your main branch has no protection yet. Protect it before he starts, so that GitHub itself stops anything that skips you.' : 'He could not see whether your main branch is protected.'));
        row.append(fix);
      } else all.push(hint('Your main branch has rules on GitHub, so everything is ready. Ask him for a small change to begin with. He shows you all of it before it goes to GitHub.'));
      if (i.issues === false) {
        const give = make('button', { textContent: '1. Give the right' }), agree = make('button', { textContent: '2. Agree to it' });
        give.onclick = () => go(i.rights!);
        agree.onclick = () => go(i.agree!);
        all.push(hint('He cannot open issues yet, which is how he writes down ideas. First, under "Repository permissions", set Issues to "Read and write" and save. Then agree to it on the second page.'));
        row.append(give, agree);
      }
      if (i.wide) { const less = make('button', { textContent: 'Limit him to this project' }); less.onclick = () => go(i.install!); all.push(hint('You let him into all your projects. He uses only this one, but his key could open the others.')); row.append(less); }
    }
    row.append(off);
    this.box.replaceChildren(...all, row);
  }
}
