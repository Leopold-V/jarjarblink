import { expect, test } from 'vitest';
import { buildPrompt, isChatRequest } from '../server/prompt.ts';
import type { ChatRequest } from '../server/types.ts';
import { Reminders, when } from '../src/reminders.ts';
import { parseReply } from '../src/reply.ts';

const box = (start: string | null = null) => { let kept = start; return { getItem: () => kept, setItem: (_: string, v: string) => { kept = v; } }; };
const NOW = new Date(2026, 11, 31, 20, 0).getTime(), ask: ChatRequest = { language: 'en', turns: [{ role: 'user', text: 'Hi' }], files: [], images: [], senses: { camera: false, screen: false }, noticed: [], computer: null };

test('reminders come in order, survive a restart and stay until they are said', () => {
  const store = box(), r = new Reminders(store);
  expect(r.add(NOW + 60_000, 'second', NOW)).toBe(true);
  expect(r.add(NOW + 30_000, 'first', NOW)).toBe(true);
  const again = new Reminders(store);
  expect(again.due(NOW)).toBeNull();
  expect(again.due(NOW + 3_600_000)?.text).toBe('first');
  expect(again.due(NOW + 3_600_000)?.text).toBe('first');
  again.remove(again.list[0]!);
  expect(new Reminders(store).list.map((x) => x.text)).toEqual(['second']);
});
test('a moment that makes no sense is refused, and a damaged save does no harm', () => {
  const r = new Reminders(box('[{"at":"x"},5,{"at":1,"text":"ok"}]'));
  expect(r.list).toHaveLength(1);
  expect([r.add(NOW - 3_600_000, 'past', NOW), r.add(NaN, 'x', NOW), r.add(NOW + 9e11, 'far', NOW), r.add(NOW, ' ', NOW)]).toEqual([false, false, false, false]);
  expect(new Reminders(box('{broken')).list).toEqual([]);
});
test('understands both ways to set a reminder, and reads nothing aloud', () => {
  expect(parseReply('[calm] Sure. [remind in 20: Call Marie]')).toMatchObject({ body: 'Sure.', remind: [{ minutes: 20, at: null, text: 'Call Marie' }] });
  expect(parseReply('[calm] Sure. [remind in 5 minutes: Tea]').remind[0]).toMatchObject({ minutes: 5, text: 'Tea' });
  expect(parseReply('[calm] Sure. [remind at 2027-01-04 09:05: Meeting at 9:30]').remind).toEqual([{ minutes: null, at: new Date(2027, 0, 4, 9, 5).getTime(), text: 'Meeting at 9:30' }]);
  expect(parseReply('[calm] Dropped. [unremind: 2]')).toMatchObject({ body: 'Dropped.', unremind: [2] });
  expect(parseReply('[calm] After this. [next: Find a train [direct]]')).toMatchObject({ body: 'After this.', next: 'Find a train [direct]', job: null });
  for (const s of ['[calm] Sure. [remind in 2', '[calm] Sure. [remind at 2027-01-04 09:', '[calm] Sure. [next: Find']) expect(parseReply(s).body).toBe('Sure.');
});
test('he knows the time, his reminders and the jobs that wait', () => {
  const r: ChatRequest = { ...ask, reminders: [{ when: '09:00', text: 'Call Marie' }], computer: { job: 'a report', doing: null, files: [], next: ['find a train'] } };
  expect(isChatRequest(r)).toBe(true);
  expect(isChatRequest({ ...r, reminders: ['x'] })).toBe(false);
  const { system } = buildPrompt(r, 'B');
  expect(system).toContain(String(new Date().getFullYear()));
  expect(system).toContain('1. 09:00: Call Marie');
  expect(system).toContain('After this you will do: find a train.');
});
test('shows the day only when it is not today', () => {
  expect(when(NOW + 60_000, 'fr', NOW)).toBe('20:01');
  expect(when(NOW + 86_400_000, 'fr', NOW)).toMatch(/ven.*1 janv.*20:00/);
});
