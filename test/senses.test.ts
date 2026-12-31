import { expect, test } from 'vitest';
import { kindOf } from '../src/files.ts';
import { Grab, HeldSign, Manners, Presence, Showing, Swing } from '../src/presence.ts';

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
  expect(run(p, true, 400_000, 402_000)).toEqual(['returned']);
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
  const swing = (amp: number) => { const w = new Swing(0.08, 2, 1500); let n = 0; for (let t = 0; t < 2400; t += 120) if (w.update(Math.sin(t / 130) * amp, t)) n++; return n; };
  expect(swing(0.3)).toBe(1);
  expect(swing(0.03)).toBe(0);
  const once = new Swing(0.08, 2, 1500);
  expect([-0.6, -0.3, 0, 0.3, 0.6].some((x, i) => once.update(x, i * 120))).toBe(false);
});
test('slowly moving your head is not a nod', () => {
  const nod = new Swing(0.035, 2, 1500);
  let n = 0;
  for (let t = 0; t < 8000; t += 120) if (nod.update(0.5 + Math.sin(t / 2500) * 0.05, t)) n++;
  expect(n).toBe(0);
});
test('looks at an object held still, not at a hand sign or a passing hand', () => {
  const hold = (sign: string, size: number, speed: number) => { const s = new Showing(); let n = 0; for (let t = 0; t < 3000; t += 120) if (s.update({ x: t * speed, y: 0, size }, sign, t + 30_000)) n++; return n; };
  expect(hold('', 0.4, 0)).toBe(1);
  expect(hold('Open_Palm', 0.4, 0)).toBe(0);
  expect(hold('', 0.1, 0)).toBe(0);
  expect(hold('', 0.4, 0.001)).toBe(0);
});
test('still recognises a wave when the hand is lost in some pictures', () => {
  const w = new Swing(0.08, 2, 1500);
  let n = 0;
  for (let t = 0, i = 0; t < 2400; t += 66, i++) if (w.update(i % 3 ? null : Math.sin(t / 150) * 0.35, t)) n++;
  expect(n).toBeGreaterThan(0);
});
test('talks about a gesture, but not again and again', () => {
  const m = new Manners(7000, 25_000);
  expect(m.mayTalk('wave', 0)).toBe(true);
  expect(m.mayTalk('up', 3000)).toBe(false);
  expect(m.mayTalk('up', 8000)).toBe(true);
  expect(m.mayTalk('wave', 16_000)).toBe(false);
  expect(m.mayTalk('wave', 26_000)).toBe(true);
});

test('a fist grabs him, blur does not drop him, an open hand lets go', () => {
  const g = new Grab(), at = (x: number) => ({ x, y: 0 });
  expect(g.update(at(0), 'Closed_Fist', 0).event).toBeNull();
  expect(g.update(at(0), 'Closed_Fist', 250).event).toBe('grab');
  expect(g.update(at(.05), 'Closed_Fist', 320).event).toBeNull();
  expect(g.update(at(.2), 'Closed_Fist', 390)).toMatchObject({ event: 'move' });
  expect(g.update(null, '', 500).event).toBeNull();
  expect(g.update(at(.5), '', 600).event).toBe('move');
  expect(g.update(at(.5), 'Open_Palm', 700).event).toBe('release');
  expect(g.carried).toBe(true);
});
test('a fist held still is only a fist bump, and a lost hand lets go', () => {
  const g = new Grab(), h = { x: 0, y: 0 };
  g.update(h, 'Closed_Fist', 0); g.update(h, 'Closed_Fist', 300);
  expect(g.update(null, '', 700).event).toBeNull();
  expect(g.update(null, '', 1000).event).toBe('release');
  expect(g.carried).toBe(false);
});
