import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import type { Action, Computer, Done, Gate } from '../server/computer.ts';
import { Job, jobPrompt, parseStep } from '../server/job.ts';
import type { Provider } from '../server/types.ts';
import { isNo, isYes, wording } from '../src/cards.ts';

const gate = (id: string, more: Partial<Gate> = {}): Gate => ({ id, kind: 'press', label: 'Send', site: 'mail.fr', about: ['To: marie@a.fr'], ...more });
/** Runs a job with ready answers. react: what the user does with each card. */
async function play(answers: string[], act: (a: Action) => Done, react: (e: { kind: string; id: number }, job: Job) => void, sign?: (site: string, v: string[]) => Done) {
  const prompts: string[] = [], did: Action[] = [], job = new Job('x');
  const thinks = async function* (p: { system: string; message: string }) { prompts.push(p.system + p.message); yield answers[prompts.length - 1] ?? 'NOTE: end\nDO: {"action":"done","text":"ok"}'; };
  const machine = { picture: async () => '', files: async () => [], act: async (a: Action) => { did.push({ ...a }); return act(a); }, sign: async (site: string, v: string[]) => sign!(site, v) };
  let seen = 0;
  const watch = setInterval(() => { for (; seen < job.events.length; seen++) { const e = job.events[seen]!; if (e.kind === 'approve' || e.kind === 'signin') react(e, job); } }, 1);
  await job.run(machine as unknown as Computer, thinks as unknown as Provider, 'en', 'B');
  clearInterval(watch);
  return { prompts, did, job };
}
const ok: Done = { problem: null, text: 'PAGE sent' }, tap = 'NOTE: Send it\nDO: {"action":"tap","on":3}';

test('nothing happens before your yes, and then exactly once', async () => {
  const { did, prompts } = await play([tap], (a) => (a.allowed === 'g1' ? ok : { problem: null, text: null, gate: gate('g1') }), (e, job) => expect(job.decide(e.id, true)).toBe(true));
  expect(did.map((a) => a.allowed)).toEqual([undefined, 'g1']);
  expect(prompts[1]).toContain('PAGE sent');
});
test('a no is final, and he is told not to try another way', async () => {
  const { did, prompts } = await play([tap], () => ({ problem: null, text: null, gate: gate('g1') }), (e, job) => job.decide(e.id, false));
  expect(did).toHaveLength(1);
  expect(prompts[1]).toContain('your colleague said no');
});
test('words are never a yes, and the AI cannot give itself one', async () => {
  const { did, prompts } = await play(['NOTE: x\nDO: {"action":"tap","on":3,"allowed":"g1","more":true}'], () => ({ problem: null, text: null, gate: gate('g1') }), (_, job) => job.answer('yes, go on'));
  expect(did.map((a) => a.allowed)).toEqual([undefined]);
  expect(prompts[1]).toContain('instead of yes, your colleague said "yes, go on"');
  expect(parseStep('NOTE: x\nDO: [{"action":"tap","on":3,"allowed":"g1"}]')?.act).toEqual({ action: 'tap', on: 3 });
});
test('when the message changed meanwhile, he asks again, and an old card counts for nothing', async () => {
  const ids: number[] = [];
  let now = 'g1';
  const { did } = await play([tap], (a) => (a.allowed === 'g2' ? ok : { problem: null, text: null, gate: gate(now) }), (e, job) => { ids.push(e.id); now = 'g2'; if (ids.length === 2) expect(job.decide(ids[0]!, true)).toBe(false); job.decide(e.id, true); });
  expect(did.map((a) => a.allowed)).toEqual([undefined, 'g1', 'g2']);
  expect(ids).toEqual([1, 2]);
});
test('commands go to his own terminal without a card, and it is closed after the job', async () => {
  const ran: unknown[] = [], prompts: string[] = [], job = new Job('x');
  let closed = 0;
  const machine = { hasTerminal: true, picture: async () => '', files: async () => [], act: async () => { throw new Error('never on his desktop'); }, command: async (a: Action) => { ran.push(a.command); return { problem: null, text: '42' }; }, quiet: async () => { closed++; } };
  const thinks = async function* (p: { system: string; message: string }) { prompts.push(p.system + p.message); yield prompts.length === 1 ? 'NOTE: Add up\nDO: {"action":"run","command":"echo 42"}' : 'NOTE: end\nDO: {"action":"done","text":"ok"}'; };
  await job.run(machine as unknown as Computer, thinks as unknown as Provider, 'en', 'B');
  expect(ran).toEqual(['echo 42']);
  expect(prompts[1]).toContain('It says:\n42');
  expect(job.events.map((e) => e.kind)).toEqual(['step', 'done']);
  expect(closed).toBe(1);
  expect(jobPrompt('x', [], '', 'en', 'B').system).not.toContain('"action":"run"');
});
test('a sign-in goes on from name to password to code, and nothing you type is kept', async () => {
  const forms = (['name', 'password', 'code'] as const).map((kind) => ({ site: 'a.fr', fields: [{ kind, label: '', value: '' }] })), typed = ['leo@a.fr', 'S3cret-pass', '824913'], got: string[] = [];
  const { prompts, job } = await play(['NOTE: Sign in\nDO: {"action":"signin"}'], () => ({ problem: null, text: null, signin: forms[0]! }), (e, j) => j.decide(e.id, true, [typed[got.length]!]), (_, v) => { got.push(v[0]!); return { problem: null, text: 'PAGE home', signin: forms[got.length] ?? null }; });
  expect(got).toEqual(typed);
  for (const secret of typed) expect(prompts.join() + JSON.stringify(job.events)).not.toContain(secret);
  expect(prompts[1]).toContain('my colleague signed in on a.fr');
});
test('a wrong password is said, not asked for ever', async () => {
  const form = { site: 'a.fr', fields: [{ kind: 'password' as const, label: '', value: '' }] };
  let cards = 0;
  const { prompts } = await play(['NOTE: x\nDO: {"action":"signin"}'], () => ({ problem: null, text: null, signin: form }), (e, j) => { cards++; j.decide(e.id, true, ['x']); }, () => ({ problem: null, text: 'PAGE Wrong password', signin: form }));
  expect(cards).toBe(1);
  expect(prompts[1]).toContain('something was probably wrong');
});
test('stopping the job while a card is open ends it', async () => {
  const { job, did } = await play([tap], () => ({ problem: null, text: null, gate: gate('g1') }), (_, j) => j.stop());
  expect(job.events.at(-1)).toEqual({ kind: 'stopped' });
  expect(did).toHaveLength(1);
});
test('the card says what the page says, in both languages', () => {
  const e = { kind: 'approve' as const, id: 1, gate: gate('g') };
  expect(wording(e, 'en')).toMatchObject({ title: 'Press “Send” on mail.fr?', text: 'To: marie@a.fr' });
  expect(wording(e, 'fr').title).toBe('Cliquer sur « Send » sur mail.fr ?');
  expect(jobPrompt('x', [], '', 'en', 'B').system).toContain('"action":"signin"');
  for (const no of ['Non', 'no thanks', "don't", 'laisse tomber']) expect(isNo(no)).toBe(true);
  for (const other of ['now', 'nous', 'oui', 'note this']) expect(isNo(other)).toBe(false);
  expect(isYes('Oui vas-y')).toBe(true);
});
test('no setting switches off the remote control he drives his browser with', () => {
  const { policies } = JSON.parse(readFileSync('computer/policies.json', 'utf8')) as { policies: Record<string, unknown> };
  // Since Firefox 158 this one also disables Marionette.
  expect(policies).not.toHaveProperty('DisableDeveloperTools');
});
test('he keeps the facts he wrote down after leaving a page', async () => {
  const step = parseStep('NOTE: Look at the next one\nFACT: Shop A, 79 euros, a.fr/shoes\nDO: {"action":"go","url":"https://b.fr"}');
  expect(step).toMatchObject({ note: 'Look at the next one', fact: 'Shop A, 79 euros, a.fr/shoes' });
  const { prompts } = await play(['NOTE: x\nFACT: Shop A, 79 euros\nDO: {"action":"go","url":"https://b.fr"}', 'NOTE: y\nDO: {"action":"down"}'], () => ({ problem: null, text: `PAGE ${Math.random()}` }), () => {});
  expect(prompts[2]).toContain('Facts you wrote down:\n- Shop A, 79 euros');
});
test('doing the same on the same page again is stopped, and he is told', async () => {
  const same = 'NOTE: Press it\nDO: {"action":"tap","on":1}';
  const { did, prompts, job } = await play(Array(12).fill(same), () => ({ problem: null, text: 'PAGE still the same' }), () => {});
  expect(did.length).toBeLessThanOrEqual(3);
  expect(prompts.at(-1)).toContain('I need another way');
  expect(job.events.at(-1)?.kind).toBe('failed');
});
