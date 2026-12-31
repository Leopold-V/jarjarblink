import { expect, test } from 'vitest';
import { Watcher } from '../src/watch.ts';

const flat = (v: number) => new Uint8Array(100).fill(v);
/** Counts the looks taken while `scene` gives the brightness at each moment. */
function run(w: Watcher, scene: (t: number) => number, from: number, to: number) {
  const at: number[] = [];
  for (let t = from; t < to; t += 300) if (w.update(flat(scene(t)), t)) { w.looked(t); w.result(false); at.push(t); }
  return at;
}
test('looks once at a quiet scene, then rarely', () => {
  expect(run(new Watcher(5000, 7), () => 100, 0, 50_000).length).toBe(1);
});
test('looks again soon after something changes', () => {
  const w = new Watcher(5000, 7);
  run(w, () => 100, 0, 20_000);
  const [first] = run(w, (t) => (t < 21_000 ? 100 : 160), 20_100, 30_000);
  expect(first).toBeGreaterThan(21_000);
  expect(first).toBeLessThan(22_500);
});
test('never looks more often than allowed, even if everything keeps moving', () => {
  const at = run(new Watcher(5000, 7), (t) => (t / 300) % 2 * 90 + 50, 0, 60_000);
  for (let i = 1; i < at.length; i++) expect(at[i]! - at[i - 1]!).toBeGreaterThanOrEqual(5000);
});
