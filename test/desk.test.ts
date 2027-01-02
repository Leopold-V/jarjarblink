import { afterEach, expect, test, vi } from 'vitest';
import { Desk } from '../src/desk.ts';
import type { JobEvent } from '../server/job.ts';
import type { Tune } from '../server/tune.ts';

const tune = {} as Tune;
const tick = () => new Promise((r) => setTimeout(r, 0));

/** A desk whose server ends each job with the next ending given. */
function deskWith(endings: JobEvent[][]) {
  const batches = [...endings];
  vi.stubGlobal('fetch', vi.fn(async (path: string) => ({
    ok: true,
    json: async () => (path.startsWith('/api/job/events') ? { events: batches.shift() ?? [] } : []),
  })));
  const desk = new Desk({} as HTMLElement);
  desk.on = true;
  return desk;
}

afterEach(() => vi.unstubAllGlobals());

test('a failed job is still offered after a queued job starts and ends well', async () => {
  const desk = deskWith([
    [{ kind: 'failed', text: 'broke' }],
    [{ kind: 'done', text: 'done', files: [] }],
    [{ kind: 'done', text: 'done at last', files: [] }],
  ]);
  await desk.start('job A', 'en', tune);
  await tick();
  expect(desk.unfinished).toBe('job A');
  // Job B was waiting in the queue: starting it must not lose the offer to go on with A.
  await desk.start('job B', 'en', tune);
  expect(desk.unfinished).toBe('job A');
  await tick();
  expect(desk.unfinished).toBe('job A');
  // Going on with A, and finishing it, leaves nothing to offer.
  await desk.start('job A', 'en', tune, 'go on');
  expect(desk.unfinished).toBeNull();
  await tick();
  expect(desk.unfinished).toBeNull();
});

test('without a queue, a failed job is offered and then finished', async () => {
  const desk = deskWith([
    [{ kind: 'failed', text: 'broke' }],
    [{ kind: 'done', text: 'done', files: [] }],
  ]);
  await desk.start('job A', 'en', tune);
  await tick();
  expect(desk.unfinished).toBe('job A');
  await desk.start('job A', 'en', tune, 'go on');
  await tick();
  expect(desk.unfinished).toBeNull();
});

test('the newest failure replaces the offer, and stopping another job keeps it', async () => {
  const desk = deskWith([
    [{ kind: 'failed', text: 'broke' }],
    [{ kind: 'stopped' }],
    [{ kind: 'failed', text: 'broke too' }],
  ]);
  await desk.start('job A', 'en', tune);
  await tick();
  await desk.start('job B', 'en', tune);
  await tick();
  expect(desk.unfinished).toBe('job A');
  await desk.start('job C', 'en', tune);
  await tick();
  expect(desk.unfinished).toBe('job C');
});

test('stopping the resumed job ends the offer', async () => {
  const desk = deskWith([
    [{ kind: 'failed', text: 'broke' }],
    [{ kind: 'stopped' }],
  ]);
  await desk.start('job A', 'en', tune);
  await tick();
  await desk.start('job A', 'en', tune, 'go on');
  await tick();
  expect(desk.unfinished).toBeNull();
});

test('words for a job that has just ended do not wake up an older one that failed', async () => {
  const desk = deskWith([[{ kind: 'failed', text: 'broke' }], [{ kind: 'done', text: 'done', files: [] }], [{ kind: 'failed', text: 'broke too' }]]);
  await desk.start('job A', 'en', tune);
  await tick();
  await desk.start('job B', 'en', tune);
  const working = desk.job;
  await tick();
  // You added something to B, and B ended while he was thinking about it.
  expect(desk.job).toBeNull();
  expect(desk.goesOn(working)).toBeNull();
  // Said when nothing was running, the same words are a yes to his offer.
  expect(desk.goesOn(null)).toBe('job A');
  // When the job you spoke about failed meanwhile, he goes on with exactly that one.
  await desk.start('job C', 'en', tune);
  const now = desk.job;
  await tick();
  expect(desk.goesOn(now)).toBe('job C');
});
