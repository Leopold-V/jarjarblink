import { NORMAL, type Tune } from '../server/tune.ts';

/** Everything you can adjust. Each slider goes from 0 to 4, and 2 is how he normally is. */
const SLIDERS = {
  initiative: { group: 'Company', label: 'Speaks up by himself', steps: ['Only when you ask', 'Rarely', 'Normal', 'Often', 'All the time'] },
  camera: { group: 'Company', label: 'Attention to you (camera)', steps: ['Never looks by himself', 'Glances now and then', 'Normal', 'Attentive', 'Notices everything'], hint: 'For live vision. More looks use more AI credit.' },
  screen: { group: 'Company', label: 'Attention to your screen', steps: ['Never looks by himself', 'Glances now and then', 'Normal', 'Attentive', 'Notices everything'] },
  humour: { group: 'Character', label: 'Humour', steps: ['Serious', 'A hint', 'Normal', 'Playful', 'Mischievous'] },
  length: { group: 'Character', label: 'Length of his answers', steps: ['A few words', 'Short', 'Normal', 'With reasons', 'Detailed'] },
  freedom: { group: 'Work on his computer', label: 'Decides by himself', steps: ['Asks at every choice', 'Asks often', 'Normal', 'Settles small things', 'Decides alone'], hint: 'He always asks before sending, buying, signing up or deleting.' },
  throwing: { group: 'Play', label: 'Throwing him', steps: ['Never, he just stays there', 'Only a clear throw', 'Normal', 'Easy', 'At a flick'], hint: 'Move it left if he flies off when you only move fast.' },
  pace: { group: 'Sound', label: 'Speed of his voice', steps: ['Very slow', 'Slow', 'Normal', 'Quick', 'Very quick'] },
  voice: { group: 'Sound', label: 'Volume of his voice', steps: ['Very soft', 'Soft', 'Normal', 'Louder', 'Loud'] },
  sounds: { group: 'Sound', label: 'Volume of his small sounds', steps: ['Off', 'Soft', 'Normal', 'Louder', 'Loud'] },
} satisfies Record<string, { group: string; label: string; steps: [string, string, string, string, string]; hint?: string }>;
const SWITCHES = {
  hands: { group: 'Play', label: 'Hand commands, when the camera is on', normal: true },
  memory: { group: 'Memory', label: 'He remembers what matters for next time', normal: true },
  cut: { group: 'Sound', label: 'You can cut him off by talking', normal: true },
  notify: { group: 'News from his work', label: 'Notification when he is muted or hidden', normal: true },
  ring: { group: 'News from his work', label: 'Small sound for his news, even when muted', normal: false },
};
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

/** Draws the panel and keeps your choices on this computer. */
export function settingsPanel(box: HTMLElement, onChange: (s: Settings, changed: Slider | Switch | null) => void): Settings {
  let saved: unknown = null;
  try { saved = JSON.parse(localStorage.getItem('settings') ?? 'null'); } catch { /* start from normal */ }
  const s = clean(saved), show: (() => void)[] = [];
  const keep = (changed: Slider | Switch | null) => { try { localStorage.setItem('settings', JSON.stringify(s)); } catch { /* storage may be off */ } onChange(s, changed); };
  const groups = new Map<string, HTMLElement>();
  const group = (name: string) => {
    let g = groups.get(name);
    if (!g) { g = document.createElement('fieldset'); const l = document.createElement('legend'); l.textContent = name; g.append(l); groups.set(name, g); box.append(g); }
    return g;
  };
  for (const [key, d] of Object.entries(SLIDERS) as [Slider, (typeof SLIDERS)[Slider] & { hint?: string }][]) {
    const row = document.createElement('label'), name = document.createElement('span'), now = document.createElement('output'), input = Object.assign(document.createElement('input'), { type: 'range', min: '0', max: '4', step: '1' });
    name.textContent = d.label;
    const draw = () => { input.value = String(s[key]); now.textContent = d.steps[s[key]]!; input.setAttribute('aria-valuetext', d.steps[s[key]]!); row.classList.toggle('changed', s[key] !== 2); };
    input.addEventListener('input', () => { s[key] = Number(input.value); draw(); });
    input.addEventListener('change', () => keep(key));
    row.append(name, now, input);
    if (d.hint) { const h = document.createElement('small'); h.textContent = d.hint; row.append(h); }
    group(d.group).append(row);
    show.push(draw);
  }
  for (const [key, d] of Object.entries(SWITCHES) as [Switch, (typeof SWITCHES)[Switch]][]) {
    const row = document.createElement('label'), name = document.createElement('span'), input = Object.assign(document.createElement('input'), { type: 'checkbox' });
    row.className = 'switch';
    name.textContent = d.label;
    input.addEventListener('change', () => { s[key] = input.checked; keep(key); });
    row.append(input, name);
    group(d.group).append(row);
    show.push(() => { input.checked = s[key]; });
  }
  const back = document.createElement('button');
  back.textContent = 'Back to normal';
  back.onclick = () => { Object.assign(s, normal(), { memory: s.memory }); for (const f of show) f(); keep(null); };
  box.append(back);
  for (const f of show) f();
  onChange(s, null);
  return s;
}
