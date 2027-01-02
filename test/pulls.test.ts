import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect, test, vi } from 'vitest';
import { Connector } from '../server/connector.ts';
import { Account } from '../server/identity.ts';
import { PullWatch, type FreshPulls } from '../server/pulls.ts';
import { compare, outcomeOf, sayPulls, type SeenPull } from '../src/pulls.ts';

const made: string[] = [], temp = () => { const t = mkdtempSync(join(tmpdir(), 'jjb-pulls-')); made.push(t); return t; };
afterAll(() => { for (const t of made) rmSync(t, { recursive: true, force: true }); });

const pull = (more: Partial<SeenPull> = {}): SeenPull => ({
  number: 12, title: 'Jarjarblink: A box that grows', open: true, merged: false, head: 'abc',
  checks: 'passed', comments: [], reviews: [], ...more,
});
const leo = { id: 'c1', by: 'leo', mine: false }, his = { id: 'c2', by: 'jarjar-blink[bot]', mine: true };

test('the first look only remembers, whatever is already there', () => {
  const fresh = [pull({ checks: 'failed', comments: [leo], reviews: [{ id: 'r1', by: 'leo', mine: false, how: 'APPROVED' }] })];
  const { news, next } = compare([], fresh, 'leo/app');
  expect(news).toEqual([]);
  // And the failure that was already there is not told at the next look either.
  expect(compare(next, fresh, 'leo/app').news).toEqual([]);
});

test('a review, a comment, failed checks, a merge and a closing are each news once', () => {
  const seen = [pull(), pull({ number: 13 }), pull({ number: 14 })];
  const fresh = [
    pull({ checks: 'failed', comments: [leo], reviews: [{ id: 'r1', by: 'eve', mine: false, how: 'CHANGES_REQUESTED' }] }),
    pull({ number: 13, open: false, merged: true }),
    pull({ number: 14, open: false }),
  ];
  const { news, next } = compare(seen, fresh, 'leo/app');
  expect(news.map((n) => [n.kind, n.number, n.by])).toEqual([
    ['review', 12, 'eve'], ['comment', 12, 'leo'], ['checks', 12, undefined], ['merged', 13, undefined], ['closed', 14, undefined],
  ]);
  expect(news[0]!.link).toBe('https://github.com/leo/app/pull/12');
  // Closed ones are forgotten, the rest is remembered: looking again tells nothing.
  expect(next.map((p) => p.number)).toEqual([12]);
  expect(compare(next, [fresh[0]!], 'leo/app').news).toEqual([]);
  // A new head whose checks fail is news again.
  expect(compare(next, [pull({ head: 'def', checks: 'failed', comments: [leo], reviews: fresh[0]!.reviews })], 'leo/app').news.map((n) => n.kind)).toEqual(['checks']);
});

test('his own comments and reviews are never news, and running checks are not either', () => {
  const seen = [pull({ checks: 'running' })];
  const fresh = [pull({ checks: 'running', comments: [his], reviews: [{ id: 'r9', by: 'jarjar-blink[bot]', mine: true, how: 'COMMENTED' }] })];
  expect(compare(seen, fresh, 'leo/app').news).toEqual([]);
  expect(outcomeOf([])).toBe('none');
  expect(outcomeOf([{ status: 'in_progress' }, { status: 'completed', conclusion: 'success' }])).toBe('running');
  expect(outcomeOf([{ status: 'completed', conclusion: 'failure' }, { status: 'in_progress' }])).toBe('failed');
  expect(outcomeOf([{ status: 'completed', conclusion: 'success' }, { status: 'completed', conclusion: 'skipped' }])).toBe('passed');
});

test('several pieces of news become one message with the links', () => {
  const { news } = compare([pull(), pull({ number: 13 })], [
    pull({ comments: [leo, { id: 'c3', by: 'leo', mine: false }], reviews: [{ id: 'r1', by: 'eve', mine: false, how: 'APPROVED' }] }),
    pull({ number: 13, open: false, merged: true }),
  ], 'leo/app');
  expect(sayPulls(news, 'en')).toBe('Pull request #12: eve approved it, leo commented 2 times. https://github.com/leo/app/pull/12 Pull request #13: it was merged. https://github.com/leo/app/pull/13');
  expect(sayPulls(news, 'fr')).toContain('leo a commenté 2 fois');
  expect(sayPulls(news, 'fr')).toContain('elle a été mergée');
});

/** A watcher over a file, with GitHub answers played by hand. */
function watcher(answers: (FreshPulls | Error | null)[], busy = () => false) {
  const file = join(temp(), 'pull-requests.json');
  let at = 0;
  const seen: unknown[] = [];
  const watch = new PullWatch(file, async (remembered) => {
    seen.push(remembered);
    const answer = answers[Math.min(at++, answers.length - 1)];
    if (answer instanceof Error) throw answer;
    return answer ?? null;
  }, busy, 600_000);
  return { file, watch, seen };
}
const fresh = (...pulls: SeenPull[]): FreshPulls => ({ repository: 'leo/app', pulls });

test('news waits in the file, is told once, and not again after a restart', async () => {
  const { file, watch, seen } = watcher([fresh(pull()), fresh(pull({ comments: [leo] })), fresh(pull({ comments: [leo] }))]);
  expect(await watch.round()).toBe(600_000);
  expect(await watch.pending()).toEqual([]);
  await watch.round();
  const pending = await watch.pending();
  expect(pending.map((n) => n.kind)).toEqual(['comment']);
  // The remembered numbers are handed to the next look, so a merged one can still be found.
  expect(seen[1]).toEqual({ repository: 'leo/app', numbers: [12] });
  // A restart: a new watcher over the same file.
  const again = new PullWatch(file, async () => fresh(pull({ comments: [leo] })), () => false);
  expect(await again.pending()).toEqual(pending);
  await again.heard(pending.map((n) => n.id));
  expect(await again.pending()).toEqual([]);
  await again.round();
  expect(await again.pending()).toEqual([]);
});

test('an error is silent, leaves the remembered state as it was, and waits longer', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const { file, watch } = watcher([fresh(pull()), new Error('GitHub answered 403'), new Error('GitHub answered 403'), fresh(pull({ open: false, merged: true }))]);
  await watch.round();
  const before = readFileSync(file, 'utf8');
  expect(await watch.round()).toBe(1_200_000);
  expect(readFileSync(file, 'utf8')).toBe(before);
  expect(await watch.pending()).toEqual([]);
  expect(await watch.round()).toBe(2_400_000);
  expect(await watch.round()).toBe(600_000);
  expect((await watch.pending()).map((n) => n.kind)).toEqual(['merged']);
});

test('no round while a job is running, and no project means nothing is asked', async () => {
  let busy = true, asked = 0;
  const { watch } = watcher([null], () => busy);
  expect(await watch.round()).toBe(120_000);
  busy = false;
  expect(await watch.round()).toBe(600_000);
  expect(await watch.pending()).toEqual([]);
  // Without a connected project the connector asks GitHub nothing at all.
  const get = vi.fn(async () => { asked++; throw new Error('no network in this test'); });
  const account = new Account({ save: async () => {}, load: async () => null, clear: async () => {} }, '', 'J', get as unknown as typeof fetch);
  expect(await new Connector(account, temp(), get as unknown as typeof fetch).look(null)).toBeNull();
  expect(asked).toBe(0);
});

test('another project, or disconnecting, is a first look again', async () => {
  const { watch } = watcher([
    fresh(pull()),
    { repository: 'leo/other', pulls: [pull({ comments: [leo], checks: 'failed' })] },
    fresh(pull({ comments: [leo] })),
  ]);
  await watch.round();
  await watch.round();
  expect(await watch.pending()).toEqual([]);
  await watch.forget();
  await watch.round();
  expect(await watch.pending()).toEqual([]);
});

test('a file that cannot be read starts over silently', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { file, watch } = watcher([fresh(pull({ comments: [leo] }))]);
  writeFileSync(file, 'not json {');
  await watch.round();
  expect(await watch.pending()).toEqual([]);
});
