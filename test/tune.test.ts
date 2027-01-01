import { expect, test, vi } from 'vitest';
import { handover, jobPrompt } from '../server/job.ts';
import { buildPrompt } from '../server/prompt.ts';
import { isTune, NORMAL, tuned } from '../server/tune.ts';
import type { ChatRequest } from '../server/types.ts';
import { clean, FEEL, summary } from '../src/settings.ts';

vi.mock('electron', () => ({ app: {}, shell: {} }));

const ask = (o: Partial<ChatRequest> = {}): ChatRequest => ({ language: 'en', turns: [{ role: 'user', text: 'hi' }], files: [], images: [], senses: { camera: false, screen: false }, noticed: [], computer: null, ...o });

test('the middle of every slider is exactly how he was before', () => {
  expect(buildPrompt(ask({ tune: NORMAL }), 'B').system).toBe(buildPrompt(ask(), 'B').system);
  expect(jobPrompt('x', [], '', 'en', 'B', 2)).toEqual(jobPrompt('x', [], '', 'en', 'B'));
  expect([FEEL.silence[2], FEEL.gestures[2], FEEL.camera[2], FEEL.screen[2]]).toEqual([9000, [7000, 25_000], [5000, 7], [8000, 2.2]]);
});
test('sliders change what he is told, and each step differs', () => {
  for (const key of ['initiative', 'humour', 'length', 'freedom'] as const) expect(new Set([0, 1, 2, 3, 4].map((v) => tuned(key, { ...NORMAL, [key]: v }))).size).toBe(5);
  expect(buildPrompt(ask({ tune: { ...NORMAL, humour: 0 } }), 'B').system).toContain('no jokes');
  expect(jobPrompt('x', [], '', 'en', 'B', 4).system).toContain("deleted without your colleague's yes");
});
test('damaged settings fall back to normal', () => {
  expect(clean(null)).toEqual(clean({ camera: 9, humour: 'x', notify: 3 }));
  expect(clean({ screen: 4, ring: true })).toMatchObject({ screen: 4, ring: true, camera: 2 });
  expect(isTune({ ...NORMAL, humour: 5 })).toBe(false);
});
test('a closed part of the settings says how he is set, and marks what you changed', () => {
  expect(summary('company', clean(null))).toEqual({ text: 'Speaks up when it is worth a word', changed: false });
  expect(summary('company', clean({ initiative: 0, screen: 4 }))).toEqual({ text: 'Speaks up only when you ask, very attentive to your screen', changed: true });
  expect(summary('memory', clean({ memory: false }))).toEqual({ text: 'Switched off', changed: true });
  // Every change can be read without opening the part.
  for (const [key, part] of [['camera', 'company'], ['humour', 'character'], ['length', 'character'], ['pace', 'sound'], ['voice', 'sound'], ['sounds', 'sound'], ['freedom', 'work'], ['throwing', 'play']] as const) expect(new Set([0, 1, 2, 3, 4].map((v) => summary(part, clean({ [key]: v })).text)).size).toBe(5);
});
test('he hands over the files he names, or what is new', () => {
  const all = [{ name: 'new.pdf', at: 100 }, { name: 'old.csv', at: 5 }, { name: 'draft.html', at: 99 }];
  expect(handover(all, ['new.pdf', 'missing.txt'], [])).toEqual(['new.pdf']);
  expect(handover(all, undefined, [{ name: 'old.csv', at: 5 }, { name: 'new.pdf', at: 50 }])).toEqual(['new.pdf', 'draft.html']);
  expect(handover(all, ['../etc/passwd'], all)).toEqual([]);
});
test('file names from his computer are safe on yours', async () => {
  const { safeName } = await import('../desktop/files.ts');
  expect(safeName('report.pdf')).toBe('report.pdf');
  expect(safeName('..\\..\\a:b.pdf')).not.toMatch(/[\\/:]/);
  expect(safeName('CON.txt')).toBe('_CON.txt');
  expect(safeName('x.exe. ')).toBe('x.exe');
});
