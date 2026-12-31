import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

test('programs on his computer receive plain clicks', () => {
  // A plain button bound to the "Frame" context is taken from every program. With a modifier (A-Left) it is fine.
  const frame = [...readFileSync('computer/openbox.xml', 'utf8').matchAll(/<context name="Frame">([\s\S]*?)<\/context>/g)].map((m) => m[1]).join('');
  expect(frame).not.toMatch(/button="(Left|Middle|Right)"/);
});
