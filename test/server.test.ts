import { afterEach, expect, test, vi } from 'vitest';
import { buildGlance, isGlanceRequest, parseGlance, type GlanceRequest } from '../server/glance.ts';
import { claudeContent, claudeOptions } from '../server/claude.ts';
import type { Computer } from '../server/computer.ts';
import { Job, jobPrompt, keptFailure, parseStep } from '../server/job.ts';
import { ProviderError, type Provider } from '../server/types.ts';
import { search } from '../server/search.ts';
import { nebius, nebiusBody, readEvents } from '../server/nebius.ts';
import { buildPrompt, isChatRequest } from '../server/prompt.ts';
import { wav } from '../server/voice.ts';
import type { ChatRequest } from '../server/types.ts';

const ask = (x: Partial<ChatRequest> = {}): ChatRequest => ({ language: 'en', turns: [{ role: 'user', text: 'Hi' }], files: [], images: [], senses: { camera: false, screen: false }, noticed: [], computer: null, ...x });

test('refuses malformed requests', () => {
  expect(isChatRequest(ask())).toBe(true);
  expect(isChatRequest(null)).toBe(false);
  expect(isChatRequest(ask({ turns: [] }))).toBe(false);
  expect(isChatRequest(ask({ images: [{ label: 'x', dataUrl: 'https://example.com/a.png' }] }))).toBe(false);
});
test('offers to look only when that sense is on', () => {
  expect(buildPrompt(ask(), 'B').system).not.toContain('[look:camera]');
  expect(buildPrompt(ask({ senses: { camera: true, screen: false } }), 'B').system).toContain('[look:camera]');
  const seen = buildPrompt(ask({ senses: { camera: false, screen: false }, images: [{ label: 'camera', dataUrl: 'data:image/jpeg;base64,AA' }] }), 'B').system;
  expect(seen).toContain('A fresh camera picture is attached');
});
test('history keeps what he said first, starts with the user and leaves out the current message', () => {
  const p = buildPrompt(ask({ turns: [{ role: 'assistant', text: 'a' }, { role: 'user', text: 'b' }, { role: 'assistant', text: 'c' }, { role: 'user', text: 'd' }] }), 'B');
  expect(p.history.map((t) => t.text)).toEqual(['(I am working next to you.)', 'a', 'b', 'c']);
  expect(p.message).toBe('d');
});
test('says so when a file is cut', () => {
  expect(buildPrompt(ask({ files: [{ name: 'big.txt', text: 'x'.repeat(130_000) }] }), 'B').message).toContain('cut here');
});
test('both providers get the picture', () => {
  const p = buildPrompt(ask({ images: [{ label: 'screen', dataUrl: 'data:image/jpeg;base64,AAAA' }] }), 'B');
  expect(JSON.stringify(nebiusBody(p, 'm').messages.at(-1))).toContain('data:image/jpeg;base64,AAAA');
  expect(claudeContent(p)[1]).toMatchObject({ type: 'image', source: { media_type: 'image/jpeg', data: 'AAAA' } });
});
test('reads a stream even when an event is split between packets', async () => {
  const enc = new TextEncoder();
  const text = 'data: {"choices":[{"delta":{"content":"Sal"}}]}\n\ndata: {"choices":[{"delta":{"content":"ut é"}}]}\n\ndata: [DONE]\n\n';
  const bytes = enc.encode(text);
  async function* parts() { for (let i = 0; i < bytes.length; i += 7) yield bytes.slice(i, i + 7); }
  let out = '';
  for await (const t of readEvents(parts())) out += t;
  expect(out).toBe('Salut é');
});
test('Claude can never use tools on this computer', () => {
  const o = claudeOptions('s', { ANTHROPIC_API_KEY: 'k', PATH: 'p' }, new AbortController());
  expect(o).toMatchObject({ tools: [], mcpServers: {}, strictMcpConfig: true, settingSources: [] });
  expect(o.env).not.toHaveProperty('ANTHROPIC_API_KEY');
});
test('writes sound that a browser can play', () => {
  const b = wav({ samples: new Float32Array([0, 1, -2]), sampleRate: 22050 });
  expect(b.toString('latin1', 0, 4) + b.toString('latin1', 8, 12)).toBe('RIFFWAVE');
  expect([b.readUInt32LE(24), b.length, b.readInt16LE(46), b.readInt16LE(48)]).toEqual([22050, 50, 32767, -32767]);
});
test('understands his reaction to a look', () => {
  expect(parseGlance('SEE: the user holds a red mug\nMOOD: happy\nMOVE: none\nDRAW: cup\nSAY: "Second coffee, or a new record?"')).toEqual({ place: null, see: 'the user holds a red mug', mood: 'happy', move: null, draw: 'cup', say: 'Second coffee, or a new record?' });
  expect(parseGlance('**SEE:** working\n**MOOD:** calm\n**MOVE:** nod\n**DRAW:** none\n**SAY:** nothing')).toEqual({ place: null, see: 'working', mood: 'calm', move: 'nod', draw: null, say: null });
  expect(parseGlance('SAY: Rien.').say).toBeNull();
  expect(parseGlance('I cannot help.')).toEqual({ place: null, see: '', mood: null, move: null, draw: null, say: null });
});
test('a look carries both pictures and his earlier notes', () => {
  const r: GlanceRequest = { language: 'fr', source: 'camera', now: 'data:image/jpeg;base64,NOW', before: 'data:image/jpeg;base64,OLD', noticed: [{ text: 'a mug', ago: 12 }], turns: [], sinceSpoke: 40 };
  expect(isGlanceRequest(r)).toBe(true);
  expect(isGlanceRequest({ ...r, now: 'http://x/a.jpg' })).toBe(false);
  const p = buildGlance(r, 'B');
  expect(p.images.map((i) => i.base64)).toEqual(['OLD', 'NOW']);
  expect(p.message).toContain('12 s ago: a mug');
  expect(p.quick).toBe(true);
});
test('speaks the chosen language, whatever the user writes', () => {
  expect(buildPrompt(ask({ turns: [{ role: 'user', text: 'Salut' }] }), 'B').system).toContain('Always in English');
  expect(buildPrompt(ask({ language: 'fr' }), 'B').system).toContain('Always in French');
});
test('he can start a job at any time, and add to the one he is doing', () => {
  const off = buildPrompt(ask(), 'B').system;
  expect(off).toContain('[job:');
  expect(off).toContain('switches on by itself');
  expect(off).not.toContain('[look:computer]');
  const on = buildPrompt(ask({ computer: { job: null, doing: null, files: ['budget.csv'] } }), 'B').system;
  expect(on).toContain('budget.csv');
  expect(on).not.toContain('switches on by itself');
  const busy = buildPrompt(ask({ computer: { job: 'fix the totals', doing: 'opening the file', files: [] } }), 'B').system;
  expect(busy).toContain('[stop]');
  expect(busy).toContain('[tell:');
  expect(buildPrompt(ask({ computer: { job: 'x', doing: null, files: [], starting: true } }), 'B').system).not.toContain('[look:computer]');
  expect(on).not.toContain('A problem ended a job');
  const broken = buildPrompt(ask({ computer: { job: null, doing: null, files: [], unfinished: 'compare three laptops' } }), 'B').system;
  expect(broken).toContain('A problem ended a job before it was finished: compare three laptops.');
  expect(broken).toContain('even if another job has run since');
  expect(broken).toContain('when it is not clear which job they mean, ask');
  expect(broken).toContain('[tell:');
});
test('reads one action, whatever surrounds it', () => {
  expect(parseStep('NOTE: Open the file\nDO: {"action":"open","app":"sheet","file":"a.csv"}')).toMatchObject({ note: 'Open the file', act: { action: 'open', app: 'sheet', file: 'a.csv' } });
  expect(parseStep('**NOTE:** Type\n**DO:** ```json\n{"action":"type","text":"a } b \\" c"}\n```\nThen more {')?.act).toEqual({ action: 'type', text: 'a } b " c' });
  expect(parseStep('NOTE: Click\nDO: {"action":"click","x":"left"}')).toBeNull();
  expect(parseStep('I would click the button.')).toBeNull();
});
test('a job prompt carries the screen and what was done', () => {
  const p = jobPrompt('sum it', [{ note: 'Opened', action: '{}' }], 'AAAA', 'fr', 'B');
  expect(p.images[0]?.base64).toBe('AAAA');
  expect(p.message).toContain('1. Opened');
});

test('several certain actions can come in one answer', () => {
  const s = parseStep('NOTE: Fill in the field\nDO: [{"action":"click","x":5,"y":6},{"action":"type","text":"a ] b"},{"action":"key","keys":"Return"}] and then?');
  expect(s?.acts.map((a) => a.action)).toEqual(['click', 'type', 'key']);
  expect(parseStep('NOTE: x\nDO: [{"action":"click"}]')).toBeNull();
  expect(parseStep('NOTE: x\nDO: []')).toBeNull();
  expect(parseStep('NOTE: read [draft]\nDO: {"action":"wait"}')?.act.action).toBe('wait');
});
test('he knows the date, and searches directly only when there is a key', () => {
  expect(jobPrompt('x', [], '', 'en', 'B').message).toContain(String(new Date().getFullYear()));
  expect(jobPrompt('x', [], '', 'en', 'B').system).not.toContain('"action":"search"');
  expect(jobPrompt('x', [], '', 'en', 'B', 2, true).system).toContain('"action":"search"');
});
test('search results become short text, and problems are named', async () => {
  const answer = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch, signal = new AbortController().signal;
  expect(await search('q', 'k', signal, answer(200, { results: [{ title: 'T', url: 'https://a.fr', content: 'C'.repeat(3000) }] }))).toMatch(/^1\. T\nhttps:\/\/a\.fr\nC{1500}$/);
  await expect(search('q', 'k', signal, answer(401, {}))).rejects.toThrow('key was refused');
});

test('the weather of a town as a PDF takes three thoughts', async () => {
  const answers = [
    'NOTE: Get the forecast\nDO: {"action":"weather","place":"Cholet"}',
    'NOTE: Write it down\nDO: [{"action":"save","file":"meteo.html","text":"<h1>Cholet</h1>"},{"action":"make","file":"meteo.html","as":"pdf"},{"action":"open","app":"browser","file":"meteo.pdf"}]',
    'NOTE: All there\nDO: {"action":"done","text":"Voila.","files":["meteo.pdf"]}',
  ];
  const seen: string[] = [], did: string[] = [];
  const thinks = async function* (p: { message: string }) { seen.push(p.message); yield answers[seen.length - 1]!; };
  const machine = {
    picture: async () => '', files: async () => (did.includes('make') ? [{ name: 'meteo.pdf', size: 1, at: 2 }] : []),
    act: async (a: { action: string }) => { did.push(a.action); return { problem: null, text: a.action === 'weather' ? 'Friday: overcast' : null }; },
  };
  const job = new Job('meteo');
  await job.run(machine as unknown as Computer, thinks as unknown as Provider, 'fr', 'B');
  expect(did).toEqual(['weather', 'save', 'make', 'open']);
  expect(seen).toHaveLength(3);
  expect(seen[1]).toContain('Friday: overcast');
  expect(job.events.at(-1)).toEqual({ kind: 'done', text: 'Voila.', files: ['meteo.pdf'] });
});

test('in his browser he works from the text of the page, and needs no picture', async () => {
  const answers = ['NOTE: a\nDO: {"action":"go","url":"https://a.fr"}', 'NOTE: b\nDO: [{"action":"fill","on":1,"text":"Cholet"},{"action":"tap","on":2}]', 'NOTE: c\nDO: {"action":"look"}', 'NOTE: d\nDO: {"action":"done","text":"ok"}'];
  const seen: { message: string; images: unknown[] }[] = [], did: { action: string; more?: boolean }[] = [];
  let pictures = 0;
  const thinks = async function* (p: { message: string; images: unknown[] }) { seen.push(p); yield answers[seen.length - 1]!; };
  const machine = {
    picture: async () => { pictures++; return ''; }, files: async () => [],
    act: async (a: { action: string; more?: boolean }) => { did.push(a); return { problem: null, text: a.more ? null : `PAGE after ${a.action}`, ...(a.action === 'tap' ? { point: { x: 1, y: 2 } } : {}) }; },
  };
  const job = new Job('x');
  await job.run(machine as unknown as Computer, thinks as unknown as Provider, 'en', 'B');
  expect(did.map((a) => [a.action, !!a.more])).toEqual([['go', false], ['fill', true], ['tap', false]]);
  expect(seen[1]!.message).toContain('PAGE after go');
  expect(seen[2]!.message).toContain('PAGE after tap');
  expect(seen[2]!.message).not.toContain('PAGE after go');
  expect(seen.map((p) => p.images.length)).toEqual([1, 0, 0, 1]);
  expect(pictures).toBe(2);
  expect(job.events).toContainEqual({ kind: 'step', note: 'b', point: { x: 1, y: 2 } });
});

// No real waiting in tests
vi.mock('node:timers/promises', () => ({ setTimeout: async () => {} }));
afterEach(() => vi.unstubAllGlobals());
const still = { picture: async () => '', files: async () => [], act: async () => ({ problem: null, text: null }) } as unknown as Computer;

test('a long report fits in one step, also with real line breaks in it', () => {
  expect(nebiusBody(jobPrompt('x', [], '', 'en', 'B'), 'm').max_tokens).toBeGreaterThan(5000);
  expect(nebiusBody(buildPrompt(ask(), 'B'), 'm').max_tokens).toBeLessThan(1000);
  expect(parseStep('NOTE: Write\nDO: {"action":"save","file":"a.html","text":"<h1>A \\"b\\"</h1>\n\t<p>c</p>"}')?.act.text).toBe('<h1>A "b"</h1>\n\t<p>c</p>');
});
test('what you add during a job reaches him, even while he is finishing', async () => {
  const seen: string[] = [], job = new Job('a table');
  const thinks = async function* (p: { message: string }) { seen.push(p.message); if (seen.length === 1) job.tell('add a total'); yield 'NOTE: x\nDO: {"action":"done","text":"Ready."}'; };
  await job.run(still, thinks as unknown as Provider, 'en', 'B');
  expect(seen).toHaveLength(2);
  expect(seen[1]).toContain('- add a total');
  expect(job.events.filter((e) => e.kind === 'done')).toHaveLength(1);
});
test('a failed thought is tried again, a refused key is not, and he says it in your language', async () => {
  let n = 0;
  const shaky = async function* () { if (++n < 3) throw new ProviderError('busy', 'later'); yield 'NOTE: x\nDO: {"action":"done","text":"Ready."}'; };
  const good = new Job('x');
  await good.run(still, shaky as unknown as Provider, 'en', 'B');
  expect(good.events.at(-1)).toMatchObject({ kind: 'done' });
  let m = 0;
  const refused = async function* () { m++; throw new ProviderError('bad_key', 'no'); };
  const bad = new Job('x');
  await bad.run(still, refused as unknown as Provider, 'fr', 'B');
  expect(m).toBe(1);
  expect(bad.events.at(-1)).toMatchObject({ kind: 'failed', text: expect.stringContaining("compte de l'IA") });
});
test('after a problem he goes on with what he did and found, and only then', async () => {
  let n = 0;
  const breaks = async function* () { if (++n > 1) throw new ProviderError('bad_key', 'no'); yield 'NOTE: Get the forecast\nFACT: Friday is overcast in Cholet\nDO: {"action":"weather","place":"Cholet"}'; };
  const broken = new Job('the weather');
  expect(broken.failed).toBe(false);
  await broken.run(still, breaks as unknown as Provider, 'en', 'B');
  expect(broken.failed).toBe(true);
  const seen: string[] = [];
  const thinks = async function* (p: { message: string }) { seen.push(p.message); yield 'NOTE: x\nDO: {"action":"done","text":"Ready."}'; };
  const again = new Job('the weather', broken);
  expect(again.events).toEqual([]);
  await again.run(still, thinks as unknown as Provider, 'en', 'B');
  expect(seen[0]).toContain('Get the forecast');
  expect(seen[0]).toContain('Friday is overcast in Cholet');
  expect(seen[0]).toContain('I was interrupted here');
  expect(again.events.at(-1)).toMatchObject({ kind: 'done' });
  expect(again.failed).toBe(false);
  await new Job('the weather').run(still, thinks as unknown as Provider, 'en', 'B');
  expect(seen[1]).not.toContain('Get the forecast');
});
test('he knows that code without a commit is gone when he goes on', async () => {
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
  const hands = { repository: 'leo/app', act: async () => ({ ok: true, text: 'done' }), send: async () => ({ ok: true, text: '' }), end: async () => {}, halt() {} };
  let n = 0;
  const breaks = async function* () { if (++n > 1) throw new ProviderError('bad_key', 'no'); yield 'NOTE: x\nDO: {"action":"project","do":"replace","path":"a","find":"x","with":"y"}'; };
  const broken = new Job('fix it');
  await broken.run(still, breaks as unknown as Provider, 'en', 'B', undefined, '', hands);
  const seen: string[] = [], again = new Job('fix it', broken);
  // What you say now stands on its own, and counts more than the first request.
  again.tell('And send nothing before Friday');
  await again.run(still, (async function* (p: { message: string }) { seen.push(p.message); yield 'NOTE: x\nDO: {"action":"done","text":"Ready."}'; }) as unknown as Provider, 'en', 'B', undefined, '', hands);
  expect(seen[0]).toMatch(/open the same branch again\. Only what I committed is still there/);
  expect(seen[0]).toMatch(/counts more than the first request:\n- And send nothing before Friday/);
  quiet.mockRestore();
});
test('an unfinished job is checked like everything else from the page', () => {
  const from = (unfinished: unknown) => isChatRequest({ ...ask({}), computer: { job: null, doing: null, files: [], unfinished } });
  expect([undefined, null, 'compare three laptops'].map(from)).toEqual([true, true, true]);
  expect([5, {}, ['x'], 'x'.repeat(10_001)].map(from)).toEqual([false, false, false, false]);
});
test('Nebius is asked once more when it is busy', async () => {
  const answers = [new Response('', { status: 429 }), new Response('data: {"choices":[{"delta":{"content":"Hi"}}]}\n\ndata: [DONE]\n\n')];
  vi.stubGlobal('fetch', async () => answers.shift()!);
  let out = '';
  for await (const t of nebius({ NEBIUS_API_KEY: 'k' })(buildPrompt(ask(), 'B'), new AbortController().signal)) out += t;
  expect(out).toBe('Hi');
});

test('a failed job is kept on the server while a queued job runs, then used up by going on with it', () => {
  const ended = (task: string, kind: 'done' | 'failed' | 'stopped') => {
    const job = new Job(task);
    job.events.push(kind === 'done' ? { kind, text: 'done', files: [] } : kind === 'failed' ? { kind, text: 'broke' } : { kind });
    job.over = true;
    return job;
  };
  const a = ended('job A', 'failed'), b = ended('job B', 'done');
  // B was waiting and starts right after A failed: A is kept, B does not replace it.
  let kept = keptFailure(null, a, false).kept;
  expect(kept).toBe(a);
  kept = keptFailure(kept, b, false).kept;
  expect(kept).toBe(a);
  // Going on with A resumes A itself, with what it had done, and leaves nothing kept.
  const goingOn = keptFailure(kept, b, true);
  expect(goingOn.from).toBe(a);
  expect(goingOn.kept).toBeNull();
  expect(new Job('job A', goingOn.from).task).toBe('job A');
  // Without a queue it works as before, and the newest failure replaces the kept one.
  expect(keptFailure(null, a, true).from).toBe(a);
  const c = ended('job C', 'failed');
  expect(keptFailure(a, c, false).kept).toBe(c);
  // A stopped job neither replaces nor uses up the kept failure.
  expect(keptFailure(a, ended('job D', 'stopped'), false).kept).toBe(a);
});
