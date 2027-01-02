import { createPrivateKey, createSign, randomBytes, timingSafeEqual } from 'node:crypto';
import { MORE, RIGHTS, repository, setup, tokens, type Grant, type Repository, type Setup, type Tokens } from './github.ts';

/**
 * His own account on GitHub: an app that belongs to you, made with two presses on GitHub's own pages.
 * Its private key goes from GitHub to this file and into the safe of your system (desktop/keeper.ts). Nothing else ever gets it:
 * not the page, not the AI, not his computer, not the log.
 */
export interface Safe { save(text: string): Promise<void>; load(): Promise<string | null>; clear(): Promise<void> }
type Kept = { repository: string; id: number; slug: string; pem: string; owner: { id: number; login: string } };
/** off: no account yet. made: he has one, but is not let into the project. wrong: it is there but does not work, and `why` says what to do. */
export type Identity = { stage: 'nowhere' | 'off' | 'made' | 'ready' | 'wrong'; repository: string; account?: string; why?: string; install?: string; manage?: string; /** the main branch has rules on GitHub. null: could not be seen */ guarded?: boolean | null; /** he was let into all projects, not only this one */ wide?: boolean; /** may he open issues? An account from before issues has to be given that right first */ issues?: boolean; /** where you give it, and where you then agree to it */ rights?: string; agree?: string };

const API = 'https://api.github.com', HOUR = 60 * 60_000;
export class NotNow extends Error {}
const b64 = (x: object) => Buffer.from(JSON.stringify(x)).toString('base64url');
/** The short note with which the app shows who it is. It counts for nine minutes. */
export function note(id: number, pem: string, now = Date.now()) {
  const t = Math.floor(now / 1000), body = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iat: t - 60, exp: t + 540, iss: String(id) })}`;
  return `${body}.${createSign('RSA-SHA256').update(body).sign(createPrivateKey(pem), 'base64url')}`;
}
/** One question to GitHub. It never says what GitHub answered when something went wrong: there may be a key in it. */
export async function hub(get: typeof fetch, path: string, key: string | null, method = 'GET', body?: object): Promise<{ status: number; data: any }> {
  const r = await get(API + path, {
    method, redirect: 'manual', signal: AbortSignal.timeout(20_000), ...(body ? { body: JSON.stringify(body) } : {}),
    headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'jarjarblink', ...(key ? { Authorization: `Bearer ${key}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
  }).catch(() => { throw new NotNow('GitHub did not answer. Is the internet working?'); });
  return { status: r.status, data: r.ok ? await r.json().catch(() => null) : null };
}
function readKept(text: string | null): Kept | null {
  try {
    const k = JSON.parse(text ?? 'null');
    repository(k.repository);
    return Number.isSafeInteger(k.id) && SLUG.test(k.slug) && typeof k.pem === 'string' && Number.isSafeInteger(k.owner?.id) && typeof k.owner.login === 'string' ? k : null;
  } catch { return null; }
}
const SLUG = /^[a-z\d](?:-?[a-z\d]){0,60}$/i;
const PLAIN = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff' };
const html = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
type Page = { code: number; headers: Record<string, string>; body: string };
function page(code: number, title: string, text: string, more = '', policy = ''): Page {
  const style = 'html{background:#0d101a;color:#e9ecf6;font:17px/1.55 system-ui,sans-serif}body{margin:0;min-height:100vh;display:grid;place-items:center}main{max-width:25rem;padding:2rem}h1{font-size:1.5rem;font-weight:500;margin:1.6rem 0 .5rem}p{margin:0;color:#aab1c8}i{display:inline-block;width:12px;height:26px;margin-right:16px;border-radius:9px;background:#d5e6ff;box-shadow:0 0 22px #7fb0ff}button{margin-top:1.4rem;padding:.7rem 1.2rem;border:0;border-radius:10px;background:#d5e6ff;color:#0d101a;font:inherit;font-weight:500;cursor:pointer}';
  return { code, headers: { ...PLAIN, 'Content-Security-Policy': `default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; ${policy || "form-action 'none'"}` }, body: `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${html(title)}</title><style>${style}</style><main><i></i><i></i><h1>${html(title)}</h1><p>${html(text)}</p>${more}</main></html>` };
}

/** GitHub refuses a name that is somebody's account, and "jarjarblink" is one. With yours behind it, it is free and says whose he is. */
export const appName = (name: string, project: string) => `${name} for ${project.split('/')[0]}`.slice(0, 34).replace(/[ -]+$/, '');

export class Account {
  private safe: Safe | null;
  private home: string;
  private name: string;
  private get: typeof fetch;
  private now: () => number;
  private going: { state: string; repository: string; until: number } | null = null;
  private kept: Promise<Kept | null> | null = null;
  private key: { app: number; until: number; issues: boolean; token: string } | null = null;
  private bot: { app: number; id: number; login: string } | null = null;
  /** What could not be kept or made, said once more in the settings */
  private last = '';
  /** safe: null in a browser, where there is no good place for a key. home: where this server is. */
  constructor(safe: Safe | null, home: string, name: string, get: typeof fetch = fetch, now: () => number = Date.now) { this.safe = safe; this.home = home; this.name = name; this.get = get; this.now = now; }

  /** When the safe cannot be opened, that is not the same as having no account: it is tried again next time. */
  private mine() {
    return (this.kept ??= this.safe!.load().then(readKept, () => { this.kept = null; throw new NotNow('The safe of your computer could not be opened, so his key is out of reach.'); }));
  }
  private ask(path: string, key: string | null, method = 'GET', body?: object) { return hub(this.get, path, key, method, body); }

  /** Starts it all. Gives back the page to open in your normal browser, where you are signed in to GitHub. */
  async begin(project: unknown): Promise<string> {
    if (!this.safe) throw new NotNow('This works only in the app.');
    if (await this.mine()) throw new NotNow('He already has an account. Disconnect it first.');
    let repo: Repository;
    try { repo = repository(String(project).trim().replace(/^https:\/\/github\.com\//i, '').replace(/(\.git)?\/?$/i, '')); } catch { throw new NotNow('Write the project as owner/name, as in its address on GitHub.'); }
    const { status, data } = await this.ask(`/repos/${repo.owner}/${repo.name}`, null);
    if (status === 403 || status === 429) throw new NotNow('GitHub asks to wait a while. Try again in an hour.');
    if (status !== 200 || typeof data?.full_name !== 'string') throw new NotNow('There is no public project with this name on GitHub.');
    // Before you make anything on GitHub that he could not keep
    try { await this.safe.save('-'); await this.safe.clear(); } catch { throw new NotNow('This computer has no safe place for his key, so he cannot have an account here.'); }
    this.last = '';
    this.going = { state: randomBytes(24).toString('hex'), repository: data.full_name, until: this.now() + HOUR };
    return `/github/new?state=${this.going.state}`;
  }
  private fits(state: string | null) {
    const g = this.going, a = Buffer.from(state ?? ''), b = Buffer.from(g?.state ?? '');
    return g && this.now() < g.until && a.length === b.length && timingSafeEqual(a, b) ? g : null;
  }

  /** The three pages your browser passes through. */
  async visit(url: URL): Promise<Page> {
    const old = () => page(410, 'This link is no longer valid', 'Go back to the settings and start again.');
    if (url.pathname === '/github/done') return page(200, `${this.name} has his own account`, 'You can close this page. His settings show whether everything works.');
    const g = this.fits(url.searchParams.get('state'));
    if (!g) return old();
    if (url.pathname === '/github/new') {
      const nonce = randomBytes(16).toString('base64');
      const manifest = { name: appName(this.name, g.repository), url: `https://github.com/${g.repository}`, description: 'An AI colleague who suggests changes. He cannot approve anything himself.', redirect_url: `${this.home}/github/back`, setup_url: `${this.home}/github/done`, public: false, default_permissions: { contents: MORE.contents, pull_requests: MORE.pull_requests, issues: MORE.issues }, default_events: [] };
      return page(200, 'On to GitHub', 'There you confirm his name.', `<form method="post" action="https://github.com/settings/apps/new?state=${g.state}"><input type="hidden" name="manifest" value="${html(JSON.stringify(manifest))}"><button>Continue</button></form><script nonce="${nonce}">document.forms[0].submit()</script>`, `script-src 'nonce-${nonce}'; form-action https://github.com`);
    }
    if (url.pathname !== '/github/back') return old();
    // Used up at once, so the same answer never counts twice.
    this.going = null;
    const code = url.searchParams.get('code') ?? '';
    const failed = (why: string) => { this.last = why; return page(502, 'That did not work', why); };
    if (!/^[\w-]{10,200}$/.test(code)) return failed('GitHub sent no answer that he can use. Start again in the settings.');
    try {
      const { status, data: d } = await this.ask(`/app-manifests/${code}/conversions`, null, 'POST');
      const k = status === 201 || status === 200 ? readKept(JSON.stringify({ repository: g.repository, id: d?.id, slug: d?.slug, pem: d?.pem, owner: { id: d?.owner?.id, login: d?.owner?.login } })) : null;
      if (!k) return failed('GitHub did not hand over his account. Start again in the settings.');
      await this.safe!.save(JSON.stringify(k));
      this.kept = Promise.resolve(k);
      return { code: 302, headers: { ...PLAIN, Location: install(k) }, body: '' };
    } catch (e) { return failed(e instanceof NotNow ? e.message : 'His key could not be kept safely on this computer, so it was thrown away. Delete the new app on GitHub, then start again.'); }
  }

  /** Makes a key for one hour, for this project only. */
  private async mint(k: Kept, installation: number, ask: object): Promise<Grant> {
    const { data } = await this.ask(`/app/installations/${installation}/access_tokens`, note(k.id, k.pem, this.now()), 'POST', ask);
    return data;
  }
  private async place(k: Kept) {
    const r = await this.ask(`/repos/${k.repository}/installation`, note(k.id, k.pem, this.now()));
    return { status: r.status, id: r.data?.id as number, wide: r.data?.repository_selection === 'all', asleep: !!r.data?.suspended_at, issues: r.data?.permissions?.issues === 'write' };
  }
  /** For the connector. Every key is checked again by `tokens`. */
  async access(known?: Awaited<ReturnType<Account['place']>>): Promise<{ who: Setup; keys: Tokens; issues: boolean }> {
    const k = this.safe && (await this.mine());
    if (!k) throw new NotNow('He has no account on GitHub yet.');
    const at = known ?? (await this.place(k));
    if (at.status !== 200 || at.asleep || !Number.isSafeInteger(at.id)) throw new NotNow('He is not let into the project.');
    const fresh = tokens(repository(k.repository), (ask) => this.mint(k, at.id, ask), this.now, at.issues ? MORE : RIGHTS);
    // Good for an hour. Making a new one for every question made everything slow.
    const keys: Tokens = Object.freeze({ token: async () => {
      if (!this.key || this.key.app !== k.id || this.key.issues !== at.issues || this.now() > this.key.until) this.key = { app: k.id, until: this.now() + 45 * 60_000, issues: at.issues, token: await fresh.token() };
      return this.key.token;
    } });
    const key = await keys.token();
    // His number never changes.
    if (this.bot?.app !== k.id) { const { data } = await this.ask(`/users/${encodeURIComponent(`${k.slug}[bot]`)}`, key); this.bot = { app: k.id, id: data?.id, login: data?.login }; }
    return { who: setup({ repository: k.repository, bot: { id: this.bot.id, login: this.bot.login }, owner: k.owner }), keys, issues: at.issues };
  }
  /** The project he has an account for, without asking GitHub. */
  async project(): Promise<string | null> { return this.safe ? this.mine().then((k) => k?.repository ?? null, () => null) : null; }

  /** How things stand, asked of GitHub each time. */
  async look(guess = ''): Promise<Identity> {
    if (!this.safe) return { stage: 'nowhere', repository: '' };
    let k: Kept | null;
    try { k = await this.mine(); } catch (e) { return { stage: 'wrong', repository: '', why: (e as Error).message }; }
    if (!k) return { stage: 'off', repository: guess, ...(this.last ? { why: this.last } : {}) };
    const base = { repository: k.repository, account: k.slug, install: install(k), manage: `https://github.com/settings/apps/${k.slug}/advanced` };
    try {
      const at = await this.place(k);
      if (at.status === 401) return { ...base, stage: 'wrong', why: 'GitHub no longer knows his key. Disconnect him and start again.' };
      if (at.status === 404) return { ...base, stage: 'made' };
      if (at.status !== 200) return { ...base, stage: 'wrong', why: 'GitHub did not say how things stand. Try again later.' };
      if (at.asleep) return { ...base, stage: 'wrong', why: 'You suspended him on GitHub.' };
      const { keys } = await this.access(at), key = await keys.token(), repo = await this.ask(`/repos/${k.repository}`, key), main = repo.data?.default_branch;
      let guarded: boolean | null = null;
      if (typeof main === 'string') {
        const [branch, rules] = await Promise.all([this.ask(`/repos/${k.repository}/branches/${encodeURIComponent(main)}`, key), this.ask(`/repos/${k.repository}/rules/branches/${encodeURIComponent(main)}`, key)]);
        if (branch.data?.protected === true || (Array.isArray(rules.data) && rules.data.some((r: any) => r?.type === 'pull_request'))) guarded = true;
        else if (branch.data?.protected === false && Array.isArray(rules.data)) guarded = false;
      }
      return { ...base, stage: 'ready', guarded, wide: at.wide, issues: at.issues, rights: `https://github.com/settings/apps/${k.slug}/permissions`, agree: `https://github.com/settings/installations/${at.id}` };
    } catch (e) { return { ...base, stage: 'wrong', why: e instanceof NotNow ? e.message : 'GitHub gave him other rights than he should have. Disconnect him and start again.' }; }
  }

  /** Forgets his key on this computer. The app on GitHub stays until you delete it there. */
  async disconnect() {
    if (!this.safe) return;
    this.going = this.key = this.bot = null;
    this.last = '';
    await this.safe.clear();
    this.kept = Promise.resolve(null);
  }
}
const install = (k: Kept) => `https://github.com/apps/${k.slug}/installations/new`;
