import { expect, test } from 'vitest';
import { judge } from '../src/cut.ts';
import { FEEL } from '../src/settings.ts';
import { carry, toss } from './hands.ts';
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
  const h = new HeldSign(), hold = (sign: string, from: number, to: number) => { const out = []; for (let t = from; t < to; t += 100) { const e = h.update(sign, t); if (e) out.push(e); } return out; };
  expect(hold('Open_Palm', 0, 400)).toEqual([]);
  expect(hold('Open_Palm', 400, 2000)).toEqual(['Open_Palm']);
  hold('', 2000, 2600);
  expect(hold('Open_Palm', 2600, 3600)).toEqual(['Open_Palm']);
  // One picture is never enough, however long ago the last one was.
  const once = new HeldSign();
  expect([once.update('Thumb_Up', 0), once.update('Thumb_Up', 5000), once.update('', 5100)]).toEqual([null, null, null]);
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
/** The hand stays open for a while. Returns what happened and when. */
function opening(g: Grab, x: number, t: number, before = 0) {
  for (let i = 0; i < 12; i++, t += 33) { const e = g.update(at(x), i < before ? '' : 'Open_Palm', t, i < before ? 2 : 4); if (e.event === 'release') return { ...e, pictures: i + 1 }; }
  return null;
}
test('an open hand lets go quickly, and one doubtful picture does not', () => {
  const g = new Grab(), { t, x } = carrying(g);
  expect(g.update(at(x), '', t, 4).event).toBe('move');
  expect(g.update(at(x), '', t + 33, 1).event).toBe('move');
  expect(opening(g, x, t + 66)!.pictures).toBeLessThanOrEqual(3);
});
test('a throw keeps the speed the hand had before it opened', () => {
  const fast = new Grab(), f = carrying(fast, .12);
  expect(opening(fast, f.x + .04, f.t, 3)!.vx * 33).toBeGreaterThan(.1);
  const slow = new Grab(), s = carrying(slow, .012);
  expect(opening(slow, s.x, s.t)!.vx * 33).toBeLessThan(.02);
});
test('with a camera that is often wrong, fast moves are no throws, and throws are', () => {
  let mistakes = 0, throws = 0, n = 0;
  for (const fps of [15, 30, 60]) for (let seed = 0; seed < 60; seed++) {
    n++;
    if (carry(new Grab(), seed * 77 + fps, fps, .5 + (seed % 3) * .5) !== null) mistakes++;
    const r = toss(new Grab(), seed * 91 + fps, fps, 300 + (seed % 3) * 150);
    if (r && r.late >= 0 && r.speed * 1536 * 1.3 > FEEL.byHand[2]!) throws++;
  }
  expect(mistakes / n).toBeLessThan(.03);
  expect(throws / n).toBeGreaterThan(.95);
});
test('one blurred picture in full swing does not make him fly away', () => {
  const g = new Grab();
  let { t, x } = carrying(g, .12);
  expect(g.update(at((x += .1)), '', t, 3).event).toBe('move');
  expect(g.update(at((x += .1)), '', t + 33, 0).event).toBe('move');
  expect(g.holding).toBe(true);
});
test('swung out of the picture is a throw', () => {
  const g = new Grab();
  let t = 0, x = 0;
  for (; t < 240; t += 33) g.update(at(0), 'Closed_Fist', t, 0);
  for (let i = 0; i < 8; i++, t += 33) g.update(at((x += .115)), '', t, 0);
  let thrown = null;
  for (let i = 0; i < 20 && !thrown; i++, t += 33) { const e = g.update(null, '', t, 0); if (e.event === 'release') thrown = e; }
  expect(thrown!.vx * 33).toBeCloseTo(.115, 2);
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
  opening(g, 0, 600);
  expect([g.holding, g.carried]).toEqual([false, false]);
  const thumb = new Grab();
  for (let t = 0; t < 900; t += 33) expect(thumb.update(at(0), 'Thumb_Up', t, 0).event).toBeNull();
});

test('your words cut him off, his own voice and small sounds do not', () => {
  const said = 'Le total est faux dans la troisième colonne, regarde la ligne du loyer.';
  expect(judge('Total est faux dans la troisième colonne', said, 'speaking')).toBe('echo');
  expect(judge('Non, je parle de la deuxième feuille', said, 'speaking')).toBe('talk');
  for (const s of ['Hmm.', "D'accord.", 'Ouais, ok.', '...']) expect(judge(s, said, 'speaking')).toBe('ignore');
  for (const s of ['Stop.', 'Attends !', 'Arrête, arrête.', 'Hold on.']) expect(judge(s, said, 'speaking')).toBe('stop');
  expect(judge('À temps.', said, 'speaking')).toBe('stop');
  expect(judge('Le deuxième.', 'Le premier ou le suivant ?', 'speaking')).toBe('talk');
  expect(judge('Stop the export and use the other file', said, 'speaking')).toBe('talk');
});
test('an answer to his question counts, also when it repeats his words', () => {
  expect(judge('Oui.', 'Je le corrige ?', 'speaking')).toBe('talk');
  expect(judge('Le premier.', 'Le premier ou le deuxième ?', 'after')).toBe('talk');
  expect(judge('le premier ou le deuxième', 'Le premier ou le deuxième ?', 'after')).toBe('echo');
});
test('while he thinks you can add something, but a cough changes nothing', () => {
  expect(judge('Et aussi pour Nantes', 'Je regarde Nantes et Cholet aussi pour toi', 'thinking')).toBe('talk');
  expect(judge('Hm.', '', 'thinking')).toBe('ignore');
});
