import { afterAll, expect, test } from 'vitest';
import { buildPrompt } from '../server/prompt.ts';
import { moment, next, Reminders, type Every } from '../src/reminders.ts';
import { parseReply } from '../src/reply.ts';

const zone = process.env.TZ;
process.env.TZ = 'Europe/Paris';
afterAll(() => { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; });
const box = (start: string | null = null) => { let kept = start; return { getItem: () => kept, setItem: (_: string, v: string) => { kept = v; } }; };
const at = (d: number, h: number, m = 0, mo = 0) => new Date(2027, mo, d, h, m).getTime();
const DAILY: Every = { days: [0, 1, 2, 3, 4, 5, 6], time: '09:00' }, MONDAY: Every = { days: [1], time: '08:30' };
/** Lets the time pass minute by minute, and writes down what he says. closed: hours at which the app is not open */
function live(r: Reminders, from: number, to: number, open: (t: number) => boolean = () => true) {
  const said: string[] = [];
  for (let t = from; t <= to; t += 60_000) if (open(t)) for (let x = r.due(t); x; x = r.due(t)) { said.push(`${new Date(t).toLocaleString('sv-SE').slice(5, 16)} ${x.text}`); r.said(x, t); }
  return said;
}

test('every day at its time, once a day', () => {
  const r = new Reminders(box());
  r.repeat(DAILY, 'Stretch', at(1, 12));
  expect(live(r, at(1, 12), at(4, 12))).toEqual(['01-02 09:00 Stretch', '01-03 09:00 Stretch', '01-04 09:00 Stretch']);
});
test('every week only on its day, and on weekdays not at the weekend', () => {
  const r = new Reminders(box());
  r.repeat(MONDAY, 'Plan the week', at(1, 12));
  expect(live(r, at(1, 12), at(12, 12))).toEqual(['01-04 08:30 Plan the week', '01-11 08:30 Plan the week']);
  const w = new Reminders(box());
  w.repeat({ days: [1, 2, 3, 4, 5], time: '18:00' }, 'Stop', at(1, 12));
  expect(live(w, at(1, 12), at(5, 23)).map((s) => s.slice(0, 5))).toEqual(['01-01', '01-04', '01-05']);
});
test('it is there again after a restart, and comes once', () => {
  const store = box();
  new Reminders(store).repeat(DAILY, 'Stretch', at(1, 12));
  const r = new Reminders(store);
  expect(r.list).toHaveLength(1);
  expect(live(r, at(1, 12), at(2, 10))).toEqual(['01-02 09:00 Stretch']);
  expect(live(new Reminders(store), at(2, 10), at(3, 8))).toEqual([]);
});
test('missed while he was closed: once for each, then the next regular time', () => {
  const store = box(), first = new Reminders(store);
  first.repeat(DAILY, 'Stretch', at(1, 12));
  first.repeat(MONDAY, 'Plan', at(1, 12));
  first.add(at(3, 15), 'Call Marie', at(1, 12));
  const said = live(new Reminders(store), at(1, 12), at(7, 10), (t) => t >= at(6, 14));
  expect(said.slice(0, 3).sort()).toEqual(['01-06 14:00 Call Marie', '01-06 14:00 Plan', '01-06 14:00 Stretch']);
  expect(said.slice(3)).toEqual(['01-07 09:00 Stretch']);
});
test('removing one that repeats is for good, and the others stay', () => {
  const store = box(), r = new Reminders(store), daily = r.repeat(DAILY, 'Stretch', at(1, 12))!;
  r.repeat(MONDAY, 'Plan', at(1, 12));
  r.add(at(2, 10), 'Once', at(1, 12));
  r.remove(daily);
  const again = new Reminders(store);
  expect(again.list.map((x) => x.text)).toEqual(['Once', 'Plan']);
  expect(live(again, at(1, 12), at(4, 12))).toEqual(['01-02 10:00 Once', '01-04 08:30 Plan']);
});
test('it keeps its time of day when the clocks change, in both directions', () => {
  // Otherwise this would prove nothing.
  expect([at(27, 12, 0, 2), at(29, 12, 0, 2)].map((t) => new Date(t).getTimezoneOffset())).toEqual([-60, -120]);
  for (const [day, month] of [[27, 2], [30, 9]] as const) {
    const r = new Reminders(box());
    r.repeat(DAILY, 'x', at(day, 7, 0, month));
    expect(live(r, at(day, 7, 0, month), at(day + 2, 12, 0, month)).map((s) => s.slice(6, 11)), `${month}`).toEqual(['09:00', '09:00', '09:00']);
  }
  // 02:30 does not exist on that night, and comes twice on the other one. It is said once each time.
  const night: Every = { days: DAILY.days, time: '02:30' };
  for (const [day, month] of [[27, 2], [30, 9]] as const) { const r = new Reminders(box()); r.repeat(night, 'x', at(day, 12, 0, month)); expect(live(r, at(day, 12, 0, month), at(day + 2, 12, 0, month))).toHaveLength(2); }
});
test('old reminders still work, and a damaged rhythm never repeats', () => {
  const r = new Reminders(box(JSON.stringify([{ at: at(2, 9), text: 'old one' }, { at: at(2, 10), text: 'broken', every: { days: [9], time: '25:00' } }])));
  expect(live(r, at(1, 12), at(5, 12))).toEqual(['01-02 09:00 old one', '01-02 10:00 broken']);
  expect(r.list).toEqual([]);
  expect(next(MONDAY, at(4, 8, 30))).toBe(at(11, 8, 30));
  const same = new Reminders(box());
  expect(same.repeat(DAILY, 'x', at(1, 1))).toBe(same.repeat({ ...DAILY, days: [...DAILY.days].reverse() }, 'x', at(1, 2)));
  expect([same.repeat({ days: [], time: '09:00' }, 'x'), same.repeat({ days: [1], time: '9' }, 'x'), same.repeat(DAILY, ' ')]).toEqual([null, null, null]);
});
test('he sets them in words, and what is unclear never repeats and is never read aloud', () => {
  const every = (t: string) => parseReply(`[calm] Sure. ${t}`).remind[0]?.every;
  expect(parseReply('[calm] Sure. [remind daily 9:05: Stretch: both arms]')).toMatchObject({ body: 'Sure.', remind: [{ every: { days: DAILY.days, time: '09:05' }, text: 'Stretch: both arms' }] });
  expect(every('[remind weekdays 18:00: Stop]')?.days).toEqual([1, 2, 3, 4, 5]);
  expect(every('[remind monday, thursday 08:30: Plan]')?.days).toEqual([1, 4]);
  expect(every('[remind every lundi at 08:30: Plan]')?.days).toEqual([1]);
  for (const t of ['[remind monthly 09:00: Rent]', '[remind sometimes: x]', '[remind daily: x]', '[remind daily 29:00: x]']) { const p = parseReply(`[calm] Sure. ${t}`); expect(p.body, t).toBe('Sure.'); expect(p.remind[0]?.every, t).toBeUndefined(); expect(new Reminders(box()).add(p.remind[0]!.at!, p.remind[0]!.text)).toBe(false); }
  expect(every('[remind at 2027-01-04 09:05: Meeting]')).toBeUndefined();
  expect(parseReply('[calm] Sure. [remind monday 09:').body).toBe('Sure.');
});
test('the list and what he knows show the rhythm and the next time', () => {
  const r = new Reminders(box()), now = at(1, 12);
  r.repeat(MONDAY, 'Plan', now); r.repeat(DAILY, 'Stretch', now); r.repeat({ days: [1, 2, 3, 4, 5], time: '18:00' }, 'Stop', now); r.repeat({ days: [0, 4, 1], time: '10:00' }, 'Water', now); r.add(at(1, 20), 'Once', now);
  expect(r.list.map((x) => moment(x, 'en', now))).toEqual(['Weekdays, 18:00 (next: today)', '20:00', 'Every day, 09:00 (next: Sat 2 Jan)', 'Every Monday, Thursday and Sunday, 10:00 (next: Sun 3 Jan)', 'Every Monday, 08:30 (next: Mon 4 Jan)'].map((s) => expect.stringMatching(new RegExp(s.replace(/[()]/g, '\\$&').replace(/(Sat|Sun|Mon) (\d)/g, '$1,? $2')))));
  expect(moment(r.list[4]!, 'fr', now)).toContain('Chaque lundi, 08:30');
  expect(buildPrompt({ language: 'en', turns: [{ role: 'user', text: 'Hi' }], files: [], images: [], senses: { camera: false, screen: false }, noticed: [], computer: null, reminders: r.list.map((x) => ({ when: moment(x, 'en', now), text: x.text })) }, 'B').system).toContain('5. Every Monday, 08:30');
});
