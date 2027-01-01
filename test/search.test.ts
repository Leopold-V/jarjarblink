import { afterEach, expect, test, vi } from 'vitest';
import type { Computer } from '../server/computer.ts';
import { Job } from '../server/job.ts';
import { isPublic, readPages, search } from '../server/search.ts';

afterEach(() => vi.unstubAllGlobals());
const signal = new AbortController().signal, long = (s: string) => `${s} ${'word '.repeat(40)}`;

test('only addresses that anybody may see go to Tavily', () => {
  for (const u of ['https://www.northpath.example/trail/ridge-4', 'https://fr.wikipedia.org/wiki/Cholet', 'https://shop.fr/p?id=1234&size=42', 'https://news.com/2027/01/01/a-very-long-title-about-the-weather-in-the-west', 'https://a.fr/r%C3%A9sum%C3%A9']) expect(isPublic(u), u).toBe(true);
  for (const u of ['http://localhost:8099/', 'http://127.0.0.1/', 'http://192.168.1.1/admin', 'http://[::1]/', 'http://nas/', 'http://nas.local/', 'https://me:pw@a.fr/', 'https://a.fr:8443/', 'file:///etc/passwd', 'https://a.fr/reset?token=abc', 'https://a.fr/login?code=1234', 'https://a.fr/invite/abc', 'https://docs.google.com/document/d/1aB2cD3eF4gH5iJ6kL7mN8oP9/edit', 'https://a.fr/x#access_token=1', 'nonsense']) expect(isPublic(u), u).toBe(false);
});
test('several pages in one request, with only what the question is about', async () => {
  let sent: { urls: string[]; query?: string; chunks_per_source?: number } | null = null;
  const send = (async (_: string, o: RequestInit) => { sent = JSON.parse(String(o.body)); return new Response(JSON.stringify({ results: [{ url: 'https://a.fr', raw_content: long('A ![x](https://a.fr/i.png)') }, { url: 'https://b.fr/', raw_content: 'too short' }], failed_results: [{ url: 'https://c.fr', error: 'x' }] })); }) as unknown as typeof fetch;
  const read = await readPages(['https://a.fr/', 'https://b.fr/', 'https://c.fr'], 'price', 'k', signal, send);
  expect(sent).toMatchObject({ query: 'price', chunks_per_source: 5 });
  expect([...read.keys()]).toEqual(['https://a.fr/']);
  expect(read.get('https://a.fr/')).not.toContain('png');
  await search('q', 'k', signal, (async (_: string, o: RequestInit) => { expect(JSON.parse(String(o.body)).search_depth).toBe('fast'); return new Response('{"results":[]}'); }) as unknown as typeof fetch, true);
});

async function job(doing: object, key: string, answer: () => Promise<Response>) {
  const asked: string[] = [], own: string[] = [], seen: string[] = []; let n = 0;
  vi.stubGlobal('fetch', async (_: string, o: RequestInit) => { asked.push(...JSON.parse(String(o.body)).urls); return answer(); });
  const computer = { files: async () => [], picture: async () => '', revive: async () => {}, act: async (a: { url: string }) => { own.push(a.url); return { problem: null, text: `own ${a.url}` }; } } as unknown as Computer;
  await new Job('compare').run(computer, async function* (p) { seen.push(p.message); yield n++ ? 'NOTE: d\nDO: {"action":"done","text":"ok"}' : `NOTE: a\nDO: ${JSON.stringify({ action: 'page', ...doing })}`; }, 'en', 'J', undefined, key);
  return { asked, own, said: seen[1]! };
}
test('what Tavily cannot read, or must not know, he reads himself, and nothing is lost', async () => {
  const good = async () => new Response(JSON.stringify({ results: [{ url: 'https://a.fr/1', raw_content: long('from A') }] }));
  let r = await job({ urls: ['https://a.fr/1', 'https://b.fr/2', 'https://c.fr/x?token=s3'] }, 'k', good);
  expect(r.asked).toEqual(['https://a.fr/1', 'https://b.fr/2']);
  expect(r.own).toEqual(['https://b.fr/2', 'https://c.fr/x?token=s3']);
  expect(r.said).toContain('from A');
  expect(r.said).toContain('== https://b.fr/2\nown https://b.fr/2');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  r = await job({ url: 'https://a.fr/1' }, 'k', async () => new Response('{}', { status: 432 }));
  expect(r.own).toEqual(['https://a.fr/1']);
  r = await job({ url: 'https://a.fr/1' }, '', good);
  expect([r.asked, r.own]).toEqual([[], ['https://a.fr/1']]);
});
