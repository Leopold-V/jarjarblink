import { expect, test } from 'vitest';
import { Motion } from '../desktop/motion.ts';

const far = { left: -1e6, right: 1e6, top: -1e6, bottom: 1e6 };

test('he moves evenly although the hand is seen irregularly', () => {
  const m = new Motion();
  m.take(0, 0);
  // A hand moving at 1 pixel per ms, reported at uneven moments, as when the computer is busy
  const news = [0, 33, 100, 133, 210, 243, 276, 360, 393, 450, 500, 533, 600];
  let last = 0, seen = 0;
  const steps: number[] = [];
  for (let t = 0; t < 600; t += 8) {
    if (news[seen] !== undefined && t >= news[seen]!) { m.pull(news[seen]! - (news[seen - 1] ?? 0), 0); seen++; }
    const { x } = m.step(8, far);
    if (t > 200) steps.push(x - last);
    last = x;
  }
  expect(Math.min(...steps)).toBeGreaterThan(2);
  expect(Math.max(...steps)).toBeLessThan(15);
});
test('he arrives where the hand is, without going past it', () => {
  const m = new Motion();
  m.take(0, 0);
  m.pull(300, 0);
  let most = 0, x = 0;
  for (let t = 0; t < 800; t += 16) most = Math.max(most, (x = m.step(16, far).x));
  expect(x).toBeCloseTo(300, 0);
  expect(most).toBeLessThan(301);
});
test('thrown, he bounces off the edge, comes back and lands', () => {
  const m = new Motion(), box = { ...far, right: 500 };
  m.toss(0, 0, 3, 0);
  let hits = 0, landed = false, x = 0;
  for (let t = 0; t < 6000 && !landed; t += 8) { const s = m.step(8, box); hits += Number(s.hitX); landed = s.landed; x = s.x; expect(s.x).toBeLessThanOrEqual(500); }
  expect([hits, landed, m.mode]).toEqual([1, true, 'still']);
  expect(x).toBeLessThan(300);
});
test('at the edge he does not stick to it', () => {
  const m = new Motion(), box = { ...far, right: 100 };
  m.take(0, 0);
  m.pull(5000, 0);
  for (let i = 0; i < 80; i++) m.step(8, box);
  m.pull(-50, 0);
  for (let i = 0; i < 80; i++) m.step(8, box);
  expect(m.x).toBeCloseTo(50, 0);
});
