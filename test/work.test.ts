import { expect, test } from 'vitest';
import { figure, reading, spark } from '../src/thread.ts';

test('at work he stays in his picture, his eyes go along the line, and the spark passes everywhere', () => {
  const seen = Array.from({ length: 10 }, () => 0);
  let right = 0, left = 0, last = reading(0);
  for (let t = 0; t < 30; t += .016) {
    const r = reading(t);
    expect(Math.abs(r)).toBeLessThanOrEqual(1.001);
    if (r > last + .001) right++; else if (r < last - .001) left++;
    last = r;
    for (let i = 0; i < 10; i++) {
      const s = spark(i / 9, t), p = figure('work', i / 9, t, 0, []);
      expect(s >= 0 && s <= 1 && p.every(Number.isFinite) && Math.hypot(p[0], p[1]) < .5).toBe(true);
      seen[i] = Math.max(seen[i]!, s);
    }
  }
  // Slowly to the right, quickly back
  expect(right).toBeGreaterThan(left * 1.5);
  expect(Math.min(...seen)).toBeGreaterThan(.9);
});
