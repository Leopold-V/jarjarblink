import { expect, test } from 'vitest';
import { parseReply, takeSentences } from '../src/reply.ts';

test('reads the mood tag and hides it from the words', () => {
  expect(parseReply('[happy] Nice work.')).toMatchObject({ mood: 'happy', body: 'Nice work.' });
});
test('waits while the tag is still arriving', () => {
  for (const s of ['', '[', '[hap', '[look:cam']) expect(parseReply(s).waiting).toBe(true);
});
test('understands a request to look, with or without a mood first', () => {
  expect(parseReply('[look:camera]').look).toBe('camera');
  expect(parseReply('[curious] [look:screen]').look).toBe('screen');
  expect(parseReply('[look:computer]').look).toBe('computer');
});
test('never speaks an unknown tag or the model’s thinking', () => {
  expect(parseReply('[grumpy] Hm.')).toMatchObject({ mood: null, body: 'Hm.' });
  expect(parseReply('<think>plan</think>[calm] Ok.').body).toBe('Ok.');
  expect(parseReply('<think>still going').waiting).toBe(true);
});
test('hands over sentences as soon as they are complete', () => {
  const a = takeSentences('The total is wrong. Which one', 0, false);
  expect(a.sentences).toEqual(['The total is wrong.']);
  expect(takeSentences('The total is wrong. Which one is right?', a.next, true).sentences).toEqual(['Which one is right?']);
});
test('does not cut numbers or short abbreviations', () => {
  expect(takeSentences('It costs 3.50 euros for M. Dupont today. ', 0, false).sentences).toEqual(['It costs 3.50 euros for M. Dupont today.']);
});
test('keeps French punctuation together', () => {
  expect(takeSentences('Ça te va ? On continue.', 0, true).sentences).toEqual(['Ça te va ?', 'On continue.']);
});
test('draws only what it knows, and never reads a drawing aloud', () => {
  expect(parseReply('[happy] [draw:heart] Well done.')).toMatchObject({ mood: 'happy', draw: 'heart', body: 'Well done.' });
  expect(parseReply('[happy] [draw:zebra] Well done.')).toMatchObject({ draw: null, body: 'Well done.' });
  expect(parseReply('[happy] Well done. [draw:star]').body).toBe('Well done.');
  expect(parseReply('[happy] [draw:he').waiting).toBe(true);
});
test('hands over a job without reading it aloud', () => {
  const p = parseReply('[focused] On it. [job: Open budget.csv, check the totals [all of them], save fixed.csv]');
  expect(p).toMatchObject({ body: 'On it.', stop: false });
  expect(p.job).toContain('save fixed.csv');
  for (const s of ['[calm] On it. [jo', '[calm] On it. [job: Open the']) expect(parseReply(s)).toMatchObject({ body: 'On it.', job: null });
  expect(parseReply('[calm] Stopping. [stop]')).toMatchObject({ body: 'Stopping.', stop: true });
});
test('takes a note for the running job without reading it aloud', () => {
  expect(parseReply('[calm] Noted. [tell: also add a total row]')).toMatchObject({ body: 'Noted.', tell: 'also add a total row', job: null });
  expect(parseReply('[calm] Noted. [tel')).toMatchObject({ body: 'Noted.', tell: null });
});
