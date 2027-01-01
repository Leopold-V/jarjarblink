import { setTimeout as sleep } from 'node:timers/promises';
import { ProviderError, type Prompt, type Provider } from './types.ts';

type Env = Record<string, string | undefined>;

export function nebiusBody(p: Prompt, model: string) {
  const content = p.images.length
    ? [
        { type: 'text', text: p.message },
        ...p.images.flatMap((i) => [
          { type: 'text', text: `Picture: ${i.label}` },
          { type: 'image_url', image_url: { url: `data:${i.mediaType};base64,${i.base64}` } },
        ]),
      ]
    : p.message;
  return {
    model,
    stream: true,
    // A step of a job may hold a whole report. A spoken answer stays short.
    max_tokens: p.length ?? (p.quick ? 220 : p.series ? 8000 : 700),
    messages: [
      { role: 'system', content: p.system },
      ...p.history.map((t) => ({ role: t.role, content: t.text })),
      { role: 'user', content },
    ],
    // Thinking first would leave a long silence in a spoken conversation.
    chat_template_kwargs: { enable_thinking: false } as { enable_thinking: boolean } | undefined,
  };
}

/** Reads the text out of an OpenAI-style event stream. */
/** whole: an answer that breaks off is an error. */
export async function* readEvents(body: AsyncIterable<Uint8Array>, whole = false): AsyncIterable<string> {
  const decoder = new TextDecoder();
  let buffer = '', ended = '';
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') { ended ||= 'stop'; break; }
      const choice = JSON.parse(data)?.choices?.[0];
      if (choice?.finish_reason) ended = String(choice.finish_reason);
      if (choice?.delta?.content) yield choice.delta.content;
    }
    if (ended && ended !== 'length') return;
  }
  if (whole) throw new ProviderError('failed', `The answer broke off (${ended || 'no end'})`);
}

/** Calls Nebius Token Factory directly. */
export function nebius(env: Env): Provider {
  const base = (env.NEBIUS_BASE_URL || 'https://api.tokenfactory.nebius.com/v1').replace(/\/$/, '');
  const model = env.NEBIUS_MODEL || 'nvidia/Nemotron-3.5-Super-VL';
  return async function* (prompt, signal) {
    if (!env.NEBIUS_API_KEY) throw new ProviderError('no_key', 'NEBIUS_API_KEY is missing in .env');
    const body = nebiusBody(prompt, model);
    const send = () =>
      fetch(`${base}/chat/completions`, {
        method: 'POST',
        signal,
        headers: { Authorization: `Bearer ${env.NEBIUS_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    let res = await send();
    if (res.status === 400 || res.status === 422) {
      // Some models refuse the thinking switch: ask again without it.
      delete body.chat_template_kwargs;
      res = await send();
    }
    if (res.status === 429 || res.status >= 500) {
      // Often over in a moment, so he tries once more before saying anything.
      await res.body?.cancel();
      await sleep(1200, undefined, { signal });
      res = await send();
    }
    if (!res.ok || !res.body) {
      const code = res.status === 401 ? 'bad_key' : res.status === 402 ? 'no_credit' : res.status === 429 ? 'busy' : 'failed';
      throw new ProviderError(code, `Nebius answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
    }
    yield* readEvents(res.body, prompt.whole);
  };
}
