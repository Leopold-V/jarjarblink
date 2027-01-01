// Is finding things out fast enough? Run "npm run try:web". Needs TAVILY_API_KEY in .env, uses about 4 credits.
import { existsSync } from 'node:fs';
import { readPages, search } from '../server/search.ts';

process.env.NODE_ENV = 'test';
if (existsSync('.env')) process.loadEnvFile('.env');
const key = process.env.TAVILY_API_KEY ?? '';
if (!key) { console.error('Add TAVILY_API_KEY to the .env file first. A free key: https://app.tavily.com'); process.exit(1); }
const signal = AbortSignal.timeout(90_000), pages = ['https://en.wikipedia.org/wiki/Trail_running', 'https://en.wikipedia.org/wiki/Sneakers', 'https://en.wikipedia.org/wiki/Marathon'];
async function time(what: string, run: () => Promise<string>) {
  const t0 = performance.now();
  const said = await run().catch((e: unknown) => `MISS: ${e instanceof Error ? e.message : e}`);
  console.log(`${what.padEnd(36)} ${((performance.now() - t0) / 1000).toFixed(1)} s | ${said.replace(/\s+/g, ' ').slice(0, 110)}`);
}
await time('Search', () => search('opening hours of the Louvre', key, signal));
await time('Quick search', () => search('opening hours of the Louvre', key, signal, fetch, true));
const read = (about: string) => readPages(pages, about, key, signal).then((m) => `${m.size} of ${pages.length} pages, ${[...m.values()].join('').length} characters`);
await time('Three pages at once', () => read(''));
await time('Three pages, only what matters', () => read('how long is the distance'));
