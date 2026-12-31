import { expect, test } from 'vitest';
import { kindOf } from '../src/files.ts';
import { HeldSign, Presence, Wave } from '../src/presence.ts';

function run(p: Presence, face: boolean, from: number, to: number) {
  const events = [];
  for (let t = from; t <= to; t += 100) { const e = p.update(face, t); if (e) events.push(e); }
  return events;
}
test('greets once, and ignores a short glance away', () => {
  const p = new Presence();
  expect(run(p, true, 1000, 3000)).toEqual(['arrived']);
  expect(run(p, false, 3100, 6000)).toEqual([]);
  expect(run(p, true, 6100, 8000)).toEqual([]);
});
test('welcomes you back only after a real absence', () => {
  const p = new Presence();
  run(p, true, 0, 2000);
  expect(run(p, false, 2100, 12000)).toEqual(['left']);
  expect(run(p, true, 12100, 14000)).toEqual([]);
  expect(run(p, false, 14100, 24000)).toEqual(['left']);
  expect(run(p, true, 100_000, 102_000)).toEqual(['returned']);
});
test('a hand sign counts once per raise', () => {
  const h = new HeldSign();
  expect(h.update('Open_Palm', 0)).toBeNull();
  expect(h.update('Open_Palm', 400)).toBe('Open_Palm');
  expect(h.update('Open_Palm', 800)).toBeNull();
  h.update('', 900);
  h.update('Open_Palm', 1000);
  expect(h.update('Open_Palm', 1400)).toBe('Open_Palm');
});
test('sorts dropped files', () => {
  expect(kindOf({ name: 'a.csv', type: 'application/vnd.ms-excel', size: 10 })).toBe('text');
  expect(kindOf({ name: 'a.png', type: 'image/png', size: 10 })).toBe('image');
  expect(kindOf({ name: 'a.xlsx', type: '', size: 10 })).toBe('unsupported');
  expect(kindOf({ name: 'a.txt', type: 'text/plain', size: 9e6 })).toBe('too_big');
});
test('recognises a wave, but not a hand held still or moved once', () => {
  const swing = (amp: number) => { const w = new Wave(); let n = 0; for (let t = 0; t < 2000; t += 180) if (w.update(Math.sin(t / 130) * amp, t)) n++; return n; };
  expect(swing(0.25)).toBe(1);
  expect(swing(0.02)).toBe(0);
  const once = new Wave();
  expect([-0.6, -0.3, 0, 0.3, 0.6].some((x, i) => once.update(x, i * 180))).toBe(false);
});
