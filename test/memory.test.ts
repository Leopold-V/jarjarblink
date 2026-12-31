import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { apply, applyLearned, buildLearn, Memory, readNotes, writeNotes, type Note } from '../server/memory.ts';
import { buildPrompt } from '../server/prompt.ts';
import { parseReply } from '../src/reply.ts';

const notes: Note[] = [{ section: 'you', text: 'Works at Orion' }, { section: 'projects', text: 'Budget 2027: draft' }, { section: 'lately', text: '2026-12-31: Checked the budget.' }];

test('the file can be written, changed by hand and read again', () => {
  expect(readNotes(writeNotes({ notes, hello: 'Shall we go on?' }))).toEqual({ notes, hello: 'Shall we go on?' });
  const byHand = '\uFEFF# What Jarjarblink remembers\r\n\r\nYou can change this.\r\n\r\n## Projects\r\n* The garden\r\nno dash here\r\n\r\n## My cats\r\n- Two of them\r\n';
  expect(readNotes(byHand).notes).toEqual([{ section: 'projects', text: 'The garden' }, { section: 'projects', text: 'no dash here' }, { section: 'you', text: 'Two of them' }]);
});
test('changes made at the same time are all kept, and his sentence is said once', async () => {
  const m = new Memory(join(await mkdtemp(join(tmpdir(), 'notes-')), 'deep', 'Memory.md'));
  expect((await m.read()).notes).toEqual([]);
  await Promise.all(['a', 'b', 'c'].map((text) => m.update((k) => apply(k, { op: 'add', section: 'you', text }))));
  expect((await m.read()).notes.map((n) => n.text)).toEqual(['a', 'b', 'c']);
  await writeFile(m.file, (await readFile(m.file, 'utf8')).replace('- b\n', ''));
  await m.update((k) => ({ ...k, hello: 'Hi again' }));
  expect([await m.hello(), await m.hello()]).toEqual(['Hi again', '']);
  expect((await m.read()).notes.map((n) => n.text)).toEqual(['a', 'c']);
});
test('he brings his notes up to date, and never writes down a secret', () => {
  const raw = '**ADD likes:** Prefers PDF reports\nADD you: The password is tulip\nADD you: Account 1234 5678 9012\nCHANGE 2: Budget 2027: sent to Marie\nDROP 1\nCHANGE 3: rewritten\nADD lately: x\nTODAY: Finished the budget.\nHELLO: "Did Marie answer?"\nDROP 99\nThat is all.';
  const { kept, learned } = applyLearned(raw, { notes, hello: '' }, notes, '2026-12-31');
  expect(kept.notes).toEqual([{ section: 'projects', text: 'Budget 2027: sent to Marie' }, { section: 'likes', text: 'Prefers PDF reports' }, { section: 'lately', text: '2026-12-31: Finished the budget.' }]);
  expect(kept.hello).toBe('Did Marie answer?');
  expect(learned).toEqual(['Prefers PDF reports', 'Budget 2027: sent to Marie']);
  expect(applyLearned('nothing', { notes, hello: 'x' }, notes, '2027-01-01').kept).toEqual({ notes, hello: 'x' });
});
test('days fade, what you told him stays, and forgetting also removes the prepared sentence', () => {
  let k = { notes: [notes[0]!], hello: 'Still at Orion?' };
  for (let d = 10; d < 25; d++) k = applyLearned('TODAY: Work.', k, k.notes, `2027-01-${d}`).kept;
  expect(k.notes.filter((n) => n.section === 'lately')).toHaveLength(10);
  expect(k.notes[0]).toEqual(notes[0]);
  expect(apply(k, { op: 'forget', text: 'Works at Orion' })).toMatchObject({ hello: '' });
  expect(apply(k, { op: 'clear' })).toEqual({ notes: [], hello: '' });
});
test('what he was made to forget is not learned again', () => {
  const p = buildLearn([{ role: 'user', text: 'hello' }], notes, 'fr', 'B', '2026-12-31', ['Works at Orion']);
  expect(p.message).toContain('Never write it down again, in any form:\n- Works at Orion');
  expect(p.message).toContain('2. (Projects) Budget 2027: draft');
});
test('he knows his notes by number, and only when remembering is on', () => {
  const r = { language: 'en' as const, turns: [{ role: 'user' as const, text: 'Hi' }], files: [], images: [], senses: { camera: false, screen: false }, noticed: [], computer: null };
  expect(buildPrompt({ ...r, notes: ['Works at Orion'] }, 'B').system).toContain('1. Works at Orion');
  const off = buildPrompt(r, 'B').system;
  expect(off).toContain('switched off');
  expect(off).not.toContain('[remember');
});
test('remembering and forgetting are never read aloud, and leave a job as it is', () => {
  expect(parseReply('[calm] Noted. [remember likes: Reports as PDF] [forget: 2, 5]')).toMatchObject({ body: 'Noted.', remember: [{ section: 'likes', text: 'Reports as PDF' }], forget: [2, 5] });
  expect(parseReply('[calm] On it. [job: Make a report] [remember: Works at Orion]')).toMatchObject({ body: 'On it.', job: 'Make a report', remember: [{ section: 'you', text: 'Works at Orion' }] });
  expect(parseReply('[calm] Noted. [remember li')).toMatchObject({ body: 'Noted.', remember: [] });
});
