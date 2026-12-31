import type { ChatRequest } from '../server/types.ts';

export class BrainError extends Error {
  code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

/** Sends one turn and reports the whole reply so far each time more of it arrives. */
export async function think(req: ChatRequest, signal: AbortSignal, onText: (soFar: string) => void): Promise<string> {
  const res = await fetch('/api/chat', {
    method: 'POST',
    // Never leave the user waiting on a reply that will not come.
    signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]),
    headers: { 'Content-Type': 'application/json', 'X-Buddy': '1' },
    body: JSON.stringify(req),
  });
  if (!res.ok || !res.body) throw new BrainError('failed');
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let text = '', buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += value;
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      const m = JSON.parse(line) as { text?: string; error?: string };
      if (m.error) throw new BrainError(m.error);
      if (m.text) onText((text += m.text));
    }
  }
  if (!text.trim()) throw new BrainError('failed');
  return text;
}
