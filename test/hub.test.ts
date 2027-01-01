import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

// The rules are written for the page, inside guard.py. They need nothing of it, so they run here as they are.
const source = /\nRULES = r"""\n([\s\S]*?)"""/.exec(readFileSync('computer/guard.py', 'utf8'))![1]!;
type Facts = { kind: string; label: string } & Record<string, unknown>;
const { hubHost, hubAsks, hubSettings, DOES, LINK } = new Function(`${source}; return { hubHost, hubAsks, hubSettings, DOES, LINK };`)() as
  { hubHost(h: string): boolean; hubAsks(f: Facts): boolean; hubSettings(p: string): boolean; DOES: RegExp; LINK: RegExp };
const button = (label: string, more: object = {}) => !!hubAsks({ kind: 'button', label, text: label, ...more });
const asks = (labels: string[], more = {}) => expect(labels.filter((l) => !button(l, more))).toEqual([]);
const free = (labels: string[], more = {}) => expect(labels.filter((l) => button(l, more))).toEqual([]);

test('only GitHub itself counts as GitHub', () => {
  for (const h of ['github.com', 'GitHub.com', 'gist.github.com', 'a.b.github.com', 'github.com.']) expect(hubHost(h)).toBe(true);
  for (const h of ['github.com.evil.example', 'evilgithub.com', 'github.com-x.fr', 'githubxcom', 'github.co', 'github.community', '', 'x/github.com', 'evil.example#.github.com', 'github.io']) expect(hubHost(h)).toBe(false);
});
test('everything that changes something on GitHub asks', () => {
  asks(['Merge', 'Merge pull request', 'Squash and merge', 'Rebase and merge', 'Confirm squash and merge', 'Commit changes', 'Push', 'Fork', 'Create fork', 'Star', 'Star o/r', 'Unstar', 'Watch', 'Unwatch', 'Close issue', 'Close pull request', 'Close as not planned', 'Close with comment', 'Reopen issue', 'Reopen', 'Comment', 'Reply', 'Create pull request', 'Draft pull request', 'Approve', 'Request changes', 'Submit review', 'Delete branch', 'Publish release', 'Run workflow', 'Re-run all jobs', 'Cancel workflow', 'Revert', 'Lock conversation']);
  asks(['Fusionner', 'Valider les modifications', 'Fermer le ticket', 'Rouvrir', 'Commenter', 'Approuver', 'Supprimer la branche', 'Zusammenführen', 'Kommentieren', 'Genehmigen', 'Schließen', 'Fusionar', 'Comentar', 'Cerrar', 'Chiudi', 'Sluiten', 'Unisci']);
});
test('a button nobody knows asks, also without a name', () => asks(['Something new', '', '🚀', 'Close', 'Dismiss']));
test('a form that sends asks, whatever its button says', () => asks(['Show more', 'Close', 'Cancel', 'Search', 'OK', 'Copy'], { submit: true, post: true }));
test('reading and opening stay free', () => {
  free(['Show more', 'Expand all comments', 'View commit', 'Copy comment link', 'Copy', 'Raw', 'Blame', 'History', 'Load diff', 'Toggle diff contents', 'Next', 'Quote reply', 'Edit', 'New issue', 'Cancel', 'Close dialog', 'Viewed', 'Afficher plus', 'Copier', 'Hide file tree']);
  free(['Close', 'Fermer', 'Dismiss'], { boxed: true });
  free(['Watch', 'Merge options', 'Commit changes...'], { opens: true });
  for (const kind of ['link', 'tab', 'tree', 'summary']) for (const label of ['Commits', 'Pull requests', 'Delete old files', 'send.ts']) expect(hubAsks({ kind, label, text: label, to: '/o/r/x' })).toBe(false);
});
test('the words of a text or a program can be clicked, a box that reacts like a button cannot', () => {
  const plain = (label: string, more = {}) => hubAsks({ kind: 'plain', label, text: label, ...more });
  expect([plain('merge(a, b)', { prose: true }), plain('42', { pointer: true }), plain('Some words')]).toEqual([false, false, false]);
  expect([plain('Anything', { pointer: true }), plain('', { pointer: true }), plain('Merge'), plain('Merge', { prose: true, pointer: true })]).toEqual([true, true, true, true]);
});
test('a word inside a free place does not open a hole', () => {
  asks(['Close issue', 'Close pull request'], { boxed: true });
  asks(['Comment', 'Star'], { open: true });
  asks(['Merge pull request'], { get: true, submit: true });
  asks(['Save', 'Delete'], { search: true });
  asks(['Hide comment', 'Confirm password'], { login: true });
  expect(hubAsks({ kind: 'link', label: 'Close', text: '', method: true })).toBe(true);
  expect(hubAsks({ kind: 'link', label: 'here', text: '', to: '/notifications/unsubscribe-auth/abc' })).toBe(true);
});
test('choices: a list entry asks unless it only changes the view', () => {
  const entry = (label: string, list: string, more = {}) => hubAsks({ kind: 'option', label, text: label, list, ...more });
  for (const label of ['All Activity', 'search', 'Ignore']) expect(entry(label, 'Notifications')).toBe(true);
  expect(entry('v1', 'Filter labels')).toBe(true);
  expect(entry('close-dialog', 'Switch branches/tags')).toBe(false);
  expect(entry('Create branch: x from main', 'Switch branches/tags')).toBe(true);
  expect(entry('Newest', 'Sort by')).toBe(false);
  const tick = (label: string, more = {}) => !!hubAsks({ kind: 'pick', label, text: '', ...more });
  expect([tick('Wikis', { settings: true, saves: true }), tick('first task', { task: true }), tick('Anything'), tick('x', { auto: true })]).toEqual([true, true, true, true]);
  expect([tick('Approve', { saves: true }), tick('Select all issues'), tick('Viewed', { auto: true })]).toEqual([false, false, false]);
  expect(['/o/r/settings', '/settings/keys', '/organizations/x/settings/profile', '/o/r/settings/branches'].every(hubSettings)).toBe(true);
  expect(['/o/r', '/o/settings-app', '/o/r/blob/main/settings'].some(hubSettings)).toBe(false);
});
test('elsewhere, the words that are harmless there stay free', () => {
  for (const label of ['Close', 'Star', 'Watch', 'Comment', 'Comments', 'Fork', 'Commits', 'Merge cells', 'Push notifications', 'Pull requests', 'Show more']) expect(DOES.test(label)).toBe(false);
  for (const label of ['Merge', 'Merge pull request', 'Merge request', 'Squash and merge', 'Commit changes', 'Create merge request', 'Close issue', 'Reopen', 'Run pipeline', 'Request changes', 'Fusionner', 'Send', 'Supprimer']) expect([label, DOES.test(label)]).toEqual([label, label !== 'Merge request']);
  expect(LINK.test('Commits')).toBe(false);
});
