import { join } from 'node:path';
import { broker, isHis, material, redact, type Account as Who, type Card, type Plan, type Pull, type Reply, type Setup, type Sources, type Tokens } from './github.ts';
import { Account, hub, NotNow } from './identity.ts';
import { Problem, Workshop, type Checked, type Settings } from './workshop.ts';

/** A proposal that waits for your yes, with what his checks said about it. */
export type Proposal = { card: Card; checked: Omit<Checked, 'output'> | null };
export type Told = { ok: boolean; text: string };
/** What a job gets: he can work on the code and propose. He can't say yes, and never sees a key. */
export interface Hands {
  readonly repository: string;
  act(asked: Record<string, unknown>): Promise<Told | { proposal: Proposal; asked: object }>;
  /** Sends what you agreed to. link: what came of it on GitHub */
  send(id: string, asked: object): Promise<Told & { link?: string; name?: string }>;
  /** The job is over. What he committed is kept. */
  end(): Promise<void>;
  halt(): void;
}
const TOOLS = new Set(['files', 'search', 'read', 'replace', 'create', 'remove', 'move', 'undo', 'diff', 'commit', 'test']);
type Session = { who: Setup; keys: Tokens; repository: string; workshop: Workshop; rules: ReturnType<typeof broker>; branch: string; checked: Checked | null };

/**
 * Puts it all together: his account (identity.ts), the rules (github.ts) and the place where he works (workshop.ts).
 * It is the only code that changes anything on GitHub, and only in `send`, with a plan that the rules gave out for your yes.
 */
export class Connector {
  private account: Account;
  private folder: string;
  private get: typeof fetch;
  private more: Partial<Settings>;
  private session: Promise<Session> | null = null;
  constructor(account: Account, folder: string, get: typeof fetch = fetch, more: Partial<Settings> = {}) { this.account = account; this.folder = folder; this.get = get; this.more = more; }

  private start(): Promise<Session> {
    return (this.session ??= this.open().catch((e: unknown) => { this.session = null; throw e; }));
  }
  private async open(): Promise<Session> {
    const { who, keys } = await this.account.access(), at = `${who.repository.owner}/${who.repository.name}`;
    const workshop = new Workshop({ repository: who.repository, folder: join(this.folder), author: { name: 'Jarjarblink', email: `${who.bot.id}+${who.bot.login}@users.noreply.github.com` }, ...this.more });
    const s: Session = { who, keys, repository: at, workshop, rules: null!, branch: '', checked: null };
    s.rules = broker(who, this.sources(s));
    return s;
  }
  private async ask(s: Session, path: string, method = 'GET', body?: object) { return hub(this.get, path, await s.keys.token(), method, body); }

  /** What the rules want to know, asked of GitHub at that moment. An answer that is not clear is an error, and then nothing is sent. */
  private sources(s: Session): Sources {
    const ref = async (name: string) => {
      const { status, data } = await this.ask(s, `/repos/${s.repository}/git/ref/heads/${name.split('/').map(encodeURIComponent).join('/')}`);
      if (status === 404) return null;
      if (status !== 200 || data?.ref !== `refs/heads/${name}` || data.object?.type !== 'commit') throw new Error('no clear answer about a branch');
      return data.object.sha as string;
    };
    return {
      remote: async (_repo, branch) => {
        const { data } = await this.ask(s, `/repos/${s.repository}`), main = data?.default_branch;
        if (typeof main !== 'string') throw new Error('no clear answer about the project');
        const [base, there, list] = await Promise.all([ref(main), ref(branch), this.ask(s, `/repos/${s.repository}/contents/docs/requests?ref=${encodeURIComponent(main)}`)]);
        if (!base || (list.status !== 404 && !Array.isArray(list.data))) throw new Error('no clear answer about the main branch');
        return { repository: data.full_name, defaultBranch: main, base, branch: there, requests: list.status === 404 ? [] : list.data.map((f: any) => String(f?.name)) };
      },
      work: async (repo, branch, remote) => {
        const work = await s.workshop.work(repo, branch, remote);
        return { ...work, passed: s.checked?.outcome === 'passed' && s.checked.commit === work.head };
      },
      pull: (_repo, number) => this.pull(s, number),
    };
  }
  private async pull(s: Session, number: number): Promise<Pull> {
    const { status, data: d } = await this.ask(s, `/repos/${s.repository}/pulls/${number}`);
    if (status !== 200) throw new Error('no such pull request');
    return shape(d);
  }

  /** For the job. null: he has no account, so there is nothing he could do. */
  async his(): Promise<Hands | null> {
    const repository = await this.account.project();
    if (!repository) return null;
    return Object.freeze({
      repository,
      act: (asked: Record<string, unknown>) => this.act(asked),
      send: (id: string, asked: object) => this.send(id, asked),
      end: async () => { const s = await this.session?.catch(() => null); await s?.workshop.close().catch(() => {}); if (s) s.branch = ''; },
      halt: () => { void this.session?.then((s) => s.workshop.close(), () => {}); },
    });
  }
  /** Only for the buttons of your window. print: of the card you had in front of you. */
  async yes(id: string, print: string) { return !!(await this.session?.catch(() => null))?.rules.yours.yes(id, print); }
  async no(id: string) { (await this.session?.catch(() => null))?.rules.yours.no(id); }
  /** What the workshop is doing, while it opens or runs the checks */
  async state(): Promise<string> { return (await this.session?.catch(() => null))?.workshop.status.detail ?? ''; }
  /** You disconnected him. */
  async forget() { const s = await this.session?.catch(() => null); this.session = null; await s?.workshop.close().catch(() => {}); }

  private async act(all: Record<string, unknown>) {
    const { do: what, action: _, ...rest } = all;
    try {
      const s = await this.start();
      if (what === 'open') {
        const o = await s.workshop.open(String(rest.branch ?? ''));
        s.branch = o.branch;
        s.checked = null;
        return { ok: true, text: `The code of ${s.repository} is open on your branch ${o.branch}${o.from === 'main' ? ', fresh from the main branch' : o.from === 'github' ? ', with what you already sent to GitHub' : ', with what you did here before'}. If there is a CLAUDE.md or README.md, read it first: it says how this project is made.` };
      }
      if (typeof what === 'string' && TOOLS.has(what)) {
        const did = await s.workshop.act({ ...rest, action: what });
        if (did.checked) s.checked = did.checked;
        return { ok: did.ok, text: did.text };
      }
      if (what === 'propose' || what === 'comment') {
        const asked = what === 'comment' ? { kind: 'comment', pull: rest.pull, text: rest.text } : { kind: rest.kind ?? 'change', branch: s.branch, title: rest.title, text: rest.text };
        if (what === 'propose' && !s.branch) return { ok: false, text: 'Open the project first.' };
        const r = await s.rules.his.propose(asked);
        if (!r.ok) return { ok: false, text: `This cannot be proposed: ${r.why.join('; ')}.` };
        const { plan } = r.card, c = plan.kind !== 'comment' && s.checked?.commit === plan.head ? s.checked : null;
        return { proposal: { card: r.card, checked: c && { outcome: c.outcome, commit: c.commit, seconds: c.seconds, count: c.count, why: c.why, packages: c.packages } }, asked };
      }
      if (what === 'pulls') return { ok: true, text: await this.pulls(s, rest.pull) };
      return { ok: false, text: `There is no such thing to do. Possible: open, ${[...TOOLS].join(', ')}, propose, comment, pulls.` };
    } catch (e) { return { ok: false, text: this.say(e) }; }
  }
  private say(e: unknown) {
    if (e instanceof NotNow || e instanceof Problem) return e.message;
    console.error('GitHub:', redact(e instanceof Error ? e.message : String(e)));
    return 'That did not work. GitHub gave no clear answer.';
  }

  /** His own open pull requests, or all that was written on one of them, with how GitHub's checks went. */
  private async pulls(s: Session, number: unknown): Promise<string> {
    if (number === undefined) {
      const { data } = await this.ask(s, `/repos/${s.repository}/pulls?state=open&per_page=50`);
      if (!Array.isArray(data)) throw new Error('no list');
      const mine = data.filter((d) => isHis(shape(d), s.who));
      return mine.length ? `Your open pull requests:\n${mine.map((d) => `#${d.number} ${clip(d.title, 120)} (branch ${d.head.ref}${d.draft ? ', a draft' : ''})`).join('\n')}` : 'You have no open pull requests.';
    }
    if (!Number.isSafeInteger(number) || (number as number) < 1) return '"pull" must be a number.';
    const at = `/repos/${s.repository}`, { status, data: d } = await this.ask(s, `${at}/pulls/${number}`);
    if (status !== 200 || !isHis(shape(d), s.who)) return 'That is not a pull request of yours.';
    const [talk, lines, reviews, checks] = await Promise.all([`${at}/issues/${number}/comments?per_page=50`, `${at}/pulls/${number}/comments?per_page=50`, `${at}/pulls/${number}/reviews?per_page=50`].map((p) => this.ask(s, p)).concat(hub(this.get, `${at}/commits/${d.head.sha}/check-runs`, null).catch(() => ({ status: 0, data: null }))));
    const reply = (x: any, text: string): Reply & { at: string } => ({ author: who(x.user), via: x.performed_via_github_app?.slug ?? null, text, at: String(x.created_at ?? x.submitted_at ?? '') });
    const all = [...list(talk).map((x) => reply(x, String(x.body ?? ''))), ...list(lines).map((x) => reply(x, `(on ${x.path}${x.line ? `, line ${x.line}` : ''}) ${x.body ?? ''}`)), ...list(reviews).filter((x) => x.body || x.state !== 'COMMENTED').map((x) => reply(x, `(review: ${String(x.state).toLowerCase().replace('_', ' ')}) ${x.body ?? ''}`))].sort((a, b) => a.at.localeCompare(b.at));
    const runs = (checks?.data?.check_runs ?? []) as any[];
    return [
      `Pull request #${number} is ${d.merged ? 'merged' : d.state === 'open' ? (d.draft ? 'open, as a draft' : 'open') : 'closed without merging'}, on your branch ${d.head.ref}.`,
      runs.length ? `GitHub's checks: ${runs.slice(0, 10).map((r) => `${clip(r.name, 40)} ${r.status === 'completed' ? r.conclusion : 'still running'}`).join(', ')}.` : "GitHub's checks: nothing to see yet.",
      all.length ? material(all, s.who) : 'Nobody has written anything on it.',
    ].join('\n');
  }

  private async send(id: string, asked: object): Promise<Told & { link?: string; name?: string }> {
    try {
      const s = await this.start(), r = await s.rules.his.use(id, asked);
      if (!r.ok) return { ok: false, text: `Nothing was sent: ${r.why.join('; ')}.` };
      return await this.deliver(s, r.plan);
    } catch (e) { return { ok: false, text: this.say(e) }; }
  }
  private async deliver(s: Session, p: Plan): Promise<Told & { link?: string; name?: string }> {
    const at = `/repos/${s.repository}`, page = `https://github.com/${s.repository}`;
    if (p.kind === 'comment') {
      const { status } = await this.ask(s, `${at}/issues/${p.pull}/comments`, 'POST', { body: p.text });
      return status === 201 ? { ok: true, text: `Your comment is on pull request #${p.pull}.`, link: `${page}/pull/${p.pull}`, name: `Comment on #${p.pull}` } : { ok: false, text: 'GitHub did not take the comment.' };
    }
    await s.workshop.copy.push(p.branch, p.head, p.was, await s.keys.token());
    // From here on the code is there. Whatever happens next must not be told as "nothing was sent".
    try {
      const open = await this.ask(s, `${at}/pulls?state=open&head=${encodeURIComponent(`${s.who.repository.owner}:${p.branch}`)}`), old = list(open).find((d) => isHis(shape(d), s.who) && d.head.ref === p.branch);
      if (open.status !== 200) throw new Error('no list');
      const { status, data } = old ? await this.ask(s, `${at}/pulls/${old.number}`, 'PATCH', { title: p.title, body: p.text }) : await this.ask(s, `${at}/pulls`, 'POST', { title: p.title, body: p.text, head: p.branch, base: p.base, draft: p.draft, maintainer_can_modify: false });
      if (status !== 200 && status !== 201) throw new Error(`answer ${status}`);
      const n = data.number as number;
      return { ok: true, text: `Pull request #${n} is ${old ? 'up to date with your new work' : p.draft ? 'open, as a draft' : 'open'}: ${page}/pull/${n}. Only your colleague can merge it. GitHub runs its own checks now.`, link: `${page}/pull/${n}`, name: `Pull request #${n}` };
    } catch (e) {
      this.say(e);
      return { ok: false, text: `The code is on GitHub, on the branch ${p.branch}, but the pull request could not be opened. Your colleague can open it here: ${page}/pull/new/${p.branch}`, link: `${page}/pull/new/${p.branch}`, name: `Branch ${p.branch}` };
    }
  }
}
const list = (r: { data: any } | undefined): any[] => (Array.isArray(r?.data) ? r.data : []);
const clip = (t: unknown, most: number) => String(t ?? '').replace(/[^\P{C}]/gu, '').replace(/[[\]]/g, '').slice(0, most);
const who = (u: any): Who => ({ id: u?.id, login: String(u?.login ?? ''), type: String(u?.type ?? '') });
const shape = (d: any): Pull => ({ repository: String(d?.base?.repo?.full_name ?? ''), number: d?.number, author: who(d?.user), from: String(d?.head?.repo?.full_name ?? ''), branch: String(d?.head?.ref ?? ''), open: d?.state === 'open', locked: d?.locked === true });
