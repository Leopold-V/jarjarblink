import { tmpdir } from 'node:os';
import { ProviderError, type Prompt, type Provider } from './types.ts';

type Env = Record<string, string | undefined>;

export function claudeContent(p: Prompt) {
  const past = p.history.map((t) => `${t.role === 'user' ? 'User' : 'You'}: ${t.text}`).join('\n');
  return [
    ...p.images.flatMap((i) => [
      { type: 'text' as const, text: `Picture: ${i.label}` },
      { type: 'image' as const, source: { type: 'base64' as const, media_type: i.mediaType as 'image/jpeg', data: i.base64 } },
    ]),
    { type: 'text' as const, text: (past ? `The conversation so far:\n${past}\n\nThe user now says:\n` : '') + p.message },
  ];
}

export function claudeOptions(system: string, env: Env, abort: AbortController, quick = false) {
  // Without this, a key in the environment would be billed instead of your plan.
  const { ANTHROPIC_API_KEY: _unused, ...rest } = env;
  return {
    systemPrompt: system,
    model: quick ? env.CLAUDE_QUICK_MODEL || 'haiku' : env.CLAUDE_MODEL || 'sonnet',
    // He must not act on your real computer: no built-in tools, no MCP servers, no settings from your machine.
    tools: [] as string[],
    mcpServers: {},
    strictMcpConfig: true,
    settingSources: [],
    canUseTool: async () => ({ behavior: 'deny' as const, message: 'Tools are off.' }),
    cwd: tmpdir(),
    persistSession: false,
    maxTurns: 1,
    includePartialMessages: true,
    thinking: { type: 'disabled' as const },
    abortController: abort,
    env: rest,
  };
}

type Warm = import('@anthropic-ai/claude-agent-sdk').WarmQuery;
/** Starting Claude takes longer than a short answer. During a job, the next start is made in advance. */
let ready: { system: string; warm: Promise<Warm | null>; abort: AbortController; timer: NodeJS.Timeout } | null = null;
function discard() {
  if (!ready) return;
  clearTimeout(ready.timer);
  void ready.warm.then((w) => w?.close());
  ready = null;
}
function prepare(startup: typeof import('@anthropic-ai/claude-agent-sdk').startup, system: string, env: Env) {
  discard();
  const abort = new AbortController(), warm = startup({ options: claudeOptions(system, env, abort) }).catch(() => null);
  ready = { system, warm, abort, timer: setTimeout(discard, 90_000) };
  ready.timer.unref();
}

/** Local testing with your own Claude plan. The server refuses to use this outside development. */
export function claude(env: Env): Provider {
  return async function* (prompt, signal) {
    const { query, startup } = await import('@anthropic-ai/claude-agent-sdk').catch(() => {
      throw new ProviderError('failed', 'The Claude Agent SDK is not installed. Run npm install.');
    });
    const mine = prompt.series && ready?.system === prompt.system ? ready : null, warm = mine ? await mine.warm : null;
    if (mine) { clearTimeout(mine.timer); ready = null; }
    const abort = warm ? mine!.abort : new AbortController();
    signal.throwIfAborted();
    signal.addEventListener('abort', () => abort.abort(), { once: true });
    async function* input() {
      yield { type: 'user' as const, parent_tool_use_id: null, message: { role: 'user' as const, content: claudeContent(prompt) } };
    }
    const answer = warm ? warm.query(input()) : query({ prompt: input(), options: claudeOptions(prompt.system, env, abort, prompt.quick) });
    if (prompt.series) prepare(startup, prompt.system, env);
    for await (const m of answer) {
      if (m.type === 'stream_event' && m.event.type === 'content_block_delta' && m.event.delta.type === 'text_delta') yield m.event.delta.text;
      if (m.type === 'result' && m.is_error) {
        const text = 'result' in m ? String(m.result) : m.subtype;
        throw new ProviderError(/log ?in|auth|api key/i.test(text) ? 'not_logged_in' : /limit/i.test(text) ? 'busy' : 'failed', `Claude: ${text}`);
      }
    }
  };
}
