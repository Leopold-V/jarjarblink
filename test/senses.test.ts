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

const at = (x: number, y = 0) => ({ x, y });
/** Closes a fist and moves it, one picture every 33 ms */
function carrying(g: Grab, speed = .02) {
  let t = 0, x = 0;
  for (; t < 240; t += 33) g.update(at(0), 'Closed_Fist', t, 0);
  for (let i = 0; i < 8; i++, t += 33) g.update(at((x += speed)), 'Closed_Fist', t, 0);
  return { t, x };
}
test('he stays in the hand when the fist is not recognised for a long time', () => {
  const g = new Grab();
  let { t, x } = carrying(g);
  for (let i = 0; i < 60; i++, t += 33) expect(g.update(at((x += .01)), '', t, i % 7 === 0 ? 2 : 1).event).toBe('move');
  for (let i = 0; i < 14; i++, t += 33) expect(g.update(null, '', t, 0).event).not.toBe('release');
  expect(g.update(at(x + .1), '', t, 0).event).toBe('move');
});
test('an open hand lets go, and one doubtful picture does not', () => {
  const g = new Grab(), { t, x } = carrying(g);
  expect(g.update(at(x), '', t, 4).event).toBe('move');
  expect(g.update(at(x), '', t + 33, 1).event).toBe('move');
  g.update(at(x), 'Open_Palm', t + 66, 4);
  expect(g.update(at(x), 'Open_Palm', t + 120, 4).event).toBe('release');
});
test('a throw keeps the speed the hand had before it opened', () => {
  const g = new Grab();
  let { t, x } = carrying(g, .12);
  // The hand brakes while it opens.
  g.update(at((x += .03)), '', t, 1); t += 33;
  g.update(at((x += .01)), '', t, 2); t += 33;
  const r = g.update(at((x += .01)), '', t, 2);
  expect(r.event).toBe('release');
  expect(r.vx * 33).toBeCloseTo(.12, 2);
  const slow = new Grab(), s = carrying(slow, .012);
  slow.update(at(s.x), 'Open_Palm', s.t, 4);
  expect(slow.update(at(s.x), 'Open_Palm', s.t + 60, 4).vx * 33).toBeLessThan(.02);
});
test('one blurred picture in full swing does not make him fly away', () => {
  const g = new Grab();
  let { t, x } = carrying(g, .12);
  expect(g.update(at((x += .1)), '', t, 3).event).toBe('move');
  expect(g.update(at((x += .1)), '', t + 33, 0).event).toBe('move');
  expect(g.holding).toBe(true);
});
test('swung out of the picture is a throw', () => {
  const g = new Grab(), { t } = carrying(g, .12);
  expect(g.update(null, '', t + 100, 0).event).toBe('move');
  expect(g.update(null, '', t + 260, 0)).toMatchObject({ event: 'release' });
});
test('lost in the middle he goes on for a moment, waits, and catches up without a jump', () => {
  const g = new Grab();
  let t = 0, x = -.5, moved = 0;
  for (; t < 240; t += 33) g.update(at(x), 'Closed_Fist', t, 0);
  for (let i = 0; i < 4; i++, t += 33) moved += g.update(at((x += .1)), '', t, 0).dx;
  const steps: number[] = [];
  for (let i = 0; i < 5; i++, t += 33) { x += .1; const s = g.update(null, '', t, 0); steps.push(s.dx); moved += s.dx; }
  expect(steps[0]).toBeGreaterThan(.05);
  expect(steps.every((s, i) => i === 0 || s <= steps[i - 1]!)).toBe(true);
  const back = g.update(at((x += .1)), '', t, 0);
  moved += back.dx;
  expect(back.event).toBe('move');
  expect(moved).toBeCloseTo(x + .5, 5);
  const calm = new Grab(), c = carrying(calm, .012);
  calm.update(null, '', c.t + 600, 0);
  expect(calm.holding).toBe(true);
  expect(calm.update(null, '', c.t + 1200, 0)).toMatchObject({ event: 'release', vx: 0 });
});
test('a fist held still is only a fist bump, and a thumb does not grab him', () => {
  const g = new Grab();
  for (let t = 0; t < 600; t += 33) g.update(at(0), 'Closed_Fist', t, 0);
  g.update(at(0), 'Open_Palm', 600, 4); g.update(at(0), 'Open_Palm', 660, 4);
  expect([g.holding, g.carried]).toEqual([false, false]);
  const thumb = new Grab();
  for (let t = 0; t < 900; t += 33) expect(thumb.update(at(0), 'Thumb_Up', t, 0).event).toBeNull();
});
