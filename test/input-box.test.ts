import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { expect, test } from 'vitest';

// The input box grows through CSS alone (field-sizing: content in
// src/style.css), so only a real layout engine can prove it still grows.
// test/input-box/main.mjs measures it in a hidden Electron window, using
// the Electron that is already a dev dependency. No network, no key.
type Measured = { height: number; maxHeight: number; scrollHeight: number; clientHeight: number };
type Result = { one: Measured; three: Measured; six: Measured; twenty: Measured; scrolled: number; cleared: Measured };

test('the input box grows with the text, then scrolls', async () => {
  const electron = createRequire(import.meta.url)('electron') as string;
  if (!existsSync(electron)) throw new Error(`Electron binary missing at ${electron}; run npm install so the input box can be measured`);
  // Where the checks run there may be no display (CI): Chromium's headless
  // ozone platform needs none, and its sandbox cannot start there either.
  const headless = process.platform === 'linux' && !process.env.DISPLAY;
  const flags = headless ? ['--ozone-platform=headless', '--disable-gpu', '--no-sandbox'] : [];
  const { stdout } = await promisify(execFile)(electron, [...flags, join(import.meta.dirname, 'input-box', 'main.mjs')], { timeout: 45_000 });
  const line = stdout.split('\n').find((l) => l.startsWith('INPUT-BOX '));
  if (!line) throw new Error(`no measurement in Electron output:\n${stdout}`);
  const { one, three, six, twenty, scrolled, cleared } = JSON.parse(line.slice('INPUT-BOX '.length)) as Result;

  expect(one.height).toBeGreaterThanOrEqual(48);
  expect(three.height).toBeGreaterThan(one.height);
  expect(six.height).toBeGreaterThan(three.height);
  expect(twenty.height).toBeLessThanOrEqual(twenty.maxHeight + 0.5); // half a pixel of rounding
  expect(twenty.scrollHeight).toBeGreaterThan(twenty.clientHeight);
  expect(scrolled).toBeGreaterThan(0);
  expect(Math.abs(cleared.height - one.height)).toBeLessThanOrEqual(1);
}, 60_000);
