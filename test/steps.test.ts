import { expect, test } from 'vitest';
import { buildPrompt, buildStep, isChatRequest } from '../server/prompt.ts';
import type { ChatRequest } from '../server/types.ts';
import { parseReply } from '../src/reply.ts';
import { covers, StepWatch } from '../src/steps.ts';

const W = 96, H = 54, page = (shade = 255) => new Uint8Array(W * H * 3).fill(shade);
/** The same picture with one part painted differently. Positions in small squares. */
const paint = (p: Uint8Array, x: number, y: number, w: number, h: number, shade = 0) => { const q = p.slice(); for (let r = y; r < y + h; r++) q.fill(shade, (r * W + x) * 3, (r * W + x + w) * 3); return q; };
/** Shows the same picture for a while, and says what he does first and when. */
function wait(s: StepWatch, p: Uint8Array, from: number, ms: number, hidden = [] as ReturnType<typeof covers>, place = false) {
  for (let t = from; t <= from + ms; t += 350) { const r = s.update(p, hidden, place, t); if (r) return { r, after: t - from }; }
  return null;
}
const him = { x: .5, y: .5, width: .2, height: .4 };

test('looks once you have done something and the screen is calm', () => {
  const s = new StepWatch();
  s.looked(page(), [], 0);
  expect(wait(s, page(), 350, 60_000)).toBeNull();
  const next = paint(page(), 10, 10, 20, 5);
  expect(wait(s, next, 61_000, 9000)).toMatchObject({ r: 'look', after: 700 });
});
test('a click made while he was still talking is not lost', () => {
  const s = new StepWatch();
  s.looked(page(), [], 0);
  // Nobody asks during his words. Afterwards the change is still there.
  expect(wait(s, paint(page(), 0, 0, 40, 40), 8000, 5000)).not.toBeNull();
});
test('his own movements, a cursor and a clock are not yours', () => {
  const s = new StepWatch();
  s.looked(paint(page(), 48, 27, 19, 21), covers(him, null), 0);
  const moved = paint(paint(page(), 5, 27, 19, 21), 90, 53, 3, 1);
  expect(wait(s, moved, 350, 30_000, covers({ ...him, x: .05 }, null))).toBeNull();
  const thread = covers(him, { x: .3, y: .6, width: .05, height: .02 });
  expect(thread[1]!.x).toBeLessThan(.3);
  expect(thread[1]!.x + thread[1]!.width).toBeCloseTo(.6);
});
test('a small change exactly where he points is enough, such as a ticked box', () => {
  const s = new StepWatch();
  s.looked(page(), [], 0);
  expect(wait(s, page(), 350, 5000, [], true)?.r).toBe('look');
});
test('takes his thread back at once when a new page opens, before he has looked', () => {
  const s = new StepWatch();
  s.looked(page(), [], 0);
  expect(wait(s, page(0), 5000, 5000)).toEqual({ r: 'gone', after: 0 });
});
test('waits while things move, but not forever, and looks less often when nothing comes of it', () => {
  const s = new StepWatch(), looks: number[] = [];
  s.looked(page(), [], 0);
  for (let t = 350, i = 0; t < 60_000; t += 350, i++) {
    const p = paint(page(), 0, 0, 50, 20, i % 2 ? 0 : 120);
    if (s.update(p, [], false, t) === 'look') { looks.push(t); s.looked(p, [], t); s.result(false); }
  }
  expect(looks[0]).toBeGreaterThan(5000);
  expect(looks.length).toBeLessThan(8);
});
test('understands start, end and nothing to say', () => {
  expect(parseReply('[calm] [show: 500, 500: the Start button] Click the blue button. [guide: make a chart]')).toMatchObject({ body: 'Click the blue button.', guide: 'make a chart', guided: false });
  expect(parseReply('[happy] There it is, all done. [guide end]')).toMatchObject({ body: 'There it is, all done.', guided: true });
  for (const s of ['[wait]', '[focused] [wait]', ' [wait] ']) expect(parseReply(s)).toMatchObject({ wait: true, body: '' });
  for (const s of ['[wa', '[focused] [wai']) expect(parseReply(s)).toMatchObject({ waiting: true, wait: false });
  expect(parseReply('[calm] Click it. [guide: make a')).toMatchObject({ body: 'Click it.', guide: null });
});
test('he is told how to guide only when he can show, and what he said so far', () => {
  const r: ChatRequest = { language: 'fr', turns: [{ role: 'user', text: 'x' }], files: [], images: [{ label: 'screen', dataUrl: 'data:image/jpeg;base64,AA' }], senses: { camera: false, screen: false }, noticed: [], computer: null };
  const guide = { goal: 'make a chart', steps: ['Click Insert.'] };
  expect(isChatRequest({ ...r, guide })).toBe(true);
  expect(isChatRequest({ ...r, guide: { goal: 1 } })).toBe(false);
  expect(buildPrompt(r, 'B').system).not.toContain('[guide');
  expect(buildPrompt({ ...r, canShow: true }, 'B').system).toContain('[guide: the goal');
  const on = buildPrompt({ ...r, canShow: true, guide }, 'B').system;
  expect(on).toContain('1. Click Insert.');
  expect(on).toContain('[wait]');
  expect(on).not.toContain('[guide: the goal');
});

test('a new page is answered sooner than a few typed letters', () => {
  const time = (next: Uint8Array, place: boolean) => { const s = new StepWatch(); s.looked(page(), [], 0); for (let t = 5000; t < 9000; t += 150) if (s.update(next, [], place, t) === 'look') return t - 5000; return null; };
  expect(time(page(0), false)).toBeLessThan(500);
  expect(time(page(), true)).toBeGreaterThanOrEqual(1000);
});
test('between two steps he gets short instructions that stay the same, so they can be made ready', () => {
  const r: ChatRequest & { guide: { goal: string; steps: string[] } } = { language: 'fr', step: true, turns: [{ role: 'user', text: 'Aide-moi, je vois mal les petits boutons' }, { role: 'assistant', text: 'Clique.' }, { role: 'user', text: '(No words from me.)' }], files: [], images: [{ label: 'photo.jpg', dataUrl: 'data:image/png;base64,BB' }, { label: 'screen', dataUrl: 'data:image/jpeg;base64,AA' }], senses: { camera: false, screen: false }, noticed: [], computer: null, canShow: true, guide: { goal: 'a card', steps: ['Clique.'] } };
  const one = buildStep(r, 'B'), two = buildStep({ ...r, guide: { goal: 'a card', steps: ['Clique.', 'Tape ton nom.'] } }, 'B');
  expect(one.system).toBe(two.system);
  expect(one.system.length).toBeLessThan(buildPrompt(r, 'B').system.length / 2);
  expect(two.message).toContain('2. Tape ton nom.');
  expect(one.message).toContain('je vois mal');
  expect(one.message).not.toContain('No words');
  expect(one.images).toEqual([{ label: 'screen', mediaType: 'image/jpeg', base64: 'AA' }]);
  for (const s of ['[wait]', '[guide end]', 'gift cards']) expect(one.system).toContain(s);
});
