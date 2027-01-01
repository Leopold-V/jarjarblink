import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { apply, applyLearned, DAY, fit, LONGEST, Memory, shorten, type Note } from '../server/memory.ts';
import { readEvents } from '../server/nebius.ts';
import { buildPrompt } from '../server/prompt.ts';
import { isChatRequest } from '../server/prompt.ts';
import { Notes } from '../src/memory.ts';
import type { Turn } from '../server/types.ts';

afterEach(() => vi.unstubAllGlobals());
const today = '2026-12-31', none = { notes: [], hello: '' };
const clean = (t: string) => /[.!?…]$/.test(t);
const day = (raw: string) => applyLearned(raw, none, [], today).kept.notes[0]!.text;
const MORNING = 'In the morning Marie chose the blue logo.', NOON = 'At noon we moved the launch to March 11.', EVENING = 'In the evening Paul promised the quote for Thursday, which is still open.';

test('a day just below, at and above the limit ends cleanly, and never in the middle of a word', () => {
  for (const n of [DAY - 40, DAY - 13, DAY - 12, DAY - 11, DAY, DAY + 1, 1500]) {
    const words = 'We finished the settings and checked every card. '.repeat(40).slice(0, n - 1).replace(/\S*$/, '').trim().replace(/[.,]?$/, '.'), text = day(`TODAY: ${words}`);
    expect(text.length, `${n}`).toBeLessThanOrEqual(DAY);
    expect(clean(text), text.slice(-30)).toBe(true);
    if (words.length <= DAY - 12) expect(text).toBe(`${today}: ${words}`);
  }
  // This was cut at 300 characters, in the middle of a word.
  const long = `${'We finished the full view and the settings, '.repeat(7)}and Marie gets the quote on Thursday.`;
  expect(day(`TODAY: ${long}`)).toBe(`${today}: ${long}`);
});
test('cutting, when nothing else helps, happens where a thought ends', () => {
  expect(fit('One is done. Two is done. Three is not', 30)).toBe('One is done. Two is done.');
  expect(fit('We met Dr. Martin and then many other people came', 30)).toBe('We met Dr. Martin and then…');
  expect(fit('apples and pears, plums and grapes, cherries', 36)).toBe('apples and pears, plums and grapes.');
  expect(fit('x'.repeat(50), 20)).toHaveLength(20);
  expect(fit('Déjà   fini.', 20)).toBe('Déjà fini.');
});
test('a day that is too long is written again with its beginning, middle and end', async () => {
  const filler = 'We looked at many small things in detail and talked them over. '.repeat(10), asked: string[] = [];
  const raw = await shorten(`ADD you: Works at Orion\nTODAY: ${MORNING} ${filler}${NOON} ${filler}${EVENING}\nHELLO: Did Paul send it?`, 'en', async (p) => { asked.push(p.message); return `TODAY: ${MORNING} ${NOON} ${EVENING}`; });
  for (const fact of [MORNING, NOON, EVENING]) expect(asked[0]).toContain(fact);
  const { kept } = applyLearned(raw, none, [], today);
  expect(kept.notes.at(-1)!.text).toBe(`${today}: ${MORNING} ${NOON} ${EVENING}`);
  expect(kept.hello).toBe('Did Paul send it?');
  // A short day is not asked about again.
  expect(await shorten(`TODAY: ${MORNING}`, 'en', async () => { throw new Error('asked'); })).toBe(`TODAY: ${MORNING}`);
  await expect(shorten(`TODAY: ${filler}`, 'en', async () => '')).rejects.toThrow('shorter');
});
test('an answer that breaks off is an error where half of it is worth nothing', async () => {
  const stream = (...events: string[]) => (async function* () { for (const e of events) yield new TextEncoder().encode(`data: ${e}\n\n`); })();
  const piece = (content: string, finish_reason: string | null = null) => JSON.stringify({ choices: [{ delta: { content }, finish_reason }] });
  const read = async (s: AsyncIterable<Uint8Array>, whole: boolean) => { let t = ''; for await (const x of readEvents(s, whole)) t += x; return t; };
  expect(await read(stream(piece('TODAY: All done.'), piece('', 'stop'), '[DONE]'), true)).toBe('TODAY: All done.');
  expect(await read(stream(piece('a'), '[DONE]'), true)).toBe('a');
  await expect(read(stream(piece('TODAY: We fini'), piece('', 'length'), '[DONE]'), true)).rejects.toThrow('broke off');
  await expect(read(stream(piece('TODAY: We fini')), true)).rejects.toThrow('broke off');
  // While he talks, half an answer is better than none.
  expect(await read(stream(piece('We fini'), piece('', 'length'), '[DONE]'), false)).toBe('We fini');
});
test('what is saved is the same when opened again, and old or handwritten notes are left alone', async () => {
  const file = join(await mkdtemp(join(tmpdir(), 'whole-')), 'Memory.md'), old = `${'word '.repeat(59)}cut o`, mine = `My own long line: ${'kept as it is, '.repeat(40)}yes.`;
  await writeFile(file, `# What Jarjarblink remembers\n\n## About you\n- ${mine}\n\n## Lately\n- 2026-12-30: ${old}\n`);
  await new Memory(file).update((k) => applyLearned(`TODAY: ${MORNING} ${EVENING}`, k, k.notes, today).kept);
  const again = (await new Memory(file).read()).notes.map((n) => n.text);
  expect(again).toEqual([mine, `2026-12-30: ${old}`, `${today}: ${MORNING} ${EVENING}`]);
});
test('the longest note he can have never makes the chat refuse to answer', () => {
  const notes: Note[] = [{ section: 'lately', text: fit('word '.repeat(500), LONGEST) }], r = { language: 'en' as const, turns: [{ role: 'user' as const, text: 'Hi' }], files: [], images: [], senses: { camera: false, screen: false }, noticed: [], computer: null, notes: notes.map((n) => n.text) };
  expect(isChatRequest(r)).toBe(true);
  expect(buildPrompt(r, 'B').system).toContain('1. word');
  expect(apply({ notes, hello: '' }, { op: 'add', section: 'you', text: 'y '.repeat(400) }).notes[1]!.text.length).toBeLessThanOrEqual(300);
});
test('a long day is gone through in parts, and nothing counts as done before it is saved', async () => {
  const sent: Turn[][] = []; let fine = false, now = 1e6;
  vi.stubGlobal('performance', { now: () => now });
  vi.stubGlobal('fetch', async (_: string, o: RequestInit) => { sent.push(JSON.parse(String(o.body)).turns); return new Response(JSON.stringify({ notes: [], learned: [] }), { status: fine ? 200 : 502 }); });
  const notes = new Notes({ contains: () => true } as unknown as HTMLElement), turns: Turn[] = Array.from({ length: 95 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: `Number ${i}: something about the work` }));
  vi.stubGlobal('document', { activeElement: null });
  notes.on = true;
  await notes.learn(turns, 'en');
  await notes.learn(turns, 'en');
  expect(sent).toHaveLength(1);
  fine = true; now += 10 * 60_000;
  for (let i = 0; i < 5; i++) await notes.learn(turns, 'en');
  expect(sent.slice(1).flat().map((t) => t.text)).toEqual(turns.map((t) => t.text));
});
