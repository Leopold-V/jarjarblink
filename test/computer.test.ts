import { cpSync, mkdtempSync, appendFileSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { imageTag, layOut } from '../server/computer.ts';

const temp = () => mkdtempSync(join(tmpdir(), 'jjb-'));
test('his computer is installed again only for what is really installed on it', () => {
  const folder = temp();
  cpSync('computer', folder, { recursive: true });
  const before = imageTag(folder);
  for (const f of ['control.py', 'browse.py', 'guard.py', 'user.js', 'start.sh']) appendFileSync(join(folder, f), '\n# new');
  // The same file, as Windows may have it
  writeFileSync(join(folder, 'look.py'), readFileSync(join(folder, 'look.py'), 'utf8').replaceAll('\n', '\r\n'));
  expect(imageTag(folder)).toBe(before);
  appendFileSync(join(folder, 'look.py'), '\n# new');
  expect(imageTag(folder)).not.toBe(before);
});
test('everything he runs is put in at each start, in a form Linux can run', () => {
  const folder = temp(), to = temp();
  cpSync('computer', folder, { recursive: true });
  writeFileSync(join(folder, 'start.sh'), '#!/bin/sh\r\necho hi\r\n');
  layOut(to, folder);
  const files = readdirSync(join(to, 'opt', 'buddy'));
  // Each file that the Dockerfile copies, or a changed one would be missed
  for (const line of readFileSync('computer/Dockerfile', 'utf8').matchAll(/^COPY (.+) \S+$/gm)) for (const f of line[1]!.split(' ')) if (f !== 'look.py' && f !== 'policies.json') expect(files).toContain(f);
  expect(readdirSync(join(to, 'etc', 'firefox', 'policies'))).toEqual(['policies.json']);
  expect(readFileSync(join(to, 'opt', 'buddy', 'start.sh'), 'utf8')).toBe('#!/bin/sh\necho hi\n');
  if (process.platform !== 'win32') expect(statSync(join(to, 'opt', 'buddy', 'start.sh')).mode & 0o111).toBeTruthy();
});
