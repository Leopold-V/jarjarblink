import { generateKeyPairSync, createVerify } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Keeper, isWish } from '../desktop/keeper.ts';
import { Account, appName, note, type Safe } from '../server/identity.ts';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs1', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
const KEY = `ghs_${'a'.repeat(36)}`, HOME = 'http://localhost:5180', REPO = 'Leo/thing';
/** Plays GitHub, and answers only to who may ask. */
function github(more: Record<string, unknown> = {}) {
  const g = { installed: true, wide: false, guarded: false, rules: [] as object[], asleep: false, known: true, rights: { contents: 'write', pull_requests: 'write', metadata: 'read' } as Record<string, string>, may: { issues: 'write' } as Record<string, string>, calls: [] as string[], conversion: { id: 77, slug: 'jarjarblink', pem: privateKey, owner: { id: 5, login: 'Leo' }, client_secret: 'SECRET1', webhook_secret: 'SECRET2' } as object, ...more };
  const get = (async (url: string, init: RequestInit) => {
    const path = url.replace('https://api.github.com', ''), key = (init.headers as Record<string, string>).Authorization?.slice(7) ?? '', say = (status: number, data: unknown = {}) => new Response(JSON.stringify(data), { status });
    g.calls.push(`${init.method} ${path}`);
    const app = () => { const [h, b, s] = key.split('.'); return g.known && !!s && createVerify('RSA-SHA256').update(`${h}.${b}`).verify(publicKey, s, 'base64url') && JSON.parse(Buffer.from(b!, 'base64url').toString()).iss === '77'; };
    if (/^\/app-manifests\/[\w-]+\/conversions$/.test(path)) return say(201, g.conversion);
    if (path === `/repos/${REPO}/installation`) return !app() ? say(401) : g.installed ? say(200, { id: 9, repository_selection: g.wide ? 'all' : 'selected', suspended_at: g.asleep ? 'x' : null, permissions: { ...g.rights, ...g.may } }) : say(404);
    if (path === '/app/installations/9/access_tokens') return app() ? say(201, { token: KEY, expires_at: new Date(Date.now() + 3_600_000).toISOString(), permissions: { ...g.rights, ...(JSON.parse(String(init.body)).permissions.issues ? g.may : {}) }, repository_selection: 'selected', repositories: [{ full_name: REPO }] }) : say(401);
    if (path.toLowerCase() === `/repos/${REPO.toLowerCase()}`) return say(200, { full_name: REPO, default_branch: 'main' });
    if (key !== KEY) return say(404);
    if (path === '/users/jarjarblink%5Bbot%5D') return say(200, { id: 99, login: 'jarjarblink[bot]' });
    if (path === `/repos/${REPO}/branches/main`) return say(200, { protected: g.guarded });
    if (path === `/repos/${REPO}/rules/branches/main`) return say(200, g.rules);
    return say(404);
  }) as typeof fetch;
  return Object.assign(g, { get });
}
function box(start: string | null = null) { const b = { kept: start, closed: false }; const safe: Safe = { save: async (t) => { if (b.closed) throw new Error(); b.kept = t; }, load: async () => { if (b.closed) throw new Error(); return b.kept; }, clear: async () => { b.kept = null; } }; return Object.assign(b, { safe }); }
const at = (path: string) => new URL(path, HOME);
async function made(g = github()) {
  const b = box(), a = new Account(b.safe, HOME, 'Jarjarblink', g.get), path = await a.begin('https://github.com/leo/thing/'), state = at(path).searchParams.get('state')!;
  return { a, b, g, path, state };
}

describe('his own account on GitHub', () => {
  it('goes from a press in the settings to a working account', async () => {
    const { a, b, path, state } = await made();
    const first = await a.visit(at(path)), manifest = JSON.parse(/name="manifest" value="([^"]*)"/.exec(first.body)![1]!.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n)));
    expect(manifest).toMatchObject({ name: 'Jarjarblink for Leo', public: false, default_events: [], default_permissions: { contents: 'write', pull_requests: 'write', issues: 'write' }, redirect_url: `${HOME}/github/back` });
    expect(Object.keys(manifest.default_permissions)).toHaveLength(3);
    const back = await a.visit(at(`/github/back?code=abcdefghijkl&state=${state}`));
    expect([back.code, back.headers.Location]).toEqual([302, 'https://github.com/apps/jarjarblink/installations/new']);
    expect(await a.look()).toMatchObject({ stage: 'ready', repository: REPO, account: 'jarjarblink', guarded: false, wide: false });
    expect(b.kept).not.toMatch(/SECRET/);
    const { who, keys } = await a.access();
    expect(who).toEqual({ repository: { owner: 'Leo', name: 'thing' }, bot: { id: 99, login: 'jarjarblink[bot]' }, owner: { id: 5, login: 'Leo' } });
    expect(await keys.token()).toBe(KEY);
  });
  it('takes an answer from GitHub only once, in time, and with the right secret', async () => {
    const { a, b, g, state } = await made(), back = (s: string) => a.visit(at(`/github/back?code=abcdefghijkl&state=${s}`));
    for (const s of ['', 'x'.repeat(48), state.slice(1), `${state}0`]) expect((await back(s)).code).toBe(410);
    expect(b.kept).toBeNull();
    expect((await back(state)).code).toBe(302);
    expect((await back(state)).code).toBe(410);
    expect(g.calls.filter((c) => c.includes('conversions'))).toHaveLength(1);
    let now = Date.now();
    const late = new Account(box().safe, HOME, 'J', github().get, () => now), s = at(await late.begin(REPO)).searchParams.get('state')!;
    now += 61 * 60_000;
    expect((await late.visit(at(`/github/back?code=abcdefghijkl&state=${s}`))).code).toBe(410);
  });
  it('never shows a key, whatever goes wrong', async () => {
    for (const conversion of [{}, { id: 77, slug: '../x', pem: privateKey, owner: { id: 5, login: 'Leo' } }, { id: 77, slug: 'ok', pem: privateKey }]) {
      const { a, state, b } = await made(github({ conversion })), r = await a.visit(at(`/github/back?code=abcdefghijkl&state=${state}`));
      expect(r.code).toBe(502);
      expect(r.body + JSON.stringify(await a.look())).not.toMatch(/PRIVATE|MII/);
      expect(b.kept).toBeNull();
    }
    const { a, b, state } = await made();
    b.closed = true;
    const r = await a.visit(at(`/github/back?code=abcdefghijkl&state=${state}`));
    expect(r.code).toBe(502);
    expect(r.body).toMatch(/could not be kept safely/);
    expect(JSON.stringify(a)).not.toMatch(/PRIVATE|MII/);
  });
  it('says honestly what is missing', async () => {
    const ready = async (more: Record<string, unknown>) => { const { a, state } = await made(github(more)); await a.visit(at(`/github/back?code=abcdefghijkl&state=${state}`)); return a.look(); };
    expect((await ready({ installed: false })).stage).toBe('made');
    expect((await ready({ asleep: true })).why).toMatch(/suspended/);
    expect((await ready({ known: false })).why).toMatch(/no longer knows/);
    expect((await ready({ rights: { contents: 'write', pull_requests: 'write', metadata: 'read', administration: 'write' } })).stage).toBe('wrong');
    expect((await ready({ guarded: true })).guarded).toBe(true);
    expect((await ready({ rules: [{ type: 'deletion' }] })).guarded).toBe(false);
    expect((await ready({ rules: [{ type: 'pull_request' }] })).guarded).toBe(true);
    expect((await ready({ wide: true })).wide).toBe(true);
    expect((await ready({})).issues).toBe(true);
    // An account from before issues goes on working, and says what it lacks.
    expect(await ready({ may: {} })).toMatchObject({ stage: 'ready', issues: false, rights: 'https://github.com/settings/apps/jarjarblink/permissions', agree: 'https://github.com/settings/installations/9' });
    expect(await ready({ may: { issues: 'read' } })).toMatchObject({ stage: 'ready', issues: false });
  });
  it('does nothing in a browser, and forgets the key when you disconnect', async () => {
    const none = new Account(null, HOME, 'J', github().get);
    expect((await none.look()).stage).toBe('nowhere');
    await expect(none.begin(REPO)).rejects.toThrow('only in the app');
    const { a, b, state } = await made();
    await a.visit(at(`/github/back?code=abcdefghijkl&state=${state}`));
    await expect(a.begin(REPO)).rejects.toThrow('already has');
    await a.disconnect();
    expect([b.kept, (await a.look('x/y')).stage]).toEqual([null, 'off']);
    await expect(a.access()).rejects.toThrow('no account');
  });
  it('does not take a closed safe for having no account', async () => {
    const { a: first, b, g, state } = await made();
    await first.visit(at(`/github/back?code=abcdefghijkl&state=${state}`));
    const a = new Account(b.safe, HOME, 'J', g.get);
    b.closed = true;
    expect((await a.look()).stage).toBe('wrong');
    b.closed = false;
    expect((await a.look()).stage).toBe('ready');
  });
  it('tries the safe before you go to GitHub', async () => {
    const b = box(), g = github();
    b.safe.save = async () => { throw new Error(); };
    await expect(new Account(b.safe, HOME, 'J', g.get).begin(REPO)).rejects.toThrow('no safe place');
  });
  it('suggests a name that GitHub can take', () => {
    expect(appName('Jarjarblink', 'Leopold-V/jarjarblink')).toBe('Jarjarblink for Leopold-V');
    const long = appName('Jarjarblink', `${'a'.repeat(17)}-${'b'.repeat(20)}/x`);
    expect(long.length).toBeLessThanOrEqual(34);
    expect(long).not.toMatch(/[ -]$/);
  });
  it('refuses a project that is not one', async () => {
    const a = new Account(box().safe, HOME, 'J', github().get);
    for (const p of ['', 'thing', 'a/b/c', '../x', 'Leo/other']) await expect(a.begin(p)).rejects.toThrow(/owner\/name|no public project/);
  });
  it('shows pages that run nothing foreign and cannot be framed', async () => {
    const { a, path } = await made();
    const p = await a.visit(at(path));
    expect(p.headers['Content-Security-Policy']).toMatch(/default-src 'none'.*frame-ancestors 'none'.*form-action https:\/\/github\.com$/);
    expect((await a.visit(at('/github/other?state=1'))).code).toBe(410);
  });
  it('writes a note that counts for less than ten minutes', () => {
    const b = JSON.parse(Buffer.from(note(77, privateKey, 1_000_000_000).split('.')[1]!, 'base64url').toString());
    expect(b).toEqual({ iat: 999_940, exp: 1_000_540, iss: '77' });
  });
});

describe('the safe for his key', () => {
  const lock = (open = true) => ({ isEncryptionAvailable: () => open, encryptString: (s: string) => Buffer.from([...s].reverse().join('')), decryptString: (b: Buffer) => [...b.toString()].reverse().join('') });
  const path = () => join(mkdtempSync(join(tmpdir(), 'keeper-')), 'github.key');
  it('keeps it locked, gives it back, and forgets it', () => {
    const p = path(), k = new Keeper(p, lock());
    expect(k.answer({ safe: 'load', id: 1 })).toMatchObject({ id: 1, ok: true, text: null });
    expect(k.answer({ safe: 'save', id: 2, text: 'my key' }).ok).toBe(true);
    expect(readFileSync(p, 'utf8')).not.toContain('my key');
    expect(k.answer({ safe: 'load', id: 3 }).text).toBe('my key');
    k.answer({ safe: 'clear', id: 4 });
    expect(existsSync(p)).toBe(false);
  });
  it('writes nothing without a real lock', () => {
    const p = path();
    expect(new Keeper(p, lock(false)).answer({ safe: 'save', id: 1, text: 'my key' }).ok).toBe(false);
    expect(existsSync(p)).toBe(false);
    // No key yet is no trouble.
    expect(new Keeper(p, lock(false)).answer({ safe: 'load', id: 1 })).toMatchObject({ ok: true, text: null });
    writeFileSync(p, 'x');
    expect(new Keeper(p, lock(false)).answer({ safe: 'load', id: 1 })).toMatchObject({ ok: false, text: null });
  });
  it('knows its own messages', () => { expect([isWish('ready'), isWish(null), isWish({ safe: 'read', id: 1 }), isWish({ safe: 'load', id: 1 })]).toEqual([false, false, false, true]); });
});
