/** On these days (0 is Sunday) at this time of day, as your clock shows it. So a clock change or a journey does not move it. */
export type Every = { days: number[]; time: string };
export type Reminder = { /** When it is next due */ at: number; text: string; every?: Every };
const MAX = 30, FARTHEST = 370 * 86_400_000;

const isEvery = (x: unknown): x is Every => { const e = x as Every; return !!e && Array.isArray(e.days) && e.days.length > 0 && e.days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6) && typeof e.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(e.time); };
/** The first time after this moment */
export function next(every: Every, after: number): number {
  const d = new Date(after), [h, m] = every.time.split(':').map(Number);
  for (let i = 0; i < 8; i++) {
    const at = new Date(d.getFullYear(), d.getMonth(), d.getDate() + i, h, m);
    if (at.getTime() > after && every.days.includes(at.getDay())) return at.getTime();
  }
  return NaN;
}

/** What he promised to tell you, and when. Kept on this computer, so closing him loses nothing. */
export class Reminders {
  list: Reminder[] = [];
  onChange: () => void = () => {};
  private store: Pick<Storage, 'getItem' | 'setItem'> | null;

  constructor(store: Pick<Storage, 'getItem' | 'setItem'> | null) {
    this.store = store;
    try {
      const kept: unknown = JSON.parse(store?.getItem('reminders') ?? '[]');
      if (Array.isArray(kept)) this.list = kept.filter((r) => Number.isFinite(r?.at) && typeof r.text === 'string').slice(0, MAX).map((r) => ({ at: r.at, text: r.text, ...(isEvery(r.every) ? { every: r.every } : {}) }));
    } catch { /* start empty */ }
  }
  private keep() {
    this.list.sort((a, b) => a.at - b.at);
    try { this.store?.setItem('reminders', JSON.stringify(this.list)); } catch { /* storage may be off */ }
    this.onChange();
  }
  /** False when it makes no sense: too long ago, too far away, or too many. */
  add(at: number, text: string, now = Date.now()): boolean {
    if (!text.trim() || !Number.isFinite(at) || at < now - 60_000 || at > now + FARTHEST || this.list.length >= MAX) return false;
    this.list.push({ at, text: text.trim().slice(0, 300) });
    this.keep();
    return true;
  }
  /** Again and again, until you remove it. Asking twice for the same one keeps one. */
  repeat(every: Every, text: string, now = Date.now()): Reminder | null {
    const say = text.trim().slice(0, 300), days = [...new Set(every.days)].sort();
    if (!say || !isEvery(every)) return null;
    const old = this.list.find((r) => r.every && r.text === say && r.every.time === every.time && `${r.every.days}` === `${days}`);
    if (old) return old;
    if (this.list.length >= MAX) return null;
    const r: Reminder = { at: next({ days, time: every.time }, now), text: say, every: { days, time: every.time } };
    this.list.push(r);
    this.keep();
    return r;
  }
  /** He has said it. One that repeats waits for its next time. What was missed meanwhile, he says only once. */
  said(r: Reminder, now = Date.now()) {
    if (!r.every) return void this.remove(r);
    r.at = next(r.every, now);
    this.keep();
  }
  remove(r: Reminder) { const i = this.list.indexOf(r); if (i < 0) return false; this.list.splice(i, 1); this.keep(); return true; }
  /** The next one whose time has come. It stays in the list until he has really said it. */
  due(now = Date.now()): Reminder | null {
    // Your clock may have changed since it was worked out. One that is already due stays due.
    const moved = this.list.filter((r) => r.every && r.at > now && r.at !== next(r.every, now));
    if (moved.length) { for (const r of moved) r.at = next(r.every!, now); this.keep(); }
    return this.list[0] && this.list[0].at <= now ? this.list[0] : null;
  }
}

/** Short for today, with the day for any other. */
export function when(at: number, language: 'en' | 'fr', now = Date.now()): string {
  const d = new Date(at), place = language === 'fr' ? 'fr-FR' : 'en-GB', time = d.toLocaleTimeString(place, { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date(now).toDateString() ? time : `${d.toLocaleDateString(place, { weekday: 'short', day: 'numeric', month: 'short' })}, ${time}`;
}

/** When it repeats, in words */
export function rhythm(e: Every, language: 'en' | 'fr'): string {
  const fr = language === 'fr', is = `${[...e.days].sort()}`, day = (d: number) => new Date(2027, 0, 3 + d).toLocaleDateString(fr ? 'fr-FR' : 'en-GB', { weekday: 'long' });
  // The week begins on Monday.
  const names = [...e.days].sort((a, b) => (a || 7) - (b || 7)).map(day), all = names.length > 1 ? `${names.slice(0, -1).join(', ')} ${fr ? 'et' : 'and'} ${names.at(-1)}` : names[0]!;
  const which = is === '0,1,2,3,4,5,6' ? (fr ? 'Tous les jours' : 'Every day') : is === '1,2,3,4,5' ? (fr ? 'En semaine' : 'Weekdays') : fr ? `Chaque ${all}` : `Every ${all}`;
  return `${which}, ${e.time}`;
}
/** The day only: its time already stands in the rhythm. */
const dayOf = (at: number, language: 'en' | 'fr', now: number) => (new Date(at).toDateString() === new Date(now).toDateString() ? (language === 'fr' ? "aujourd'hui" : 'today') : new Date(at).toLocaleDateString(language === 'fr' ? 'fr-FR' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short' }));
/** When he will say it: once, or how it repeats and the next time */
export const moment = (r: Reminder, language: 'en' | 'fr', now = Date.now()) => (r.every ? `${rhythm(r.every, language)} (${language === 'fr' ? 'prochain' : 'next'}: ${dayOf(r.at, language, now)})` : when(r.at, language, now));
