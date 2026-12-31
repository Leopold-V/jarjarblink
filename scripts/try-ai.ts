// Is the AI fast and exact enough? Run "npm run try", or "npm run try -- nebius" to choose. Uses about 15 short requests.
import { existsSync, readFileSync } from 'node:fs';
import { claude } from '../server/claude.ts';
import { buildFind, parseFind } from '../server/find.ts';
import { jobPrompt, parseStep } from '../server/job.ts';
import { nebius } from '../server/nebius.ts';
import { buildPrompt, buildStep } from '../server/prompt.ts';
import { ProviderError, type ChatRequest, type Prompt } from '../server/types.ts';
import { parseReply, takeSentences } from '../src/reply.ts';
import { near, onTarget, type Place } from './score.ts';

if (existsSync('.env')) process.loadEnvFile('.env');
const env = process.env, which = process.argv[2] ?? env.AI_PROVIDER ?? 'nebius';
if (which !== 'claude' && which !== 'nebius') { console.error('Choose "claude" or "nebius".'); process.exit(1); }
const provider = which === 'claude' ? claude(env) : nebius(env), name = env.HIS_NAME || 'Jarjarblink';
const file = (f: string) => readFileSync(new URL(`./trial/${f}`, import.meta.url)), picture = (f: string) => file(f).toString('base64');
const places = JSON.parse(file('places.json').toString()) as Place[];

/** first: until he can begin to speak, which is what you wait for in a conversation */
async function ask(prompt: Prompt) {
  const t0 = performance.now();
  let text = '', first = 0;
  for await (const piece of provider(prompt, AbortSignal.timeout(90_000))) {
    text += piece;
    if (!first && takeSentences(parseReply(text).body, 0, false).sentences.length) first = performance.now() - t0;
  }
  const all = performance.now() - t0;
  return { text, first: (first || all) / 1000, all: all / 1000 };
}
const chat = (text: string, more: Partial<ChatRequest> = {}) => buildPrompt({ language: 'fr', turns: [{ role: 'user', text }], files: [], images: [], senses: { camera: false, screen: false }, noticed: [], computer: null, notes: [], reminders: [], ...more }, name);
const s = (n: number) => `${n.toFixed(1)} s`, middle = (all: number[]) => [...all].sort((a, b) => a - b)[Math.floor(all.length / 2)]!;
let good = 0, total = 0;
function result(ok: boolean, what: string, detail: string) { total++; if (ok) good++; console.log(`${ok ? '  ok  ' : ' MISS '} ${what.padEnd(34)} ${detail}`); }
const short = (t: string) => t.replace(/\s+/g, ' ').slice(0, 150);

console.log(`\nTrying ${which === 'claude' ? `Claude (${env.CLAUDE_MODEL || 'sonnet'})` : env.NEBIUS_MODEL || 'nvidia/Nemotron-3.5-Super-VL'}\n`);
try {
  const waits: number[] = [];
  for (const q of ['Salut, ça va ?', 'Tu me conseilles quoi pour finir ce rapport avant midi ?', 'Explique-moi en deux phrases ce qu\'est un amortissement.']) {
    const a = await ask(chat(q)), p = parseReply(a.text);
    waits.push(a.first);
    result(!!p.mood && !!p.body, 'Talks', `${s(a.first)} until he speaks | ${short(p.body)}`);
  }
  let a = await ask(chat('Rappelle-moi dans 20 minutes d\'appeler Marie.'));
  result(parseReply(a.text).remind[0]?.minutes === 20, 'Sets a reminder', short(a.text));
  a = await ask(chat('Retiens que je préfère les rapports courts, en PDF.'));
  result(parseReply(a.text).remember.length > 0, 'Remembers a wish', short(a.text));
  a = await ask(chat('Fais-moi un PDF avec la météo de Cholet pour demain.'));
  result(!!parseReply(a.text).job, 'Starts a job', short(a.text));
  a = await ask(jobPrompt('Find the weather in Cholet tomorrow and make a one-page PDF in French', [], '', 'fr', name, undefined, false, 'The browser is open on an empty page.'));
  result(!!parseStep(a.text), 'Chooses a step of the job', `${s(a.all)} | ${short(a.text)}`);

  const shared = { senses: { camera: false, screen: true }, canShow: true, couldShow: true };
  a = await ask(chat('Comment on exporte ce budget ?', shared));
  result(parseReply(a.text).look === 'screen', 'Looks by himself to show', short(a.text));
  a = await ask(chat('C\'est quoi, la capitale du Portugal ?', shared));
  result(!parseReply(a.text).look && !!parseReply(a.text).body, 'Just answers when that is enough', short(a.text));
  const screen = { label: 'screen', dataUrl: `data:image/jpeg;base64,${picture('screen.jpg')}` };
  a = await ask(chat('Le total de mars est faux. Montre-moi où est l\'erreur.', { senses: { camera: false, screen: false }, canShow: true, images: [screen] }));
  const shows = parseReply(a.text).shows, wanted = places.filter((p) => p.name === 'total' || p.name === 'insurance');
  result(shows.length > 0 && shows.every((x) => wanted.some((p) => near(x, p))), 'Sees the mistake and shows it', `${s(a.first)} until he speaks | ${short(a.text)}`);
  a = await ask(buildStep({ language: 'fr', turns: [{ role: 'user', text: 'Aide-moi à exporter ce budget.' }], files: [], images: [screen], senses: { camera: false, screen: false }, noticed: [], computer: null, guide: { goal: 'export this budget as a file', steps: ['Ouvre ton budget.'] } }, name));
  const step = parseReply(a.text).shows;
  result(step.length === 1 && near(step[0]!, places.find((p) => p.name === 'export')!), 'Shows the next step of a guide', `${s(a.first)} until he speaks | ${short(a.text)}`);
  const looks: number[] = [];
  for (const p of places) {
    a = await ask(buildFind(p.what, `data:image/jpeg;base64,${picture(`${p.name}.jpg`)}`));
    looks.push(a.all);
    const r = onTarget(parseFind(a.text), p);
    result(r.ok, `Points at: ${p.name}`, `${s(a.all)} | ${r.detail}`);
  }
  const wait = middle(waits), look = middle(looks);
  console.log(`\n${good} of ${total} right. He speaks after ${s(wait)} (${wait < 1.5 ? 'good' : wait < 3 ? 'acceptable' : 'too slow to talk with'}). Finding a place takes ${s(look)} (${look < 2.5 ? 'good' : look < 5 ? 'acceptable' : 'too slow'}).\n`);
} catch (e) {
  const say = e instanceof ProviderError ? { no_key: 'NEBIUS_API_KEY is empty in .env.', bad_key: 'Nebius refuses the key in .env.', no_credit: 'There is no credit left on Nebius Token Factory.', not_logged_in: 'Log in to Claude Code first.', busy: 'The usage limit is reached. Try again later.' }[e.code as string] : null;
  console.error(`\nStopped: ${say ?? (e instanceof Error ? e.message : e)}\n`);
  process.exit(1);
}
process.exit(0);
