import { NORMAL, type Tune } from '../server/tune.ts';

type Part = 'company' | 'character' | 'sound' | 'work' | 'play' | 'memory';
type Five = [string, string, string, string, string];
/**
 * Everything you can adjust. Each slider goes from 0 to 4, and 2 is how he normally is.
 * `steps` says what a position means, `brief` is the same in a few words for the closed part. An empty brief means: nothing worth saying there.
 */
const SLIDERS = {
  initiative: { part: 'company', label: 'Speaks up by himself', steps: ['Only when you ask', 'Only for what really matters', 'When it is worth a word', 'Easily, for small things too', 'Whenever he sees something new'], brief: ['speaks up only when you ask', 'speaks up only for what matters', 'speaks up when it is worth a word', 'speaks up easily', 'speaks up all the time'] },
  camera: { part: 'company', label: 'Looks at you', steps: ['Never by himself', 'A glance now and then', 'When something changes', 'Notices small changes', 'Notices almost everything'], brief: ['never looks at you by himself', 'rarely looks at you', '', 'attentive to you', 'very attentive to you'], hint: 'With the camera and live vision on. Moving your hands is not a change. More looks use more AI credit.' },
  screen: { part: 'company', label: 'Looks at your screen', steps: ['Never by himself', 'A glance now and then', 'When something changes', 'Notices small changes', 'Notices almost everything'], brief: ['never looks at your screen by himself', 'rarely looks at your screen', '', 'attentive to your screen', 'very attentive to your screen'], hint: 'While you share it, with live vision on.' },
  humour: { part: 'character', label: 'Humour', steps: ['None, he stays serious', 'Rare and very light', 'Dry and gentle', 'Playful', 'Teasing and surprising'], brief: ['serious', 'rarely jokes', 'dry humour', 'playful', 'mischievous'] },
  length: { part: 'character', label: 'Length of his answers', steps: ['A few words', 'One or two short sentences', 'One to three short sentences', 'Two to five sentences, with reasons', 'Detailed, with reasons and examples'], brief: ['answers in a few words', 'very short answers', 'short answers', 'answers with reasons', 'detailed answers'] },
  pace: { part: 'sound', label: 'Speed of his voice', steps: ['Very slow', 'Slow', 'Natural', 'Quick', 'Very quick'], brief: ['very slow voice', 'slow voice', 'natural voice', 'quick voice', 'very quick voice'] },
  voice: { part: 'sound', label: 'Volume of his voice', steps: ['Very soft', 'Soft', 'Medium', 'Louder', 'Loud'], brief: ['very soft', 'soft', 'medium volume', 'louder', 'loud'] },
  sounds: { part: 'sound', label: 'Volume of his small sounds', steps: ['Off', 'Soft', 'Medium', 'Louder', 'Loud'], brief: ['no small sounds', 'soft small sounds', '', 'louder small sounds', 'loud small sounds'] },
  freedom: { part: 'work', label: 'Decides by himself', steps: ['Asks before every choice', 'Asks when it could go two ways', 'Asks when he needs you', 'Settles small choices, tells you after', 'Settles all choices, explains after'], brief: ['asks before every choice', 'asks often', 'asks when he needs you', 'settles small choices', 'settles all choices'], hint: 'Whatever you choose, he asks before sending, buying, signing up or deleting.' },
  throwing: { part: 'play', label: 'Throwing him', steps: ['Never, he stays where you put him', 'Only with a clear throw', 'With a normal throw', 'With a light throw', 'At a flick'], brief: ['cannot be thrown', 'needs a clear throw', '', 'easy to throw', 'flies at a flick'], hint: 'Move it left if he flies off when you only move fast.' },
} satisfies Record<string, { part: Part; label: string; steps: Five; brief: Five; hint?: string }>;
/** `brief`: what the closed part says when it is off, and when it is on */
const SWITCHES = {
  cut: { part: 'sound', label: 'You can cut him off by talking', normal: true, brief: ['you can\'t cut him off', ''] },
  notify: { part: 'work', label: 'Notification when he is muted or hidden', normal: true, brief: ['no notifications', ''] },
  ring: { part: 'work', label: 'Small sound for his news, even when muted', normal: false, brief: ['', 'a sound for his news'] },
  hands: { part: 'play', label: 'Hand commands, when the camera is on', normal: true, brief: ['hand commands off', 'hand commands on'] },
  memory: { part: 'memory', label: 'He remembers what matters for next time', normal: true, brief: ['switched off', 'remembers what matters'] },
} satisfies Record<string, { part: Part; label: string; normal: boolean; brief: [string, string] }>;
type Slider = keyof typeof SLIDERS;
type Switch = keyof typeof SWITCHES;
export type Settings = Record<Slider, number> & Record<Switch, boolean>;

const normal = () => ({ ...Object.fromEntries(Object.keys(SLIDERS).map((k) => [k, 2])), ...Object.fromEntries(Object.entries(SWITCHES).map(([k, v]) => [k, v.normal])) }) as Settings;
/** Keeps only what makes sense, so an old or damaged save can't break him. */
export function clean(x: unknown): Settings {
  const s = normal(), from = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  for (const k of Object.keys(SLIDERS) as Slider[]) if (Number.isInteger(from[k]) && (from[k] as number) >= 0 && (from[k] as number) <= 4) s[k] = from[k] as number;
  for (const k of Object.keys(SWITCHES) as Switch[]) if (typeof from[k] === 'boolean') s[k] = from[k];
  return s;
}
export const tuneOf = (s: Settings): Tune => ({ ...NORMAL, initiative: s.initiative, humour: s.humour, length: s.length, freedom: s.freedom });
/** What the sliders mean in numbers. The middle values are the ones he was made with. */
type Pair = readonly [number, number];
export const FEEL: Record<'silence' | 'pace' | 'voice' | 'sounds' | 'sure' | 'byHand' | 'byMouse', readonly number[]> & Record<'gestures' | 'camera' | 'screen', readonly Pair[]> = {
  /** Shortest silence between two things he says by himself, in ms */
  silence: [Infinity, 45_000, 9000, 5000, 2500],
  gestures: [[Infinity, Infinity], [30_000, 90_000], [7000, 25_000], [4500, 15_000], [2500, 8000]],
  /** Shortest time between looks, and how much of the picture must change */
  camera: [[Infinity, 255], [15_000, 12], [5000, 7], [3500, 5], [2500, 3.5]],
  screen: [[Infinity, 255], [24_000, 4], [8000, 2.2], [5000, 1.5], [3000, 1]],
  /** How long the hand must look open, in ms, and the speed that counts as a throw, in pixels per ms */
  sure: [110, 190, 110, 75, 50],
  byHand: [Infinity, 1.2, .75, .6, .45],
  byMouse: [Infinity, 1.5, 1, .8, .6],
  pace: [.8, .9, 1, 1.12, 1.25],
  voice: [.3, .6, 1, 1.2, 1.4],
  sounds: [0, .5, 1, 1.5, 2],
};

const inPart = (part: Part) => [...Object.entries(SLIDERS), ...Object.entries(SWITCHES)].filter(([, d]) => d.part === part) as [Slider | Switch, { brief: readonly string[] }][];
/** One line that says how he is set, and whether that differs from his usual self. */
export function summary(part: Part, s: Settings): { text: string; changed: boolean } {
  const usual = normal(), all = inPart(part);
  const text = all.map(([k, d]) => d.brief[Number(s[k])]!).filter(Boolean).join(', ');
  return { text: text.charAt(0).toUpperCase() + text.slice(1), changed: all.some(([k]) => s[k] !== usual[k]) };
}

/** Fills the parts of the panel (`data-part` in index.html) and keeps your choices on this computer. */
export function settingsPanel(box: HTMLElement, onChange: (s: Settings, changed: Slider | Switch | null) => void): Settings {
  let saved: unknown = null;
  try { saved = JSON.parse(localStorage.getItem('settings') ?? 'null'); } catch { /* start from normal */ }
  const s = clean(saved), show: (() => void)[] = [], back = box.querySelector<HTMLButtonElement>('#usual')!;
  const sum = () => {
    for (const line of box.querySelectorAll<HTMLElement>('[data-sum]')) {
      const { text, changed } = summary(line.dataset.sum as Part, s);
      line.textContent = text;
      line.classList.toggle('changed', changed);
    }
    const usual = normal();
    back.disabled = Object.keys(usual).every((k) => k === 'memory' || s[k as Slider] === usual[k as Slider]);
  };
  const keep = (changed: Slider | Switch | null) => { try { localStorage.setItem('settings', JSON.stringify(s)); } catch { /* storage may be off */ } sum(); onChange(s, changed); };
  const part = (name: Part) => box.querySelector<HTMLElement>(`[data-part=${name}]`)!;
  for (const [key, d] of Object.entries(SLIDERS) as [Slider, (typeof SLIDERS)[Slider] & { hint?: string }][]) {
    const row = document.createElement('label'), name = document.createElement('span'), now = document.createElement('output'), input = Object.assign(document.createElement('input'), { type: 'range', min: '0', max: '4', step: '1' });
    row.className = 'slider';
    name.textContent = d.label;
    input.setAttribute('aria-label', d.label);
    // His thread runs from the middle, his usual self, to where you put him.
    const draw = () => { input.value = String(s[key]); input.style.setProperty('--from', String(Math.min(2, s[key]))); input.style.setProperty('--to', String(Math.max(2, s[key]))); now.textContent = d.steps[s[key]]!; input.setAttribute('aria-valuetext', d.steps[s[key]]!); row.classList.toggle('changed', s[key] !== 2); };
    input.addEventListener('input', () => { s[key] = Number(input.value); draw(); });
    input.addEventListener('change', () => keep(key));
    row.append(name, now, input);
    if (d.hint) {
      const h = Object.assign(document.createElement('small'), { textContent: d.hint, id: `hint-${key}` });
      input.setAttribute('aria-describedby', h.id);
      row.append(h);
    }
    part(d.part).append(row);
    show.push(draw);
  }
  for (const [key, d] of Object.entries(SWITCHES) as [Switch, (typeof SWITCHES)[Switch]][]) {
    const row = document.createElement('label'), name = document.createElement('span'), input = Object.assign(document.createElement('input'), { type: 'checkbox' });
    row.className = 'switch';
    input.setAttribute('role', 'switch');
    name.textContent = d.label;
    input.addEventListener('change', () => { s[key] = input.checked; keep(key); });
    row.append(name, input);
    part(d.part).append(row);
    show.push(() => { input.checked = s[key]; });
  }
  back.onclick = () => { Object.assign(s, normal(), { memory: s.memory }); for (const f of show) f(); keep(null); };
  // One part is open at a time. What you opened stays in sight when the one above it closes.
  for (const d of box.querySelectorAll<HTMLDetailsElement>(':scope > details')) d.addEventListener('toggle', () => { if (d.open) d.scrollIntoView({ block: d.offsetHeight > box.clientHeight ? 'start' : 'nearest' }); });
  for (const f of show) f();
  sum();
  onChange(s, null);
  return s;
}
