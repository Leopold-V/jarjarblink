import { expect, test } from 'vitest';
import { claudeContent, claudeOptions } from '../server/claude.ts';
import { nebiusBody, readEvents } from '../server/nebius.ts';
import { buildPrompt, isChatRequest } from '../server/prompt.ts';
import { wav } from '../server/voice.ts';
import type { ChatRequest } from '../server/types.ts';

const ask = (x: Partial<ChatRequest> = {}): ChatRequest => ({ language: 'en', turns: [{ role: 'user', text: 'Hi' }], files: [], images: [], senses: { camera: false, screen: false }, ...x });

test('refuses malformed requests', () => {
  expect(isChatRequest(ask())).toBe(true);
  expect(isChatRequest(null)).toBe(false);
  expect(isChatRequest(ask({ turns: [] }))).toBe(false);
  expect(isChatRequest(ask({ images: [{ label: 'x', dataUrl: 'https://example.com/a.png' }] }))).toBe(false);
});
test('offers to look only when that sense is on', () => {
  expect(buildPrompt(ask(), 'B').system).not.toContain('[look:camera]');
  expect(buildPrompt(ask({ senses: { camera: true, screen: false } }), 'B').system).toContain('[look:camera]');
  const seen = buildPrompt(ask({ senses: { camera: false, screen: false }, images: [{ label: 'camera', dataUrl: 'data:image/jpeg;base64,AA' }] }), 'B').system;
  expect(seen).toContain('A fresh camera picture is attached');
});
test('history starts with the user and leaves out the current message', () => {
  const p = buildPrompt(ask({ turns: [{ role: 'assistant', text: 'a' }, { role: 'user', text: 'b' }, { role: 'assistant', text: 'c' }, { role: 'user', text: 'd' }] }), 'B');
  expect(p.history.map((t) => t.text)).toEqual(['b', 'c']);
  expect(p.message).toBe('d');
});
test('says so when a file is cut', () => {
  expect(buildPrompt(ask({ files: [{ name: 'big.txt', text: 'x'.repeat(130_000) }] }), 'B').message).toContain('cut here');
});
test('both providers get the picture', () => {
  const p = buildPrompt(ask({ images: [{ label: 'screen', dataUrl: 'data:image/jpeg;base64,AAAA' }] }), 'B');
  expect(JSON.stringify(nebiusBody(p, 'm').messages.at(-1))).toContain('data:image/jpeg;base64,AAAA');
  expect(claudeContent(p)[1]).toMatchObject({ type: 'image', source: { media_type: 'image/jpeg', data: 'AAAA' } });
});
test('reads a stream even when an event is split between packets', async () => {
  const enc = new TextEncoder();
  const text = 'data: {"choices":[{"delta":{"content":"Sal"}}]}\n\ndata: {"choices":[{"delta":{"content":"ut é"}}]}\n\ndata: [DONE]\n\n';
  const bytes = enc.encode(text);
  async function* parts() { for (let i = 0; i < bytes.length; i += 7) yield bytes.slice(i, i + 7); }
  let out = '';
  for await (const t of readEvents(parts())) out += t;
  expect(out).toBe('Salut é');
});
test('Claude can never use tools on this computer', () => {
  const o = claudeOptions('s', { ANTHROPIC_API_KEY: 'k', PATH: 'p' }, new AbortController());
  expect(o).toMatchObject({ tools: [], mcpServers: {}, strictMcpConfig: true, settingSources: [] });
  expect(o.env).not.toHaveProperty('ANTHROPIC_API_KEY');
});
test('writes sound that a browser can play', () => {
  const b = wav({ samples: new Float32Array([0, 1, -2]), sampleRate: 22050 });
  expect(b.toString('latin1', 0, 4) + b.toString('latin1', 8, 12)).toBe('RIFFWAVE');
  expect([b.readUInt32LE(24), b.length, b.readInt16LE(46), b.readInt16LE(48)]).toEqual([22050, 50, 32767, -32767]);
});
