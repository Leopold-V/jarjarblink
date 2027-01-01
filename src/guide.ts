/** A guide he kept: words only. The same text is the file on your computer and the file you pass on. */
export type Hint = { /** What he said */ say: string; /** What he pointed at. Empty when there was nothing to show */ what: string };
export type KeptGuide = { name: string; goal: string; steps: Hint[]; /** Somebody else wrote it: it came from a file you opened */ foreign: boolean };

export const LIMITS = { name: 80, goal: 200, say: 240, what: 160, steps: 30, file: 24_000 } as const;
const KIND = 'A guide for Jarjarblink.', FOREIGN = 'Opened from a file.';

/** One plain line. Square brackets are how the AI gives orders to the app, so they never survive, and neither do invisible characters. */
export const plain = (t: string, max: number) => t.normalize('NFC').replace(/[\p{Cf}\p{Co}]/gu, '').replace(/[\s\p{Cc}]+/gu, ' ').replace(/[[{<⟦【]/g, '(').replace(/[\]}>⟧】]/g, ')').trim().slice(0, max).trim();

export function writeGuide(g: KeptGuide): string {
  return `# ${g.name}\n\n${KIND}${g.foreign ? ` ${FOREIGN}` : ''}\n\nGoal: ${g.goal}\n\n${g.steps.map((s, i) => `${i + 1}. ${s.say}\n${s.what ? `   Where: ${s.what}\n` : ''}`).join('')}`;
}
/**
 * Strict on purpose: a file may come from anybody. Anything unexpected and it is no guide at all.
 * What it says is never more than a hint about where things are.
 */
export function readGuide(file: string): KeptGuide | null {
  if (file.length > LIMITS.file) return null;
  const text = file.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  if (/[^\P{Cc}\n\t]/u.test(text)) return null;
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean), fits = (t: string, max: number) => (t.length <= max && plain(t, max)) || null;
  const name = fits(lines[0]?.match(/^#\s+(.+)$/)?.[1] ?? '', LIMITS.name), kind = lines[1], goal = fits(lines[2]?.match(/^Goal:\s*(.+)$/)?.[1] ?? '', LIMITS.goal);
  if (!name || !goal || (kind !== KIND && kind !== `${KIND} ${FOREIGN}`)) return null;
  const steps: Hint[] = [];
  for (const l of lines.slice(3)) {
    const say = l.match(/^(\d{1,2})\.\s+(.+)$/), where = l.match(/^Where:\s*(.+)$/), last = steps.at(-1);
    if (say && Number(say[1]) === steps.length + 1) { const t = fits(say[2]!, LIMITS.say); if (!t) return null; steps.push({ say: t, what: '' }); }
    else if (where && last && !last.what) { const t = fits(where[1]!, LIMITS.what); if (!t) return null; last.what = t; }
    else return null;
  }
  return steps.length && steps.length <= LIMITS.steps ? { name, goal, steps, foreign: kind !== KIND } : null;
}
