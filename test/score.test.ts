import { expect, test } from 'vitest';
import { near, onTarget, type Place } from '../scripts/score.ts';

const p: Place = { name: 'x', what: 'x', box: [.5, .5, .1, .02], part: [.4, .4, .4, .4] };
test('measures how far off he points', () => {
  expect(onTarget({ x: .25, y: .25, width: .25, height: .05 }, p)).toEqual({ ok: true, detail: '0 px right, 0 px down' });
  expect(onTarget({ x: .25, y: .35, width: .25, height: .05 }, p)).toEqual({ ok: false, detail: '0 px right, 43 px down' });
  expect(onTarget({ x: 0, y: 0, width: 1, height: .55 }, p)).toMatchObject({ ok: false });
  expect(onTarget(null, p).ok).toBe(false);
  expect([near({ x: .6, y: .45 }, p), near({ x: .8, y: .5 }, p)]).toEqual([true, false]);
});
