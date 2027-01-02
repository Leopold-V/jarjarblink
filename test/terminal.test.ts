import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { fair, fromBrowser, readAnswer } from '../server/terminal.ts';

const answer = (head: object, ...files: string[]) => Buffer.from(`${JSON.stringify({ code: 0, ended: null, text: 'hi', files: [], left: [], ...head })}\n${files.join('')}`);
test('only plain file names come out of his terminal', () => {
  for (const name of ['report.pdf', 'Résumé 2027.csv', 'a', 'x (1).txt']) expect(fair(name), name).toBe(true);
  for (const name of ['', '.bashrc', '../a', 'a/b', 'a\\b', 'C:x', 'a\nb', 'run.desktop', 'RUN.Desktop', 'run.desktop ', 'x.', ' a', 'a\u202egpj.exe', 5, null, 'a'.repeat(200)]) expect(fair(name), String(name)).toBe(false);
});
test('his answer counts only in exactly the right form', () => {
  const a = readAnswer(answer({ files: [{ name: 'a.txt', size: 2 }, { name: '../b', size: 3 }, { name: 'c.txt', size: 1 }] }, 'AA', 'BBB', 'C'))!;
  expect(a.files.map((f) => [f.name, f.data.toString()])).toEqual([['a.txt', 'AA'], ['c.txt', 'C']]);
  for (const bad of [Buffer.from(''), Buffer.from('{}\n'), Buffer.from('{"code":0}'), answer({ files: [{ name: 'a', size: 9 }] }, 'A'), answer({ files: [{ name: 'a', size: -1 }] }), answer({ files: [{ name: 'a', size: 1.5 }] }, 'AA'), answer({ text: 5 }), answer({ files: Array(21).fill({ name: 'a', size: 0 }) })]) expect(readAnswer(bad)).toBeNull();
});
test('what his browser keeps never goes to his terminal', () => {
  const lite = (t: string) => Buffer.from(`SQLite format 3\0${t}`);
  expect(fromBrowser(lite('CREATE TABLE moz_cookies'))).toBe(true);
  expect(fromBrowser(lite('CREATE TABLE nssPrivate'))).toBe(true);
  expect(fromBrowser(Buffer.from('mozLz40\0abc'))).toBe(true);
  expect(fromBrowser(Buffer.from('{"logins":[{"encryptedPassword":"x"}]}'))).toBe(true);
  expect(fromBrowser(lite('CREATE TABLE sales'))).toBe(false);
  expect(fromBrowser(Buffer.from('name,price\na,2'))).toBe(false);
});
test('his terminal has no way in to anything of yours', () => {
  const code = readFileSync('server/terminal.ts', 'utf8'), made = code.slice(code.indexOf("['run', '-d'"), code.indexOf('const fence'));
  for (const must of ['--cap-drop=ALL', 'no-new-privileges', '--read-only', "'--network', NAME"]) expect(made).toContain(must);
  for (const never of ['buddy-home', 'docker.sock', "'-p'", '--privileged', '--cap-add']) expect(made).not.toContain(never);
  expect(made.match(/'-v'/g)).toHaveLength(1);
  // His time zone, and no key
  expect(made.match(/'-e', [^,]+/g)).toEqual(["'-e', `TZ=${Intl.DateTimeFormat().resolvedOptions().timeZone}`"]);
});
