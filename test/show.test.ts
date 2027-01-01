import { expect, test } from 'vitest';
import { Motion } from '../desktop/motion.ts';
import { beside, reach } from '../desktop/point.ts';
import { buildFind, isFind, parseFind } from '../server/find.ts';
import { buildPrompt } from '../server/prompt.ts';
import type { ChatRequest } from '../server/types.ts';
import { parseStep } from '../server/job.ts';
import { buildGlance, parseGlance, type GlanceRequest } from '../server/glance.ts';
import { uncovered } from '../src/steps.ts';
import { MAX_SHOWS, parseReply, takeSentences } from '../src/reply.ts';

const area = { x: 0, y: 0, width: 1920, height: 1040 }, cell = (x: number, y: number) => ({ x, y, width: 80, height: 20 });

test('places belong to the words after them, and are never read aloud', () => {
  const p = parseReply('[focused] [show: 512, 340: the cell D14 that shows 1,240] This total skips a row. [show: 100, 900: the row "Rent"] This one.');
  expect(p.body).toBe('This total skips a row. This one.');
  expect(p.shows).toEqual([{ x: .512, y: .34, what: 'the cell D14 that shows 1,240', at: 0 }, { x: .1, y: .9, what: 'the row "Rent"', at: 24 }]);
  expect(takeSentences(p.body, 0, true).sentences).toEqual(['This total skips a row.', 'This one.']);
});
test('two sentences stay apart when a place stands between them without a space', () => {
  const p = parseReply('[calm] [show: 1, 1: a] One.[show: 2, 2: b]Two. [show: 3, 3: c]');
  expect(takeSentences(p.body, 0, true).sentences).toEqual(['One.', 'Two.']);
  expect(p.shows.map((x) => x.at)).toEqual([0, 5, 10]);
});
test('he compares only what he does not cover himself', () => {
  const place = { x: .1, y: .1, width: .2, height: .1 };
  expect(uncovered(place, [])).toHaveLength(48 * 32);
  expect(uncovered(place, [{ x: .2, y: 0, width: .5, height: .5 }])).toHaveLength(24 * 32);
  expect(uncovered(place, [{ x: 0, y: 0, width: 1, height: 1 }])).toHaveLength(0);
});
test('he is told to show every part he talks about', () => {
  const p = buildPrompt({ language: 'en', turns: [{ role: 'user', text: 'Explain this file' }], files: [], images: [], senses: { camera: false, screen: true }, noticed: [], computer: null, canShow: true }, 'B');
  expect(p.system).toContain('never mention a part without showing it');
  expect(p.system).toContain('At most eight places');
  expect(MAX_SHOWS).toBeGreaterThanOrEqual(8);
  // Eight places with their sentences have to fit in one answer.
  expect(p.length).toBeGreaterThanOrEqual(1200);
});
test('a place that is still arriving says nothing yet', () => {
  for (const s of ['[calm] Look. [sho', '[calm] Look. [show: 512, 3', '[calm] Look. [show: 512, 340: the cell']) expect(parseReply(s)).toMatchObject({ body: 'Look.', shows: [] });
  expect(parseReply('[calm] Sure. [show: 5, 5: x] Here. [job: Make a list]')).toMatchObject({ body: 'Sure. Here.', job: 'Make a list' });
});
test('reads a box, and refuses one that makes no sense', () => {
  expect(parseFind('BOX: 100 200 300 250')).toEqual({ x: .1, y: .2, width: .2, height: .05 });
  expect(parseFind('**BOX:** [100, 200, 300, 250]')).toMatchObject({ x: .1 });
  for (const s of ['BOX: none', 'BOX: 300 200 100 250', 'BOX: 0 0 1000 1000', 'BOX: 10 10 2000 20', 'It is at the top.']) expect(parseFind(s)).toBeNull();
  expect(isFind({ what: 'x', picture: 'https://a.fr/x.jpg' })).toBe(false);
  expect(buildFind('the cell D14', 'data:image/jpeg;base64,AA').images[0]!.base64).toBe('AA');
});
test('he only offers to show when he can', () => {
  const r: ChatRequest = { language: 'en', turns: [{ role: 'user', text: 'Hi' }], files: [], images: [], senses: { camera: false, screen: true }, noticed: [], computer: null };
  expect(buildPrompt(r, 'B').system).not.toContain('[show:');
  expect(buildPrompt({ ...r, canShow: true }, 'B').system).toContain('[show:');
  expect(buildPrompt({ ...r, canShow: true, senses: { camera: false, screen: false } }, 'B').system).not.toContain('[show:');
});
test('he stands next to what he shows, on the screen, and never on top of it', () => {
  for (let x = 0; x <= 1840; x += 115) for (let y = 0; y <= 1020; y += 60) for (const him of [{ x: 1700, y: 900 }, { x: 200, y: 200 }]) {
    const t = cell(x, y), p = beside(t, him, area);
    expect(p.x).toBeGreaterThanOrEqual(120); expect(p.x).toBeLessThanOrEqual(1800);
    expect(p.y).toBeGreaterThanOrEqual(110); expect(p.y).toBeLessThanOrEqual(930);
    expect(Math.max(Math.abs(p.x - x - 40) - 40, Math.abs(p.y - y - 10) - 10)).toBeGreaterThanOrEqual(150);
  }
});
test('a full row is shown from below, with his words on the far side', () => {
  expect(beside({ x: 10, y: 300, width: 1900, height: 24 }, { x: 1700, y: 900 }, area)).toMatchObject({ words: 'down', y: 492 });
  expect(beside({ x: 10, y: 900, width: 1900, height: 24 }, { x: 1700, y: 900 }, area)).toMatchObject({ words: 'up' });
});
test('his thread leaves towards the place, and he arrives without passing it', () => {
  expect(reach({ x: 500, y: 500 }, cell(860, 490)).x).toBeCloseTo(600, 0);
  const m = new Motion(), far = { left: -1e6, right: 1e6, top: -1e6, bottom: 1e6 };
  m.go(0, 0, 900, 300);
  let most = 0, t = 0, landed = false;
  for (; t < 4000 && !landed; t += 8) { const s = m.step(8, far); most = Math.max(most, s.x); landed = s.landed; }
  expect([landed, m.x, m.y]).toEqual([true, 900, 300]);
  expect(most).toBeLessThan(902);
  expect(t).toBeLessThan(1500);
});
test('he shows by himself, and says how to let him when he can not see the screen', () => {
  const r: ChatRequest = { language: 'en', turns: [{ role: 'user', text: 'How do I export this?' }], files: [], images: [], senses: { camera: false, screen: true }, noticed: [], computer: null, couldShow: true };
  const can = buildPrompt({ ...r, canShow: true }, 'B').system, app = buildPrompt({ ...r, senses: { camera: false, screen: false }, canShow: false }, 'B').system;
  expect(can).toContain('without being asked');
  expect(can).not.toContain('press the screen button');
  expect(app).toContain('press the screen button');
  expect(buildPrompt({ ...r, couldShow: false }, 'B').system).not.toContain('press the screen button');
});
test('with nothing to say he stays silent, and never reads his private lines aloud', () => {
  const before = 'SEE: a table\nMOOD: calm\nMOVE: nod\nDRAW: none\n';
  for (const end of ['SAY:\nPLACE:', 'SAY: \nPLACE: 512, 340: the total', '**SAY:**\n**PLACE:** nothing', 'SAY:\r\nPLACE: nothing', 'SAY: nothing PLACE: 5, 5: x', 'SAY:\n\nPLACE: nothing']) expect(parseGlance(before + end).say, end).toBeNull();
  expect(parseGlance(`${before}SAY: This one skips a row. PLACE: 330, 152: the cell`)).toMatchObject({ say: 'This one skips a row.', place: { what: 'the cell' } });
  expect(parseGlance('SEE:\nMOOD: calm\nMOVE:\nDRAW: cup\nSAY: A good place: the corner.')).toMatchObject({ see: '', move: null, draw: 'cup', say: 'A good place: the corner.' });
  expect(parseStep('NOTE:\nFACT:\nDO: {"action":"see"}')).toMatchObject({ note: '', fact: '' });
});
test('what he notices by himself can have a place, but only on a screen he can fly over', () => {
  const g: GlanceRequest = { language: 'en', source: 'screen', now: 'data:image/jpeg;base64,AA', before: null, noticed: [], turns: [], sinceSpoke: 99 };
  expect(buildGlance(g, 'B').system).not.toContain('PLACE');
  expect(buildGlance({ ...g, canShow: true }, 'B').system).toContain('PLACE');
  expect(buildGlance({ ...g, canShow: true, source: 'camera' }, 'B').system).not.toContain('PLACE');
  const say = 'SEE: a wrong total\nMOOD: curious\nMOVE: none\nDRAW: none\nSAY: This one skips a row.\nPLACE: ';
  expect(parseGlance(`${say}330, 152: the cell with 2015`)).toMatchObject({ say: 'This one skips a row.', place: { x: .33, y: .152, what: 'the cell with 2015' } });
  for (const p of ['nothing', '', '1400, 20: x', '5, 5: none']) expect(parseGlance(say + p).place).toBeNull();
});
