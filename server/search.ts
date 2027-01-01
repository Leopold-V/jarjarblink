/** Web search through Tavily. Without a key he searches in his browser, which is slower. */
type Result = { title?: unknown; url?: unknown; content?: unknown; raw_content?: unknown };
async function ask(path: 'search' | 'extract', body: object, key: string, signal: AbortSignal, send: typeof fetch) {
  const t0 = performance.now(), r = await send(`https://api.tavily.com/${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
  });
  if (!r.ok) throw new Error(r.status === 401 ? 'the Tavily key was refused' : r.status === 429 || r.status === 432 ? 'the search limit was reached' : `the search failed (${r.status})`);
  const found = (await r.json()) as { results?: Result[] };
  // How long it took, never what it was about
  if (process.env.NODE_ENV !== 'test') console.log(`Tavily ${path}: ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  return found.results ?? [];
}
/** quick: for one simple fact, a little less exact */
export async function search(query: string, key: string, signal: AbortSignal, send: typeof fetch = fetch, quick = false): Promise<string> {
  const results = await ask('search', { query: query.slice(0, 390), max_results: quick ? 4 : 6, search_depth: quick ? 'fast' : 'basic' }, key, signal, send);
  if (!results.length) return 'No results.';
  return results.map((x, i) => `${i + 1}. ${String(x.title ?? '').slice(0, 150)}\n${String(x.url ?? '')}\n${String(x.content ?? '').slice(0, 1500)}`).join('\n\n');
}

/** At most this many pages in one go: they cost one credit together. */
export const PAGES = 5;
/**
 * Only the address of a public page may go to Tavily. One that is for you alone, such as a link from an email with a code in it,
 * or a place in your own network, is read from his computer instead.
 */
export function isPublic(address: string): boolean {
  let u: URL;
  try { u = new URL(address); } catch { return false; }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.port) return false;
  if (!/\.[a-z][a-z0-9-]+\.?$/i.test(u.hostname) || /\.(local|localhost|internal|intranet|lan|home|corp|test|arpa)\.?$/i.test(u.hostname)) return false;
  const rest = decodeURIComponent(u.pathname.replace(/%(?![0-9a-f]{2})/gi, '')) + u.search + u.hash;
  if (/[?&#;/](\w*(token|secret|passw|signature|session|auth|invite|reset|unsubscribe|magic)\w*|sig|key|api_?key|code|otp|sid|hash)[=/]/i.test(rest)) return false;
  // Long and without words: a code
  return !rest.split(/[/?&=#._+-]/).some((p) => p.length >= 20 && /\d/.test(p) && /[a-z]/i.test(p));
}
/** The text of several pages at once. about: then only the parts that deal with it. A page it can't read is left out. */
export async function readPages(urls: string[], about: string, key: string, signal: AbortSignal, send: typeof fetch = fetch): Promise<Map<string, string>> {
  const results = await ask('extract', { urls, extract_depth: 'basic', format: 'markdown', ...(about.trim() ? { query: about.slice(0, 390), chunks_per_source: 5 } : {}) }, key, signal, send);
  const limit = urls.length > 1 ? 4000 : 9000, out = new Map<string, string>();
  results.forEach((x) => {
    const text = String(x.raw_content ?? '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\n\s*\n+/g, '\n').trim(), same = (u: string) => u.replace(/\/$/, '');
    const url = urls.find((u) => same(u) === same(String(x.url ?? '')));
    if (url && text.length >= 80) out.set(url, text.length > limit ? `${text.slice(0, limit)} (cut here)` : text);
  });
  return out;
}
