import { expect, test } from 'vitest';
import { Aim } from '../desktop/aim.ts';
import { buildPrompt, isChatRequest } from '../server/prompt.ts';
import type { ChatRequest } from '../server/types.ts';
import { pointsAt } from '../src/point.ts';

/** Moves the mouse: [x, y, how long it stays there in ms, on him] */
function moved(...stays: [number, number, number, boolean?][]) {
  const aim = new Aim();
  let t = 0;
  for (const [x, y, ms, him] of stays) for (const end = t + ms; t < end; t += 100) aim.see(x + (t % 200 ? 2 : 0), y, !!him, t);
  return { aim, end: t };
}
test('what counts is where the mouse rested while you talked, not where it went after', () => {
  const { aim, end } = moved([10, 10, 3000], [500, 300, 1500], [900, 700, 400]);
  expect(aim.rested(end - 1900, end)).toMatchObject({ y: 300 });
  // Said later, when the mouse is somewhere else
  expect(aim.rested(end - 300, end)).toMatchObject({ y: 700 });
});
test('a mouse that lies still for a long time still points, and one on him does not', () => {
  const { aim } = moved([500, 300, 1000]);
  expect(aim.rested(9000, 11_000)).toMatchObject({ y: 300 });
  const { aim: on, end } = moved([500, 300, 2000], [80, 80, 3000, true]);
  expect(on.rested(end - 2000, end)).toBeNull();
  expect(on.rested(0, end)).toMatchObject({ y: 300 });
  expect(new Aim().rested(0, 1000)).toBeNull();
  // Typing: he points for a moment, then goes to him and writes.
  const { aim: typed, end: t } = moved([900, 900, 9000], [500, 300, 900], [80, 80, 5000, true]);
  expect(typed.rested(0, t, true)).toMatchObject({ y: 300 });
});
test('a mouse that only passes by points at nothing', () => {
  const aim = new Aim();
  for (let t = 0; t < 1000; t += 100) aim.see(t, t, false, t);
  expect(aim.rested(0, 1000)).toBeNull();
});
test('he understands when you point at something', () => {
  for (const yes of ["What's this?", 'what is that button', 'Why is this red?', 'explain this to me', 'And this one?', 'What does this do', 'can you translate this', "C'est quoi ça ?", 'c’est quoi ce bouton', 'Ça veut dire quoi ça ?', 'pourquoi c\'est rouge ici', 'explique-moi cette ligne', 'à quoi sert ce truc', 'Et celui-là ?', 'pourquoi c’est rouge ?']) expect([yes, pointsAt(yes)]).toEqual([yes, true]);
  for (const no of ['Hello', 'how is the weather this evening', "that's all", 'Comment ça va ?', 'ça va', 'Rappelle-moi ce soir', "c'est bon", 'What time is it?', 'Fais-moi un PDF', 'thanks', 'qui est le président ?', 'raconte une blague']) expect([no, pointsAt(no)]).toEqual([no, false]);
});
test('the AI is told where your mouse is, and only then', () => {
  const r: ChatRequest = { language: 'en', turns: [{ role: 'user', text: "What's this?" }], files: [], images: [{ label: 'screen', dataUrl: 'data:image/jpeg;base64,AA' }, { label: 'pointed', dataUrl: 'data:image/jpeg;base64,BB' }], senses: { camera: false, screen: false }, noticed: [], computer: null, canShow: true, pointing: { x: .512, y: .34 } };
  expect(isChatRequest(r)).toBe(true);
  expect(isChatRequest({ ...r, pointing: { x: 3, y: .2 } })).toBe(false);
  const { system } = buildPrompt(r, 'B');
  expect(system).toContain('512, 340');
  expect(system).toContain('ring');
  expect(buildPrompt({ ...r, pointing: undefined, images: [r.images[0]!] }, 'B').system).not.toContain('pink ring');
});
