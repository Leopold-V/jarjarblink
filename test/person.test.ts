import { expect, test } from 'vitest';
import { buildGlance, isGlanceRequest, type GlanceRequest } from '../server/glance.ts';
import type { Sight } from '../src/eyes.ts';
import { belongs, Facts, Hands, Lips, Posture, Smile } from '../src/person.ts';
import { HeldSign } from '../src/presence.ts';
import { handsIn, Watcher } from '../src/watch.ts';
import { rng } from './hands.ts';
import { After, Before, CASUAL, FACE, looks, MEANT, picture, play } from './person.ts';

/** What he does in a simulated minute, on average, at 5, 8 and 15 pictures a second */
function perMinute(scene: (typeof CASUAL)[string], who: () => Before | After) {
  const all = [5, 8, 15].flatMap((fps) => Array.from({ length: 20 }, (_, i) => play(scene, who(), i * 77 + fps, fps)));
  // Looking at a hand for a moment is no false alarm. Everything else is.
  return all.flat().filter((e) => e !== 'look').length / all.length;
}
test('busy hands are not for him: typing, chin, cup, scratching, and talking', () => {
  for (const name of ['typing', 'talking with the hands', 'hand at the chin', 'drinking from a cup', 'scratching, hair, glasses']) {
    expect(perMinute(CASUAL[name]!, () => new Before()), name).toBeGreaterThan(3);
    expect(perMinute(CASUAL[name]!, () => new After()), name).toBeLessThan(.1);
  }
});
test('the hard cases stay rare: a pen beside the face, and talking hands he can not hear', () => {
  for (const name of ['pen in the hand', 'the same, unheard']) expect(perMinute(CASUAL[name]!, () => new After(false)), name).toBeLessThan(.8);
});
test('what is meant for him still works, also at 5 pictures a second', () => {
  for (const [name, { want, is }] of Object.entries(MEANT)) for (const fps of [5, 8, 15]) {
    let ok = 0;
    for (let i = 0; i < 60; i++) if (play(is, new After(), i * 91 + fps, fps, 4500).includes(want)) ok++;
    expect(ok / 60, `${name} at ${fps}`).toBeGreaterThan(.75);
  }
});
const hand = (sign: string, x = .55, y = .1, size = .25): Extract<Sight, { kind: 'hand' }> => ({ kind: 'hand', hand: { x, y, size }, sign, fingers: sign === 'Open_Palm' ? 4 : 0, score: .8, up: true });
test('a raised hand stops him quickly, even while you talk', () => {
  for (const talking of [false, true]) {
    const h = new Hands();
    let at = 0;
    for (let t = 1000; t < 3000 && !at; t += 150) if (h.update(hand('Open_Palm'), FACE, t, { speaking: true, talking }).sign) at = t;
    expect(at - 1000).toBeGreaterThan(0);
    expect(at - 1000).toBeLessThanOrEqual(500);
  }
});
test('a sign that has counted counts again only after it was let go, even if it moves', () => {
  const h = new HeldSign();
  let n = 0;
  for (let t = 0; t < 4000; t += 120) if (h.update(t % 1200 ? 'Thumb_Up' : '', t, 500, { x: t / 5000, y: 0 })) n++;
  expect(n).toBe(1);
});

/** A mouth at 7 pictures a second, with jitter. Returns when a smile was noticed. */
function smiling(mouth: (t: number) => number, { facing = true, talking = (_: number): boolean => false, ms = 20_000, seed = 3 } = {}) {
  const s = new Smile(), r = rng(seed), at: number[] = [];
  for (let t = 0; t < ms; t += 143) if (s.update(Math.max(0, Math.min(1, mouth(t) + (r() - .5) * .08)), facing, talking(t), t)) at.push(t);
  return at;
}
test('a smile that is held is noticed once, within about a second', () => {
  const at = smiling((t) => (t > 8000 && t < 11_000 ? .7 : .03));
  expect(at.length).toBe(1);
  expect(at[0]! - 8000).toBeLessThan(1300);
});
test('no smile: a twitch, a face that always looks like it, a smile while talking, one to the side, and jitter', () => {
  expect(smiling((t) => (t > 8000 && t < 8450 ? .7 : .03))).toEqual([]);
  expect(smiling(() => .45, { ms: 120_000 })).toEqual([]);
  expect(smiling((t) => (t > 8000 && t < 11_000 ? .7 : .03), { talking: (t) => t > 7000 && t < 11_500 })).toEqual([]);
  expect(smiling((t) => (t > 8000 && t < 11_000 ? .7 : .03), { facing: false })).toEqual([]);
  for (let seed = 1; seed < 20; seed++) expect(smiling((t) => .1 + .06 * Math.sin(t / 900), { seed, ms: 60_000 })).toEqual([]);
});
test('somebody whose face at rest looks like a smile can still smile, and so can somebody who smiled at the start', () => {
  expect(smiling((t) => (t > 9000 && t < 12_000 ? .9 : .45)).length).toBe(1);
  expect(smiling((t) => (t < 4000 || t > 20_000 ? .7 : .03), { ms: 23_000 }).length).toBe(1);
});

const seen = (o: Partial<{ x: number; y: number; facing: boolean; up: number; side: number }> = {}) => ({ x: o.x ?? 0, y: o.y ?? 0, facing: o.facing ?? true, turn: .5, pitch: .5, tilt: 0, size: .17, looks: { smile: 0, jaw: 0, up: o.up ?? 0, side: o.side ?? 0 } });
/** Plays a posture after 5 s of sitting normally. Returns when he began to hold back, and the state at the end. */
function sitting(what: (t: number) => { face: ReturnType<typeof seen>; hand?: boolean; busy?: boolean }, ms: number) {
  const p = new Posture(), r = rng(5);
  let from: number | null = null;
  for (let t = 0; t < 5000 + ms; t += 143) {
    const w = t < 5000 ? { face: seen() } : what(t - 5000);
    p.update({ ...w.face, x: w.face.x + (r() - .5) * .02 }, !!w.hand, !!w.busy, t);
    if (p.holds) from ??= t - 5000;
  }
  return { from, state: p.state, holds: p.holds };
}
test('looking up or aside for a while, or a hand at the chin, makes him hold back', () => {
  for (const w of [{ face: seen({ up: .5 }) }, { face: seen({ side: -.5 }) }, { face: seen(), hand: true }]) {
    const s = sitting(() => w, 6000);
    expect(s.state).toBe('quiet');
    expect(s.from).toBeGreaterThan(2000);
    expect(s.from).toBeLessThan(3500);
  }
});
test('a glance away, reading, typing with a hand at the face, and moving about are no such posture', () => {
  expect(sitting((t) => ({ face: seen({ up: t < 900 ? .5 : 0 }) }), 6000).from).toBeNull();
  expect(sitting((t) => ({ face: seen({ side: .15 * Math.sin(t / 400) }) }), 20_000).from).toBeNull();
  expect(sitting(() => ({ face: seen(), hand: true, busy: true }), 6000).from).toBeNull();
  expect(sitting((t) => ({ face: seen({ up: .5, x: .2 * Math.sin(t / 300) }) }), 6000).from).toBeNull();
});
test('turned to somebody else he holds back, and a second screen does not silence him for good', () => {
  expect(sitting(() => ({ face: seen({ facing: false }) }), 4000)).toMatchObject({ state: 'turned', holds: true });
  expect(sitting(() => ({ face: seen({ facing: false }) }), 70_000).holds).toBe(false);
});
test('moving lips are talking, a smile or an open mouth is not', () => {
  const lips = (jaw: (t: number) => number) => { const l = new Lips(); let n = 0; for (let t = 0; t < 4000; t += 143) if (l.update(jaw(t), t)) n++; return n; };
  expect(lips((t) => .15 + .13 * Math.sin(t / 110))).toBeGreaterThan(15);
  expect(lips(() => .3)).toBe(0);
});

test('a smile belongs to his words, to the screen, or to nobody', () => {
  const a = { facing: true, talking: false, silent: 2000, screen: true };
  expect(belongs(a)).toBe('him');
  expect(belongs({ ...a, silent: 60_000 })).toBe('screen');
  expect(belongs({ ...a, silent: 60_000, screen: false })).toBe('him');
  expect(belongs({ ...a, talking: true })).toBe('nobody');
  expect(belongs({ ...a, facing: false })).toBe('nobody');
});
test('facts are only told while they are fresh', () => {
  const f = new Facts();
  f.add('they smiled just after your last words', 1000);
  expect(f.recent(4000)).toEqual(['3 s ago: they smiled just after your last words']);
  expect(f.recent(14_000)).toEqual([]);
});
test('a look carries plain facts and never more than two pictures', () => {
  const r: GlanceRequest = { language: 'en', source: 'screen', now: 'data:image/jpeg;base64,NOW', before: null, also: 'data:image/jpeg;base64,YOU', noticed: [], turns: [], sinceSpoke: 40, seen: ['2 s ago: they smiled, facing their screen, long after your last words'] };
  expect(isGlanceRequest(r)).toBe(true);
  expect(isGlanceRequest({ ...r, before: r.now })).toBe(false);
  expect(isGlanceRequest({ ...r, source: 'camera' })).toBe(false);
  const p = buildGlance(r, 'B');
  expect(p.images.map((i) => i.base64)).toEqual(['YOU', 'NOW']);
  expect(p.message).toContain('they smiled, facing their screen');
  expect(p.system).toContain('tiredness or feelings');
});

const camera = () => new Watcher(5000, 7, 1500);
test('hands alone never make him look', () => {
  for (const [name, scene] of Object.entries(CASUAL)) {
    let n = 0;
    for (let i = 0; i < 4; i++) n += looks(camera(), scene, i * 31 + 5, handsIn, true);
    expect(n / 4, name).toBeLessThanOrEqual(.5);
  }
  // A lot to work out, for a slow computer
}, 60_000);
test('he still looks when something new stays on your desk, once the hand is gone', () => {
  const w = camera(), r = rng(9), at: number[] = [];
  for (let t = 0; t < 30_000; t += 300) {
    const h = t > 12_000 && t < 14_000 ? { x: .6, y: .6, size: .25 } : null;
    if (w.update(picture(r, h, t > 13_000), t, handsIn(h ? [h] : []))) { w.looked(t); w.result(true); at.push(t); }
  }
  expect(at.length).toBe(2);
  expect(at[1]).toBeGreaterThan(14_000);
  expect(at[1]).toBeLessThan(17_000);
});
test('a reason to look never brings more looks than the shortest time between two allows', () => {
  const w = camera(), at: number[] = [], flat = new Uint8Array(100).fill(90);
  for (let t = 0; t < 60_000; t += 300) { w.ask(); if (w.update(flat, t)) { w.looked(t); at.push(t); } }
  for (let i = 1; i < at.length; i++) expect(at[i]! - at[i - 1]!).toBeGreaterThanOrEqual(5000);
});
