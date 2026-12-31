export type Reminder = { at: number; text: string };
const MAX = 30, FARTHEST = 370 * 86_400_000;

/** What he promised to tell you, and when. Kept on this computer, so closing him loses nothing. */
export class Reminders {
  list: Reminder[] = [];
  onChange: () => void = () => {};
  private store: Pick<Storage, 'getItem' | 'setItem'> | null;

  constructor(store: Pick<Storage, 'getItem' | 'setItem'> | null) {
    this.store = store;
    try {
      const kept: unknown = JSON.parse(store?.getItem('reminders') ?? '[]');
      if (Array.isArray(kept)) this.list = kept.filter((r) => Number.isFinite(r?.at) && typeof r.text === 'string').slice(0, MAX);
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
  remove(r: Reminder) { const i = this.list.indexOf(r); if (i < 0) return false; this.list.splice(i, 1); this.keep(); return true; }
  /** The next one whose time has come. It stays in the list until he has really said it. */
  due(now = Date.now()): Reminder | null { return this.list[0] && this.list[0].at <= now ? this.list[0] : null; }
}

/** Short for today, with the day for any other. */
export function when(at: number, language: 'en' | 'fr', now = Date.now()): string {
  const d = new Date(at), place = language === 'fr' ? 'fr-FR' : 'en-GB', time = d.toLocaleTimeString(place, { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date(now).toDateString() ? time : `${d.toLocaleDateString(place, { weekday: 'short', day: 'numeric', month: 'short' })}, ${time}`;
}
