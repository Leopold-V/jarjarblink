import { checksOf, flagged, sizeOf, type Needs } from './cards.ts';

type Proposed = Extract<Needs, { kind: 'propose' }>;
function make<K extends keyof HTMLElementTagNameMap>(tag: K, more: Partial<HTMLElementTagNameMap[K]> = {}, ...inside: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  Object.assign(e, more);
  e.append(...inside);
  return e;
}
/** The changes, one piece per file. Everything in it is text from his work, so it is only ever put in as text. */
export function pieces(diff: string): { name: string; note: string; lines: { kind: '+' | '-' | ' ' | '@'; text: string }[] }[] {
  const out: ReturnType<typeof pieces> = [];
  let inside = false, between = '';
  for (const l of diff.split('\n')) {
    const only = /^Only in between, in commit (\w+):$/.exec(l);
    if (only) { between = only[1]!; inside = false; continue; }
    const head = /^diff --(?:git a\/(.*) b\/(.*)|cc (.*)|combined (.*))$/.exec(l);
    if (head) { out.push({ name: head[2] ?? head[3] ?? head[4]!, note: between && `commit ${between}`, lines: [] }); inside = false; continue; }
    const now = out.at(-1);
    if (!now) continue;
    if (l.startsWith('@@')) { inside = true; now.lines.push({ kind: '@', text: '' }); continue; }
    // Names and modes that are not in the changed lines themselves: nothing may be hidden.
    if (!inside) { if (/^(new file|deleted file|old mode|new mode|rename|similarity|Binary )/.test(l) && !/^similarity/.test(l)) now.note = [now.note, l.replace(/^(new|deleted) file mode \d+$/, '$1 file').replace(/$/, / mode 100755$/.test(l) ? ', can be run' : '')].filter(Boolean).join(', '); continue; }
    now.lines.push(l[0] === '+' || l[0] === '-' ? { kind: l[0], text: l.slice(1) } : { kind: ' ', text: l.slice(1) });
  }
  return out;
}

/** Letters that cannot be seen, or that turn the order of a line round, are spelled out. */
export const visible = (t: string) => t.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (c) => (c === '\t' ? c : `⟨${c.codePointAt(0)!.toString(16).padStart(4, '0')}⟩`));

/** All that would go to GitHub, before you agree. It never decides anything by itself: the two buttons at the bottom are the same as on the card. */
export class Review {
  private box: HTMLDialogElement;
  onYes: () => void = () => {};
  onNo: () => void = () => {};
  constructor(box: HTMLDialogElement) {
    this.box = box;
    // Closing it is neither yes nor no: the card is still there.
    box.addEventListener('click', (e) => { if (e.target === box) box.close(); });
  }
  close() { if (this.box.open) this.box.close(); }
  show(e: Proposed, lang: 'en' | 'fr') {
    const fr = lang === 'fr', { plan, diff, files } = e.card, later = make('button', { textContent: fr ? 'Fermer' : 'Close', type: 'button' }), no = make('button', { textContent: fr ? 'Non' : 'No', type: 'button' }), yes = make('button', { textContent: fr ? 'Oui, envoie' : 'Yes, send it', type: 'button', className: 'main', disabled: true });
    later.onclick = () => this.box.close();
    no.onclick = () => { this.box.close(); this.onNo(); };
    yes.onclick = () => { this.box.close(); this.onYes(); };
    setTimeout(() => { yes.disabled = false; }, 700);
    const title = make('h2', { id: 'reviewTitle', textContent: plan.kind === 'comment' ? (fr ? `Commentaire sur ${plan.on === 'pull' ? 'la pull request' : "l'issue"} n° ${plan.number}` : `Comment on ${plan.on === 'pull' ? 'pull request' : 'issue'} #${plan.number}`) : plan.title });
    const body = make('div', { className: 'pages', tabIndex: 0 });
    body.setAttribute('role', 'region');
    body.setAttribute('aria-label', fr ? 'Ce qui serait envoyé' : 'What would be sent');
    body.append(make('p', { className: 'words', textContent: plan.text }));
    const flags = flagged(e, lang), look = flags.length ? [make('section', { className: 'flags' }, make('h3', { textContent: fr ? 'À regarder avant de dire oui' : 'Look at these before you say yes' }), make('ul', {}, ...flags.map((f) => make('li', {}, make('b', { textContent: f.what }), ` ${fr ? 'dans' : 'in'} ${f.where}${f.found ? `: ${f.found}` : ''}`))))] : [];
    if (plan.kind !== 'change') body.append(...look);
    else {
      const bad = plan.draft;
      const facts = make('ul', { className: 'facts' }, make('li', {}, `${plan.repository}, ${plan.branch} → ${plan.base}`), make('li', { textContent: sizeOf(e, lang) }), make('li', { className: bad ? 'bad' : '', textContent: checksOf(e, lang) }));
      body.append(facts);
      body.append(...look);
      const all = pieces(diff), many = all.reduce((n, p) => n + p.lines.length, 0) > 1500;
      for (const p of all) {
        const plus = p.lines.filter((l) => l.kind === '+').length, minus = p.lines.filter((l) => l.kind === '-').length;
        const code = make('pre', {}, ...p.lines.map((l) => { const s = make('span', { className: { '+': 'plus', '-': 'minus', ' ': '', '@': 'gap' }[l.kind], textContent: l.kind === '@' ? '⋯' : `${l.kind}${visible(l.text.replace(/\r$/, ''))}` }); return s; }));
        body.append(make('details', { open: !many }, make('summary', {}, make('span', { textContent: visible(p.name) }), make('small', { textContent: [p.note, plus && `+${plus}`, minus && `−${minus}`].filter(Boolean).join('  ') })), code));
      }
      // The list comes from our own git. If a file had nothing to show, it is still named.
      const missing = files.filter((f) => !all.some((p) => p.name === f.path || p.name === `"${f.path}"`));
      if (missing.length) body.append(make('p', { className: 'words', textContent: `${fr ? 'Aussi' : 'Also'}: ${missing.map((f) => f.path).join(', ')}` }));
    }
    this.box.replaceChildren(make('header', {}, title, later), body, make('footer', {}, make('p', { textContent: plan.kind !== 'change' ? '' : fr ? 'Toi seul peux fusionner, plus tard, sur GitHub.' : 'Only you can merge it, later, on GitHub.' }), no, yes));
    if (!this.box.open) this.box.showModal();
    body.focus();
  }
}
