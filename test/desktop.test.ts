import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { posixZone } from '../server/computer.ts';

test('programs on his computer receive plain clicks', () => {
  // A plain button bound to the "Frame" context is taken from every program. With a modifier (A-Left) it is fine.
  const frame = [...readFileSync('computer/openbox.xml', 'utf8').matchAll(/<context name="Frame">([\s\S]*?)<\/context>/g)].map((m) => m[1]).join('');
  expect(frame).not.toMatch(/button="(Left|Middle|Right)"/);
});

test('his clock shows your time', () => {
  expect([60, 0, -330, 345].map(posixZone)).toEqual(['LOC-1:00', 'LOC0:00', 'LOC5:30', 'LOC-5:45']);
});
