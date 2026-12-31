/** Web search through Tavily. Without a key he searches in his browser, which is slower. */
type Result = { title?: unknown; url?: unknown; content?: unknown };
export async function search(query: string, key: string, signal: AbortSignal, send: typeof fetch = fetch): Promise<string> {
  const r = await send('https://api.tavily.com/search', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: query.slice(0, 390), max_results: 6, search_depth: 'basic' }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
  });
  if (!r.ok) throw new Error(r.status === 401 ? 'the Tavily key was refused' : r.status === 429 || r.status === 432 ? 'the search limit was reached' : `the search failed (${r.status})`);
  const { results } = (await r.json()) as { results?: Result[] };
  if (!results?.length) return 'No results.';
  return results.map((x, i) => `${i + 1}. ${String(x.title ?? '').slice(0, 150)}\n${String(x.url ?? '')}\n${String(x.content ?? '').slice(0, 700)}`).join('\n\n');
}
