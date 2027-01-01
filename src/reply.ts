export const MOODS = ['calm', 'happy', 'curious', 'thinking', 'surprised', 'worried', 'focused', 'sleepy'] as const;
export type Mood = (typeof MOODS)[number];
export type Look = 'camera' | 'screen' | 'computer';
export const DRAWINGS = ['heart', 'star', 'bang', 'spiral', 'note', 'cup', 'check', 'ask'] as const;
export type Drawing = (typeof DRAWINGS)[number];

/** Stands for a place while the text is taken apart. It never occurs in real text. */
const MARK = '\uE000';
/** A place on your screen, in thousandths of the picture he saw. at: where in his words it belongs */
export type Show = { x: number; y: number; what: string; at: number };

/** He is told to show at most eight places. A few more do no harm. */
export const MAX_SHOWS = 12;

export type Reply = { mood: Mood | null; look: Look | null; draw: Drawing | null; job: string | null; tell: string | null; remember: { section: 'you' | 'likes' | 'projects'; text: string }[]; forget: number[]; next: string | null; remind: { minutes: number | null; at: number | null; /** Again and again. 0 is Sunday */ every?: { days: number[]; time: string }; text: string }[]; unremind: number[]; shows: Show[]; stop: boolean; /** He starts to guide you to this goal, step by step */ guide: string | null; guided: boolean; /** It ended because the goal was reached */ reached: boolean; /** You asked him to keep this guide */ keep: boolean; /** You want to see this kept guide again: its number */ again: number | null; wait: boolean; body: string; waiting: boolean };
const NOTHING: Reply = { mood: null, look: null, draw: null, job: null, tell: null, remember: [], forget: [], next: null, remind: [], unremind: [], shows: [], stop: false, guide: null, guided: false, reached: false, keep: false, again: null, wait: false, body: '', waiting: false };

const WEEK = [['sunday', 'dimanche'], ['monday', 'lundi'], ['tuesday', 'mardi'], ['wednesday', 'mercredi'], ['thursday', 'jeudi'], ['friday', 'vendredi'], ['saturday', 'samedi']];
/** "daily", "weekdays", "monday" or "monday, thursday". Null when it is anything else: then nothing repeats. */
function daysOf(text: string): number[] | null {
  const t = text.toLowerCase().trim();
  if (/^(daily|every ?day)$/.test(t)) return [0, 1, 2, 3, 4, 5, 6];
  if (t === 'weekdays') return [1, 2, 3, 4, 5];
  const days = t.split(/\s*(?:,|and|et|&)\s*|\s+/).filter(Boolean).map((w) => WEEK.findIndex((names) => names.some((n) => w === n || w === `${n}s`)));
  return days.length && !days.includes(-1) ? days : null;
}

/** Splits what the model wrote so far into his mood, a request to look, and the words to say. */
export function parseReply(raw: string): Reply {
  const s = raw.replace(/<think>[\s\S]*?(<\/think>|$)/g, '').trimStart();
  const look = s.match(/^(?:\[\w+\]\s*)?\[look:(camera|screen|computer)\]/);
  if (look) return { ...NOTHING, look: look[1] as Look };
  // While he guides you: there is nothing to say now.
  if (/^(\[\w+\]\s*)?\[wait\]\s*$/i.test(s)) return { ...NOTHING, wait: true };
  // The opening tag may arrive in pieces: say nothing until it is complete.
  if (/^(\[\w+\]\s*)?(\[[^\]]{0,20})?$/.test(s)) return { ...NOTHING, waiting: true };
  const tag = s.match(/^\[(\w+)\]\s*/);
  const mood = tag && (MOODS as readonly string[]).includes(tag[1]!.toLowerCase()) ? (tag[1]!.toLowerCase() as Mood) : null;
  const rest = tag ? s.slice(tag[0].length) : s, drawing = rest.match(/^\[draw:\s*(\w+)\]\s*/i);
  const draw = DRAWINGS.find((d) => d === drawing?.[1]?.toLowerCase()) ?? null;
  const shows: Show[] = [];
  let guide: string | null = null;
  const remind: Reply['remind'] = [], unremind: number[] = [];
  const remember: Reply['remember'] = [], forget: number[] = [];
  const words = (drawing ? rest.slice(drawing[0].length) : rest).replace(/\s*\[(remember|forget)(?:[ :]+(you|likes|projects))?\s*:\s*([^\[\]]*)\]/gi, (_, what: string, section: string | undefined, text: string) => {
    if (what.toLowerCase() === 'remember') remember.push({ section: (section?.toLowerCase() ?? 'you') as 'you', text: text.trim() });
    else forget.push(...(text.match(/\d+/g) ?? []).map(Number));
    return '';
  }).replace(/\s*\[remind\s+(?:in\s+(\d+)(?:\s*min\w*)?|at\s+(\d{4})-(\d\d)-(\d\d)[ T]+(\d{1,2}):(\d\d))\s*:\s*([^\[\]]*)\]/gi, (_, min: string | undefined, y: string, mo: string, d: string, h: string, m: string, text: string) => {
    remind.push({ minutes: min ? Number(min) : null, at: min ? null : new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(m)).getTime(), text: text.trim() });
    return '';
  }).replace(/\s*\[remind\b([^\[\]]*)\]/gi, (_, rest: string) => {
    const m = rest.match(/^\s+(.+?)\s+(?:at\s+)?(\d{1,2}):(\d\d)\s*:\s*(.+)$/s), days = m && daysOf(m[1]!.replace(/^every\s+(?!day$)/i, ''));
    // One he wrote wrongly is never read aloud, and the app says that it could not be set.
    remind.push(m && days && Number(m[2]) < 24 && Number(m[3]) < 60 ? { minutes: null, at: null, every: { days, time: `${m[2]!.padStart(2, '0')}:${m[3]}` }, text: m[4]!.trim() } : { minutes: null, at: NaN, text: '' });
    return '';
  }).replace(/\s*\[guide:\s*([^\[\]]*)\]/gi, (_, goal: string) => { guide = goal.trim() || null; return ''; })
    .replace(/\s*\[unremind:\s*([^\[\]]*)\]/gi, (_, n: string) => { unremind.push(...(n.match(/\d+/g) ?? []).map(Number)); return ''; })
    .replace(/\[show:\s*(\d+(?:\.\d+)?)\s*[,; ]\s*(\d+(?:\.\d+)?)\s*:\s*([^\[\]]*)\]\s*/gi, (_, x: string, y: string, what: string) => { shows.push({ x: Math.min(1, Number(x) / 1000), y: Math.min(1, Number(y) / 1000), what: what.trim(), at: 0 }); return MARK; });
  const job = words.match(/\[job:\s*([\s\S]+?)\]\s*$/i)?.[1]?.trim() ?? null;
  const tell = words.match(/\[tell:\s*([\s\S]+?)\]\s*$/i)?.[1]?.trim() ?? null;
  const next = words.match(/\[next:\s*([\s\S]+?)\]\s*$/i)?.[1]?.trim() ?? null;
  // Instructions in brackets are for the app: never read them aloud, not even half written.
  let body = words.replace(/\s*\[(job|tell|next):[\s\S]*$/i, '').replace(/\s*\[(draw:[^\]]*|stop|wait|guide end|guide stop|keep guide|again:[^\]]*)\]/gi, '').replace(/\s*\[[^\]]*$/, '');
  // Each place belongs to the words that follow it.
  for (const x of shows) {
    const at = Math.max(0, body.indexOf(MARK)), glued = /\S/.test(body[at - 1] ?? ' ') && /\S/.test(body[at + 1] ?? ' ');
    // Without a space, two sentences would become one.
    x.at = at + (glued ? 1 : 0); body = body.replace(MARK, glued ? ' ' : '');
  }
  return { mood, look: null, draw, job, tell, remember: remember.filter((r) => r.text), forget, next, remind, unremind, shows: shows.filter((x) => x.what), stop: /\[stop\]/i.test(words), guide, guided: /\[guide (end|stop)\]/i.test(words), reached: /\[guide end\]/i.test(words), keep: /\[keep guide\]/i.test(words), again: Number(words.match(/\[again:\s*(\d{1,3})\]/i)?.[1]) || null, wait: false, body, waiting: false };
}

/** Takes the complete sentences after `from`, so he can start talking before the reply is finished. */
export function takeSentences(body: string, from: number, final: boolean): { sentences: string[]; next: number } {
  const sentences: string[] = [];
  let next = from;
  const end = /[.!?…]+["»”)]*(?=\s)|\n+/g;
  end.lastIndex = from;
  for (let m = end.exec(body); m; m = end.exec(body)) {
    const stop = m.index + m[0].length;
    const s = body.slice(next, stop).trim();
    // Keep "M. Dupont" or "e.g. this" together with what follows.
    if (/(^|[\s(])(\p{Lu}|Mr|Mrs|Ms|Mme|Mlle|Dr|St|vs|no|e\.g|i\.e|p\. ex)\.$/iu.test(s)) continue;
    sentences.push(s);
    next = stop;
  }
  if (final && body.slice(next).trim()) {
    sentences.push(body.slice(next).trim());
    next = body.length;
  }
  return { sentences, next };
}
