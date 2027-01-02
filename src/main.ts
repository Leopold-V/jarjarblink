import { AccountView } from './account.ts';
import { Review } from './review.ts';
import { Sounds } from './chime.ts';
import type { Glance, GlanceRequest } from '../server/glance.ts';
import type { ChatRequest, Turn } from '../server/types.ts';
import { think, BrainError } from './brain.ts';
import { judge } from './cut.ts';
import { Desk } from './desk.ts';
import { Camera, SharedScreen, type Sight } from './eyes.ts';
import { Face } from './face.ts';
import { noteItem, readItem, type TableItem } from './files.ts';
import { Passage } from './passage.ts';
import { Reach } from './reach.ts';
import { nameOf, slips, textOf, type Handed, type Slip } from './shelf.ts';
import { isNo, isYes, wording, type Needs } from './cards.ts';
import { pointsAt, ring } from './point.ts';
import type { Hint, KeptGuide } from './guide.ts';
import { KeptGuides } from './guides.ts';
import { Guide } from './show.ts';
import { covers, small, StepWatch } from './steps.ts';
import { moment, Reminders, when, type Reminder } from './reminders.ts';
import { sayPulls, type PullNews } from './pulls.ts';
import { Notes } from './memory.ts';
import { belongs, Facts, Hands, Lips, Posture, Smile } from './person.ts';
import { Grab, Manners, Presence, Swing } from './presence.ts';
import { MAX_SHOWS, parseReply, takeSentences, type Drawing, type Show, type Mood } from './reply.ts';
import { FEEL, settingsPanel, tuneOf, type Settings } from './settings.ts';
import { handsIn, sketch, Watcher } from './watch.ts';
import { Ears, Mouth, type Lang } from './voice.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const ui = { face: $('face'), say: $('say'), stage: $('stage'), home: $('home'), log: $('log'), items: $('items'), note: $('note'), text: $<HTMLTextAreaElement>('text'), mic: $('mic'), cam: $('cam'), screen: $('screen'), drop: $('drop'), lang: $<HTMLSelectElement>('lang'), view: $('view'), preview: $<HTMLVideoElement>('preview'), sees: $('sees'), watch: $('watch'), live: $('live') };

const LINES = {
  en: { keep: 'Shall I remember how this goes, so I can show you again another day?', keepTitle: 'Keep this guide?', keepWhat: 'I write down the steps, not what you typed.', kept: "Kept. Ask me to show you again whenever you like.", unkept: "I couldn't write that down, so I haven't kept it.", share: 'Share your whole screen first, then I can show you.', may: 'Do you want me to look at that?', hello: 'Good to see you. What are we working on?', there: 'Good to see you.', back: 'Welcome back.', cant: "I can't open that kind of file yet.", big: 'That file is too large for me.', noted: 'Noted.', yes: 'Yes', no: 'No', press: 'For this one, please press the button. I might have misheard.', sample: 'This is how I sound now.', off: "My computer didn't start, so I couldn't do that one.", docker: 'My computer needs Docker, and it is not running. Start Docker Desktop, then ask me again.', reminds: 'Reminder', pulls: 'News from your pull requests', hands: 'For you', copy: 'Copy', copied: 'Copied', ok: 'Got it', later: 'In 10 minutes', answer: 'Answer', look: 'See his screen', changes: 'See every change', yourAnswer: 'Your answer', text: 'Text', asks: 'He has a question', done: 'He is done', trouble: 'It did not work out', show: '(I am holding something up to the camera. Look, then say in one sentence what is useful about it for our work, or ask one short question. If it is nothing in particular, say so briefly.)' },
  fr: { keep: "Je retiens comment on fait, pour te le remontrer un autre jour ?", keepTitle: 'Garder ce guide ?', keepWhat: "Je note les étapes, pas ce que tu as tapé.", kept: "C'est noté. Demande-moi de te le remontrer quand tu veux.", unkept: "Je n'ai pas réussi à le noter, donc je n'ai rien gardé.", share: "Partage d'abord tout ton écran, et je pourrai te montrer.", may: 'Tu veux que je regarde ?', hello: 'Content de te voir. On travaille sur quoi ?', there: 'Content de te voir.', back: 'Bon retour.', cant: 'Je ne sais pas encore ouvrir ce type de fichier.', big: 'Ce fichier est trop lourd pour moi.', noted: "C'est noté.", yes: 'Oui', no: 'Non', press: "Pour ça, appuie sur le bouton, s'il te plaît. J'ai pu mal entendre.", sample: 'Voilà comment je parle maintenant.', off: "Mon ordinateur n'a pas démarré, alors je n'ai pas pu m'en occuper.", docker: "Mon ordinateur a besoin de Docker, et il n'est pas lancé. Démarre Docker Desktop, puis redemande-moi.", reminds: 'Rappel', pulls: 'Nouvelles de tes pull requests', hands: 'Pour toi', copy: 'Copier', copied: 'Copié', ok: 'Compris', later: 'Dans 10 minutes', answer: 'Répondre', look: 'Voir son écran', changes: 'Tout voir', yourAnswer: 'Ta réponse', text: 'Texte', asks: 'Il a une question', done: 'Il a fini', trouble: 'Ça n’a pas marché', show: '(Je montre quelque chose à la caméra. Regarde, puis dis en une phrase ce qui est utile pour notre travail, ou pose une seule question courte. Si ce n’est rien de particulier, dis-le brièvement.)' },
};
const PROBLEMS: Record<string, string> = {
  no_key: 'I have no Nebius key yet. Add NEBIUS_API_KEY to the .env file and restart.',
  bad_key: 'Nebius refused the key in the .env file.',
  no_credit: 'The Nebius account is out of credit.',
  not_logged_in: 'Claude is not logged in on this computer. Run "claude" in a terminal, log in, then try again.',
  busy: 'I need a short break: the usage limit was reached. Try again in a moment.',
  failed: "I couldn't think just now. The terminal shows why.",
};

/** `lang` is what he speaks, `yours` what you speak. He answers in English unless you choose French. */
let lang: Lang = 'en', yours: Lang = 'en';
function languages(choice: string) {
  lang = choice === 'fr' ? 'fr' : 'en';
  yours = choice === 'en' ? 'en' : 'fr';
  ui.lang.value = choice;
}
{
  let kept: string | null = null;
  try { kept = localStorage.getItem('languages'); } catch { /* storage may be off */ }
  languages(kept === 'en' || kept === 'fr' || kept === 'fr-en' ? kept : navigator.language.startsWith('fr') ? 'fr-en' : 'en');
}

const desk = new Desk($('monitor')), notes = new Notes($('notes')), kept = new KeptGuides($('guides'), $('openedGuide')), account = new AccountView($('github'), $('githubSum'));
const face = new Face(ui.face), mouth = new Mouth(), ears = new Ears(), camera = new Camera(), screen = new SharedScreen();
const turns: Turn[] = [];
let store: Storage | null = null;
try { store = localStorage; } catch { /* storage may be off */ }
const reminders = new Reminders(store);
const table: TableItem[] = [];
let current: AbortController | null = null;
let spoken: string[] = [];
let askedAt = -Infinity;
let offeredAt = -Infinity;
let lastActive = performance.now();
let live = false;
let spokeAt = -Infinity;
const noticed: { text: string; at: number }[] = [];

const sounds = new Sounds();
/** In the simple view a note is shown for a while, once he has finished talking. */
let noteLeft = 0;
const note = (t: string) => { ui.note.textContent = t; noteLeft = t ? 6500 : 0; };
const press = (b: HTMLElement, on: boolean, label: string) => { b.setAttribute('aria-pressed', String(on)); b.textContent = b.title = label; };
const rest = () => { face.phase = ears.on && ui.mic.textContent === 'Listening' ? 'listening' : 'idle'; };

function log(kind: 'you' | 'him' | 'event', text: string, picture?: string) {
  const li = document.createElement('li');
  li.className = kind;
  li.textContent = text;
  if (picture) { const img = new Image(); img.src = picture; img.alt = text; li.append(img); }
  ui.log.append(li);
  li.scrollIntoView({ block: 'end' });
  return li;
}
/** Consecutive messages from you become one, because models expect turns to alternate. */
function remember(role: Turn['role'], text: string) {
  const last = turns.at(-1);
  if (last?.role === role) last.text += '\n' + text;
  else turns.push({ role, text });
}

/** What he said lately, to recognise his own voice when the microphone picks it up. */
let lastSaid = '', echoes = 0, duckTimer = 0;
/** Only in the desktop app, where he can go anywhere on your screen */
const guide = window.buddyApp ? new Guide(window.buddyApp, screen) : null;
if (guide) {
  guide.busy = () => !!current;
  setInterval(() => void follow(), 150);
  guide.onChange = (out) => { face.lent = out; page.toggle('pointing', out); if (out) face.set('focused'); };
  guide.onLost = (what) => log('event', `He could not find the exact place: ${what}`);
  window.buddyApp!.onThere((x, y) => { guide.there(); face.lookAt(x, y, 6000); sounds.play('lock'); });
}
/** Waits for it, but not longer than this */
const soon = (what: Promise<unknown>, ms: number) => Promise.race([what, new Promise((r) => setTimeout(r, ms))]);
/** He can only fly in the small view, and the big one would cover what he wants to see. */
async function stepAside() {
  if (!window.buddyApp || page.contains('simple')) return;
  simple(true);
  await new Promise((r) => setTimeout(r, 700));
}
/* Step by step: he shows one thing, waits until you have done it, looks again, and shows the next. */
/** shown: what could be kept of it. kept: the guide it repeats. keep: you asked him to keep it */
let walk: { goal: string; steps: string[]; looks: number; movedAt: number; shown: Hint[]; kept: KeptGuide | null; keep: boolean } | null = null;
/** The last guide that reached its goal, in case you want him to keep it */
type Way = { goal: string; shown: Hint[] };
let lastWalk: Way | null = null;
const steps = new StepWatch();
/** The picture he answered to */
let seenAs: HTMLCanvasElement | null = null;
async function looked() {
  if (!guide) return;
  const picture = screen.copy(), video = screen.picture, now = performance.now(), place = guide.at;
  if (!picture || !video) return;
  // Made small from the video itself, like all later ones: made from the copy, every letter would look a little different.
  const base = small(video);
  seenAs = picture;
  steps.looked(base, [], now);
  const him = await window.buddyApp!.where().catch(() => null);
  if (seenAs === picture) steps.looked(base, covers(him, place), now);
}
function startWalk(goal: string, from: KeptGuide | null = null) {
  walk = { goal, steps: [], looks: 0, movedAt: performance.now(), shown: [], kept: from, keep: false };
  guide!.patient = true;
  log('event', `He guides you: ${goal}`);
  note(lang === 'fr' ? 'Il te suit pas à pas : une image part à l\'IA quand ton écran change. Dis « arrête » pour finir.' : 'He follows along: a picture goes to the AI when your screen changes. Say "stop" to end.');
}
function endWalk(why: string) {
  if (!walk) return;
  walk = null;
  seenAs = null;
  guide!.patient = false;
  log('event', why);
}
let following = false;
/** He is saying a step out loud */
let explaining = false;
async function follow() {
  if (!walk || !guide || !seenAs || following) return;
  if (!screen.on) { endWalk('He stopped guiding: the screen is no longer shared'); guide.end(); return; }
  following = true;
  const him = await window.buddyApp!.where().catch(() => null);
  following = false;
  const video = screen.picture, now = performance.now();
  if (!walk || !seenAs || !video?.videoWidth) return;
  const seen = steps.update(small(video), covers(him, guide.at), guide.changedSince(seenAs, steps.then), now);
  if (seen === 'gone' && !current) guide.pause();
  // He lets you finish talking or typing to him. He stops explaining a step that you have already done.
  if (seen === 'look' && (!current || (steps.large && explaining)) && !desk.waiting && now - typedAt > 2000 && now - heardAt > 1500) {
    if (++walk.looks > 80) { endWalk('He stopped guiding: that took very many looks'); guide.end(); return; }
    walk.movedAt = now;
    void turn('(No words from me: my screen has changed. A new picture is attached.)', 'He saw that your screen changed', { light: true, step: true });
  } else if (now - walk.movedAt > 600_000 && !current) { endWalk('He stopped guiding: nothing happened for ten minutes'); guide.end(); }
}
let endedAt = -Infinity, answeredAt = -Infinity;
/** He has stopped talking. */
function silent() { if (spoken.length) endedAt = performance.now(); spoken = []; goOn(); }
/** His voice is back to normal, after you talked over him. */
function goOn() { clearTimeout(duckTimer); mouth.duck(false); mouth.hold(false); }

/** Stops him mid-sentence. He remembers only what he had time to say. */
/** thread: what happens to his thread. While he guides you he stays near for the next step. */
function interrupt(thread: 'back' | 'keep' = 'back') {
  if (thread === 'back') { if (walk) guide?.pause(); else guide?.end(); }
  if (!current) return;
  current.abort();
  current = null;
  mouth.stop();
  if (spoken.length) remember('assistant', spoken.join(' ') + ' (interrupted)');
  silent();
  ears.resume();
  rest();
}

async function say(text: string, mood: Mood | null, begins: () => void = () => {}, ready?: () => Promise<unknown>) {
  await mouth.say(text, lang, () => {
    ears.pause();
    if (mood) face.set(mood);
    face.phase = 'speaking';
    spokeAt = performance.now();
    lastSaid = `${lastSaid} ${text}`.slice(-300);
    ui.say.textContent = text;
    spoken.push(text);
    begins();
  }, ready);
}

/** A job that waits for his computer to switch on */
/** Jobs that wait until he is done with this one */
const line: string[] = [];
let queued: string | null = null, whyOff = '';
/**
 * Starts a job, or adds to the one he is doing. His computer switches on by itself.
 * waiting: this job was already in line before any failure, so starting it is no refusal of the offer to go on.
 * A job chosen now, instead of going on with the unfinished one, ends that offer.
 */
async function begin(job: string | null, extra: string | null, waiting = false) {
  const more = extra ?? job!;
  if (queued) { queued += `\nAlso: ${more}`; log('event', `He took note: ${more}`); return; }
  if (desk.job && (await desk.tell(more))) { log('event', `He took note: ${more}`); return; }
  if (job !== null && !waiting) desk.forgetUnfinished();
  // The job ended just before your words arrived: they become the next one.
  const unfinished = job === null ? desk.unfinished : null;
  // After a problem, your words let him go on where he was.
  let task = job ?? (unfinished !== null ? `${unfinished}\nAlso: ${more}` : `${more} (this adds to the job you have just finished: its files are in the Shared folder)`);
  if (!desk.ready) {
    queued = task;
    startDesk();
    await desk.open();
    if (!queued) return;
    task = queued;
    queued = null;
    if (!desk.ready) { line.length = 0; log('event', 'He could not start the job'); desk.onEvent({ kind: 'failed', text: /^Docker/.test(whyOff) ? LINES[lang].docker : LINES[lang].off }); return; }
  }
  const ok = await (unfinished !== null ? desk.start(unfinished, lang, tuneOf(settings), task.slice(unfinished.length).trim()) : desk.start(task, lang, tuneOf(settings)));
  sounds.play(ok ? 'start' : 'trouble');
  log('event', ok ? `He started a job: ${task}` : 'He could not start the job');
}

/** When you began to say what he answers now. Null when you typed it. */
let saidFrom: number | null = null, talkFrom: number | null = null, talkingNow = false, quietAt = -Infinity;

async function turn(text: string, shown = text, { look = false, light = false, step = false, again = false } = {}) {
  // Saying yes after he asked to look is enough.
  if (!look && camera.on && performance.now() - offeredAt < 20_000 && /^\W*(oui|ouais|ok|okay|vas-y|d.accord|bien s.r|yes|yeah|yep|sure|go ahead|please)\b/i.test(text)) { text = `${text} ${LINES[lang].show}`; look = true; }
  offeredAt = -Infinity;
  // His thread stays out during a look of his own: perhaps nothing needs to change.
  interrupt(step ? 'keep' : 'back');
  lastActive = performance.now();
  explaining = false;
  const since = saidFrom;
  saidFrom = null;
  // Asked now, because the mouse moves on while he thinks.
  const aimed = step || !screen.on ? null : window.buddyApp?.pointed(since === null ? 20_000 : performance.now() - since + 700, since === null).catch(() => null);
  const mine = (current = new AbortController()), before = turns.map((t) => ({ ...t }));
  remember('user', text);
  if (!step) log(shown === text ? 'you' : 'event', shown);
  // For a quick remark he keeps the expression he already has.
  if (!light) { face.set('thinking'); face.phase = 'thinking'; }
  // With the setting off he hears nothing until he has answered. Otherwise `heard` decides what may cancel the answer.
  ears.pause();
  const extra: ChatRequest['images'] = [];
  const senses = { camera: camera.on, screen: screen.on };
  if (look) {
    const shot = camera.snapshot();
    senses.camera = false;
    if (shot) { extra.push({ label: 'camera', dataUrl: shot }); log('event', 'He looked through the camera', shot); face.sign('lens', 1600); }
  }
  // With live vision he already sees, so he doesn't have to ask for a picture first.
  if (live && camera.on && !look) { const shot = camera.glimpse(); if (shot) { senses.camera = false; extra.push({ label: 'camera', dataUrl: shot }); } }
  // While he guides you he always answers to what is on your screen now.
  if (walk && screen.on) { const shot = screen.snapshot(); if (shot) { void looked(); senses.screen = false; extra.push({ label: 'screen', dataUrl: shot }); } }
  let reply = '', offer = false;
  /** Only what you say yourself may give him work or change his notes: never a picture, and never the text of a kept guide. */
  let inert = step || again;
  try {
    // You may have changed the file yourself.
    if (notes.on) await notes.refresh();
    if (guide && !step) await kept.refresh();
    if (mine !== current) return;
    const canShow = screen.on && !!(await window.buddyApp?.canShow().catch(() => false)), spot = (await aimed) ?? null;
    if (mine !== current) return;
    /** A close-up of what you point at. It goes along with the picture of your screen. */
    const point = () => {
      const whole = spot && !extra.some((x) => x.label === 'pointed') ? screen.copy() : null;
      const shot = whole && spot ? screen.closeUp(whole, spot.x, spot.y, .28, ring).picture : null;
      if (shot) { extra.push({ label: 'pointed', dataUrl: shot }); log('event', 'He looked where your mouse is', shot); }
    };
    // "What's this?" says by itself that he has to look. That saves him the time to ask for it.
    if (spot && canShow && pointsAt(text)) {
      await stepAside();
      if (mine !== current) return;
      const shot = extra.some((x) => x.label === 'screen') ? null : screen.snapshot();
      if (shot) { void looked(); senses.screen = false; extra.push({ label: 'screen', dataUrl: shot }); face.sign('lens', 1600); }
      point();
    }
    const mayKeep = !!guide && notes.on, ways = [...kept.list], known = notes.list, promised = [...reminders.list];
    // He may ask to look once at the camera and once at the screen before answering.
    for (let looks = 0; looks < 4; looks++) {
      const places: { show: Show; where: ReturnType<Guide['find']> }[] = [];
      let whole: HTMLCanvasElement | null = null, tour: Promise<void> = Promise.resolve();
      /** One place after the other. None is skipped because the next one is already due. */
      const visit = (list: typeof places) => {
        tour = tour.then(async () => {
          for (const x of list) {
            if (mine !== current) return;
            await guide!.settled();
            if (mine !== current) return;
            await guide!.show(x.show, x.where, stepAside, whole);
          }
        });
      };
      let shown = 0, drawn = false, next = 0, talks: Promise<void>[] = [], bubble: HTMLElement | null = null;
      let begun = false;
      const hear = (raw: string, final: boolean) => {
        if (mine !== current) return;
        const p = parseReply(raw);
        if (p.waiting || p.look || p.wait || (p.again && !p.body.trim())) return;
        // Only now is it certain that he has something to say about the change.
        if (step && !begun) { begun = true; log('event', 'He saw that your screen changed', extra.find((x) => x.label === 'screen')?.dataUrl); guide?.pause(); }
        if (p.draw && !drawn) { drawn = true; face.sign(p.draw, 1900); }
        // He looks for each place at once, so he is there when he speaks about it.
        if (guide && canShow) for (const x of p.shows.slice(places.length, MAX_SHOWS)) {
          whole ??= screen.copy();
          // He sets off at once towards the first one, while the exact place is still being found.
          if (!places.length && page.contains('simple')) guide.approach(x);
          places.push({ show: x, where: guide.find(x, whole) });
        }
        const got = takeSentences(p.body, next, final);
        let from = next;
        next = got.next;
        bubble ??= log('him', '');
        bubble.textContent = p.body;
        bubble.scrollIntoView({ block: 'end' });
        for (const [i, s] of got.sentences.entries()) {
          from = Math.max(from, p.body.indexOf(s, from)) + s.length;
          const mark = final && i === got.sentences.length - 1 ? Infinity : from, mineToo = places.slice(shown).filter((x) => x.show.at < mark);
          // He starts talking at once. After that, his words and his thread wait for each other, but never for long.
          const first = !shown;
          shown += mineToo.length;
          talks.push(mineToo.length ? say(s, p.mood, () => visit(mineToo), first ? undefined : () => soon(Promise.all([tour.then(() => guide!.settled()), mineToo[0]!.where]), 12_000)) : say(s, p.mood));
        }
        // A place after his last words
        if (final && shown < places.length) { const rest = places.slice(shown); shown = places.length; talks.push(Promise.all(talks).then(() => visit(rest))); }
      };
      const pictures = table.filter((i) => i.kind === 'image').slice(-3).map((i) => ({ label: i.name, dataUrl: i.dataUrl }));
      const raw = await think({
        language: lang, tune: tuneOf(settings), turns, senses, ...(notes.on ? { notes: known.map((n) => n.text) } : {}), noticed: noticed.map((n) => `${ago(n.at)}: ${n.text}`),
        computer: queued ? { job: queued, doing: 'switching your computer on', files: [], starting: true } : desk.ready ? { job: desk.job, doing: desk.doing, files: desk.files.map((f) => f.name), next: line, unfinished: desk.unfinished } : null,
        reminders: promised.map((x) => ({ when: moment(x, 'en'), text: x.text })),
        files: table.filter((i) => i.kind === 'text').map(({ name, text }) => ({ name, text })),
        images: [...pictures, ...extra], canShow, ...(spot && extra.some((x) => x.label === 'pointed') ? { pointing: spot } : {}), couldShow: !!window.buddyApp, ...(step && walk ? { step: true } : {}), ...(walk ? { guide: { goal: walk.goal, steps: walk.steps, ...(walk.kept ? { kept: walk.kept.foreign && !inert ? { ...walk.kept, steps: [] } : walk.kept } : {}) } } : {}),
        ...(mayKeep ? { guides: { keepable: !!(walk || lastWalk), list: ways.map((g) => ({ name: g.name, goal: g.foreign ? '' : g.goal })) } } : {}),
      }, mine.signal, (soFar) => hear(soFar, false));
      if (mine !== current) return;
      const p = parseReply(raw);
      if (p.look) {
        if (p.look === 'screen' && canShow) await stepAside();
        if (mine !== current) return;
        const shot = p.look === 'camera' ? camera.snapshot() : p.look === 'screen' ? screen.snapshot() : await desk.picture();
        if (mine !== current) return;
        if (p.look === 'screen') void looked();
        if (p.look !== 'computer') senses[p.look] = false;
        if (shot) { face.sign('lens', 1600); extra.push({ label: p.look, dataUrl: shot }); log('event', p.look === 'camera' ? 'He looked through the camera' : p.look === 'screen' ? 'He looked at your screen' : 'He looked at his own screen', shot); }
        if (shot && p.look === 'screen') point();
        continue;
      }
      if (p.wait || (step && !p.body.trim() && !p.guided)) {
        // Nothing to say. It leaves no trace in the conversation.
        steps.result(false);
        if (step) turns.splice(0, turns.length, ...before);
        silent();
        current = null;
        ears.resume();
        rest();
        return;
      }
      const way = p.again && mayKeep && !inert ? ways[p.again - 1] : null;
      if (way && canShow) {
        inert = true;
        await stepAside();
        if (mine !== current) return;
        begunAgain(way);
        const shot = screen.snapshot();
        void looked();
        senses.screen = false;
        for (let i = extra.length - 1; i >= 0; i--) if (extra[i]!.label === 'screen') extra.splice(i, 1);
        if (shot) { extra.push({ label: 'screen', dataUrl: shot }); log('event', 'He looked at your screen', shot); face.sign('lens', 1600); }
        continue;
      }
      hear(raw, true);
      reply = p.body.trim();
      if (p.again && !reply) hear((reply = LINES[lang].share), true);
      if (p.guide && guide && canShow && !walk) { startWalk(p.guide); if (!extra.some((x) => x.label === 'screen')) void looked(); }
      if (walk && reply) explaining = true;
      if (walk && reply) { walk.shown.push({ say: reply, what: p.shows.map((x) => x.what).join(', ') }); walk.steps.push(reply); steps.result(true); walk.movedAt = performance.now(); }
      if (p.keep && !inert && mayKeep) { if (walk && !p.guided) { walk.keep = true; log('event', 'He will keep this guide when you are done'); } else if (!walk && lastWalk) void keepGuide(lastWalk); }
      if (p.guided && walk) {
        const { goal, shown, kept: from, keep } = walk;
        endWalk(p.reached ? 'He has guided you to the end' : 'He stopped guiding');
        if (p.reached) {
          face.sign('check', 1800);
          lastWalk = { goal, shown };
          if ((keep || (p.keep && !inert)) && mayKeep) void keepGuide(lastWalk);
          // Worth keeping only when there was a way to remember, and not again when he had it already.
          else offer = mayKeep && !from && shown.filter((s) => s.what).length >= 3;
        } else if (keep) log('event', 'He did not keep it, because you stopped before the end');
      }
      // From here on, only your own words count.
      if (inert) Object.assign(p, { job: null, tell: null, next: null, stop: false, remember: [], forget: [], remind: [], unremind: [] });
      if (notes.on) for (const { section, text } of p.remember) void notes.change({ op: 'add', section, text, byHimself: true }).then((kept) => { if (kept) { log('event', `He will remember: ${text}`); face.sign('check', 1300); } });
      if (notes.on) for (const n of p.forget) { const old = known[n - 1]; if (old) void notes.change({ op: 'forget', text: old.text }).then((gone) => { if (gone) log('event', `He forgot: ${old.text}`); }); }
      if (!reply && (p.remember.length || p.forget.length)) hear((reply = LINES[lang].noted), true);
      for (const x of p.remind) {
        if (x.every) { const r = reminders.repeat(x.every, x.text); log('event', r ? `Reminder, ${moment(r, lang)}: ${r.text}` : 'He could not set that reminder'); continue; }
        const at = x.minutes !== null ? Date.now() + x.minutes * 60_000 : x.at!;
        log('event', reminders.add(at, x.text) ? `Reminder for ${when(at, lang)}: ${x.text}` : 'He could not set that reminder: its time is not possible');
      }
      for (const n of p.unremind) { const old = promised[n - 1]; if (old && reminders.remove(old)) log('event', `Reminder dropped: ${old.text}`); }
      if (p.next) { if (desk.job || queued) { line.push(p.next); log('event', `After this job: ${p.next}`); } else void begin(p.next, null); }
      if (p.stop) { queued = null; line.length = 0; void desk.stopJob(); }
      if (p.job || p.tell) void begin(p.job, p.tell);
      await Promise.all(talks);
      // With several places, he is only done when he has shown the last one.
      if (places.length > 1) await soon(tour, 12_000);
      if (mine === current) explaining = false;
      break;
    }
    if (mine !== current) return;
    if (!reply) throw new BrainError('failed');
    remember('assistant', reply);
    if (/\?["»”)]*$/.test(reply)) askedAt = performance.now();
  } catch (e) {
    if (mine !== current) return;
    mouth.stop();
    const problem = PROBLEMS[e instanceof BrainError ? e.code : 'failed'] ?? PROBLEMS.failed!;
    face.set('worried');
    ui.say.textContent = problem;
    sounds.play('trouble');
    log('event', problem);
  }
  silent();
  current = null;
  lastActive = answeredAt = performance.now();
  ears.resume();
  rest();
  if (offer && lastWalk) void offerKeep(lastWalk);
}

/* ---------- guides he keeps ---------- */
/** The same guide again. He follows what is on your screen now: the steps he kept are only hints. */
function begunAgain(g: KeptGuide) {
  if (walk) endWalk('He stopped guiding');
  // The words of somebody else never become part of his instructions.
  startWalk(g.foreign ? 'what the guide in the message is for' : g.goal, g);
}
kept.onStart = async (g) => {
  if (current) interrupt();
  if (!guide || !screen.on || !(await window.buddyApp?.canShow().catch(() => false))) { note(LINES[lang].share); return void quip(LINES[lang].share, 'calm'); }
  $('tuneClose').click();
  await stepAside();
  if (current) return;
  begunAgain(g);
  void turn('(I started a guide that you kept. A picture of my screen is attached: show me the first step.)', `You started a guide: ${g.name}`, { again: true });
};
kept.onKept = (g) => { sounds.play('done'); log('event', `You gave him a guide: ${g.name}`); };
$('openGuide').addEventListener('click', () => $('guideFile').click());
$('guideFile').addEventListener('change', () => { const box = $<HTMLInputElement>('guideFile'), file = box.files?.[0]; if (file) void kept.open(file); box.value = ''; });
let keepAsked = -Infinity, toKeep: Way | null = null;
/** Asked once. Without a yes, nothing is written down. */
async function offerKeep(w: Way) {
  toKeep = w;
  tell('keep', LINES[lang].keepWhat, []);
  // You may say yes before he has finished asking.
  remember('assistant', LINES[lang].keep);
  keepAsked = performance.now();
  await quip(LINES[lang].keep, 'curious');
}
function closeKeep() {
  for (let i = later.length - 1; i >= 0; i--) if (later[i]!.kind === 'keep') later.splice(i, 1);
  if (news?.kind === 'keep') heardNews();
}
function answerKeep(yes: boolean) {
  const w = toKeep;
  toKeep = null;
  closeKeep();
  if (!w) return;
  if (yes) void keepGuide(w, true); else { log('event', 'He did not keep the guide'); face.play('nod'); }
}
async function keepGuide(w: Way, aloud = false) {
  toKeep = null;
  closeKeep();
  const g = await kept.keep(w.goal, w.shown, lang);
  log('event', g ? `He kept a guide: ${g.name}. It is in the settings.` : 'He could not write the guide down, so nothing was kept');
  if (g) face.sign('check', 1300);
  if (!g || aloud) void quip(g ? LINES[lang].kept : LINES[lang].unkept, g ? 'happy' : 'worried');
}

const ago = (at: number) => { const s = (performance.now() - at) / 1000; return s < 90 ? `${Math.round(s)} s ago` : `${Math.round(s / 60)} min ago`; };

/** A short line of his own that costs no AI call. */
async function quip(text: string, mood: Mood) {
  if (current) return;
  const mine = (current = new AbortController());
  await say(text, mood);
  if (mine !== current) return;
  silent();
  current = null;
  ears.resume();
  rest();
}

/** What you say goes to his question first, if a job is waiting for your answer. */
function hearYou(text: string, shown = text) {
  const needs = desk.needs;
  // A short yes or no right after he asked whether to keep a guide
  if (toKeep && !desk.waiting && performance.now() - keepAsked < 30_000 && text.trim().split(/\s+/).length <= 5 && (isYes(text) || isNo(text))) {
    interrupt();
    log(shown === text ? 'you' : 'event', shown);
    remember('user', text);
    return answerKeep(isYes(text));
  }
  // You talk about something else now: a later "yes" means something else too. His card stays.
  keepAsked = -Infinity;
  if (needs && isNo(text)) { interrupt(); log(shown === text ? 'you' : 'event', shown); face.play('nod'); return void desk.decide(needs.id, false); }
  if (needs && isYes(text)) { interrupt(); log(shown === text ? 'you' : 'event', shown); return void quip(LINES[lang].press, 'calm'); }
  // While a sign-in is open, other words are for him, not an answer to the card.
  if (!desk.waiting || needs?.kind === 'signin') return void turn(text, shown);
  interrupt();
  log(shown === text ? 'you' : 'event', shown);
  remember('user', text);
  face.play('nod');
  void desk.answer(text);
}

/* ---------- typing and clicking ---------- */
$('form').addEventListener('submit', (e) => {
  e.preventDefault();
  const t = ui.text.value.trim();
  if (!t) return;
  ui.text.value = '';
  sounds.play('sent');
  hearYou(t);
});
// Enter sends, Shift and Enter begin a new line. While a letter is being composed, Enter belongs to that.
ui.text.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $<HTMLFormElement>('form').requestSubmit(); } });
// In the full view a taller box takes its room from the conversation above it. He and his buttons stay where they are.
new ResizeObserver(() => {
  const talk = $('talk'), atEnd = talk.scrollHeight - talk.scrollTop - talk.clientHeight < 40;
  document.body.style.setProperty('--grown', `${Math.max(0, $('form').offsetHeight - document.querySelector<HTMLElement>('.senses')!.offsetHeight)}px`);
  if (atEnd) talk.scrollTop = talk.scrollHeight;
}).observe($('form'));
/** Where a pointer is on his glass, from -1 to 1. */
function onGlass(e: { clientX: number; clientY: number }) {
  const r = ui.face.getBoundingClientRect();
  return [((e.clientX - r.left) / r.width) * 2 - 1, ((e.clientY - r.top) / r.height) * 2 - 1] as const;
}
ui.face.addEventListener('click', (e) => {
  face.ripple(...(e.detail ? onGlass(e) : ([0, 0] as const)));
  sounds.play('touch');
  if (current) return interrupt();
  lastActive = performance.now();
  face.set('surprised');
  setTimeout(() => { if (face.mood === 'surprised') face.set('calm'); }, 700);
});
addEventListener('keydown', (e) => { if (e.key === 'Escape') { endWalk('You ended the guide'); interrupt(); } });
addEventListener('pointermove', (e) => {
  lastActive = performance.now();
  if (camera.on) return;
  const r = ui.face.getBoundingClientRect();
  face.lookAt((e.clientX - r.left - r.width / 2) / (innerWidth * .45), (e.clientY - r.top - r.height / 2) / (innerHeight * .45));
});
ui.lang.addEventListener('change', () => {
  languages(ui.lang.value);
  try { localStorage.setItem('languages', ui.lang.value); } catch { /* storage may be off */ }
  loadVoice();
});
function loadVoice() {
  let told = false;
  void mouth.prepare(lang, (p) => {
    if (p !== null) { told = true; note(`Getting his voice ready, once only: ${p}%`); }
    else if (told) note('');
  });
}
$('mute').addEventListener('click', () => {
  mouth.muted = sounds.muted = !mouth.muted;
  sounds.play('on');
  press($('mute'), mouth.muted, mouth.muted ? 'Muted' : 'Mute him');
  if (mouth.muted) mouth.hush();
});
setInterval(() => {
  // He does not fall asleep over his work.
  if (face.busy) { if (face.mood === 'sleepy') face.set('calm'); lastActive = Math.max(lastActive, performance.now() - 60_000); }
  else if (!current && !ears.on && performance.now() - lastActive > 120_000 && face.mood !== 'sleepy') face.set('sleepy');
  else if (!current && face.mood === 'sleepy' && performance.now() - lastActive < 2000) face.set('calm');
}, 500);

/* ---------- files ---------- */
function drawTable() {
  $('tableHint').hidden = table.length > 0;
  ui.items.replaceChildren(...table.map((item) => {
    const li = document.createElement('li'), name = document.createElement('span'), off = document.createElement('button');
    let icon: HTMLElement;
    if (item.kind === 'image') { icon = new Image(); (icon as HTMLImageElement).src = item.dataUrl; (icon as HTMLImageElement).alt = ''; }
    else { icon = document.createElement('i'); icon.textContent = item.name.split('.').pop()!.slice(0, 4); }
    name.textContent = name.title = item.name;
    off.textContent = 'Remove';
    off.setAttribute('aria-label', `Remove ${item.name}`);
    off.onclick = () => { table.splice(table.indexOf(item), 1); drawTable(); };
    li.append(icon, name, off);
    return li;
  }));
  drawShelf();
}
/** Files he opens on his own computer */
const OFFICE = /\.(docx?|odt|rtf|xlsx?|xlsm|ods|pptx?|odp)$/i;
async function take(files: File[]) {
  if (files.length) sounds.play('drop');
  const names: string[] = [], there: string[] = [], passed: string[] = [];
  let refused: string | null = null;
  for (const f of files.slice(0, 10)) {
    const item = await readItem(f).catch(() => 'unsupported' as const);
    // A file he cannot read here, he opens on his own computer and looks for himself. It starts by itself for that.
    if (typeof item === 'string' && OFFICE.test(f.name) && !desk.ready) {
      note('He is starting his computer to open it.');
      startDesk();
      await desk.open();
      note('');
    }
    const shared = desk.ready && (await desk.give(f));
    if (shared) { remembersGiven(f.name); if (desk.job && (await desk.pass(f.name, null))) passed.push(f.name); }
    if (typeof item === 'string' && shared) { names.push(f.name); there.push(f.name); }
    else if (typeof item === 'string') refused = item === 'too_big' ? LINES[lang].big : LINES[lang].cant;
    else { table.push(item); names.push(item.name); }
  }
  drawTable();
  void desk.refresh();
  // In the middle of a job a colleague just takes it and goes on.
  if (passed.length && passed.length === names.length) { log('event', `You handed him ${names.join(', ')}`); face.play('nod'); face.sign('check', 1200); return; }
  const shown = `You showed him ${names.join(', ')}`;
  if (there.length) void turn(`(I just gave you ${names.join(', ')}. You can't see ${there.join(', ')} from here: ${there.length > 1 ? 'they are' : 'it is'} in our shared folder, on your computer. ${desk.job ? 'You are busy with a job, so tell me you will look at it after that.' : 'Start a job now to open it there, look through it, and tell me what matters most. Do not change it.'})`, shown);
  else if (names.length) void turn(`(I just put this on the table: ${names.join(', ')}. Tell me in a sentence or two what you notice that matters most.)`, shown);
  else if (refused) void quip(refused, 'worried');
}
/** Text or a link: for the job he is doing, or to look at together. */
async function takeText(text: string) {
  if (!text) return;
  const name = nameOf(text);
  sounds.play('drop');
  if (table.some((i) => i.kind === 'text' && i.text === text)) return face.play('nod');
  table.push(noteItem(name, text));
  drawTable();
  if (desk.job && (await desk.pass(name, text))) { log('event', `You handed him: ${name}`); face.play('nod'); face.sign('check', 1200); return; }
  void turn(`(I just handed you something, it is on the table: "${name}". Say in one or two sentences what it is and what you could do with it for me. Do not start a job for it yet.)`, `You handed him: ${name}`);
}
/** Something of his that you are dragging away: it must not come back to him as a gift. */
let leaving = false;
let onTheWay: { names: string[]; until: number } = { names: [], until: 0 };
const typing = (t: EventTarget | null) => t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement;
const hasFiles = (e: DragEvent) => !leaving && !!e.dataTransfer && (e.dataTransfer.types.includes('Files') || (!typing(e.target) && (e.dataTransfer.types.includes('text/plain') || e.dataTransfer.types.includes('text/uri-list'))));
let beforeDrop: Mood = 'calm';
addEventListener('dragover', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  if (ui.drop.hidden) { beforeDrop = face.mood; ui.drop.hidden = false; if (!current) face.set('surprised'); }
  const r = ui.face.getBoundingClientRect();
  face.lookAt((e.clientX - r.left - r.width / 2) / (r.width / 2 || 1), (e.clientY - r.top - r.height / 2) / (r.height / 2 || 1));
  face.touch(...onGlass(e));
});
addEventListener('dragleave', (e) => { if (!e.relatedTarget) { ui.drop.hidden = true; if (!current) face.set(beforeDrop); } });
function dropped(e: DragEvent) {
  if (!hasFiles(e)) return;
  e.preventDefault();
  ui.drop.hidden = true;
  face.ripple(...onGlass(e));
  setTimeout(() => face.ripple(0, 0), 180);
  from = { x: e.clientX, y: e.clientY };
  const files = [...e.dataTransfer!.files];
  // You let go of his file over his own window.
  if (files.length && performance.now() < onTheWay.until && files.every((f) => onTheWay.names.includes(f.name))) return;
  // His own file, dragged out and dropped here again
  if (files.length && files.every((f) => desk.files.some((d) => d.name === f.name) && !given.has(f.name))) return;
  if (files.length) void take(files); else void takeText(textOf(e.dataTransfer));
}
addEventListener('drop', dropped);
addEventListener('paste', (e) => { if (desk.yours) return; const f = [...(e.clipboardData?.files ?? [])]; if (f.length) { e.preventDefault(); void take(f); } else if (!typing(e.target) && !typing(document.activeElement)) void takeText(textOf(e.clipboardData)); });
const picker = $<HTMLInputElement>('picker');
$('add').addEventListener('click', () => picker.click());
picker.addEventListener('change', () => { void take([...picker.files!]); picker.value = ''; });

/* ---------- hearing ---------- */
let heardAt = -Infinity;
ui.mic.addEventListener('click', () => {
  if (ears.on) { ears.stop(); earsOff(''); sounds.play('off'); return; }
  press(ui.mic, true, 'Starting');
  void ears.start();
});
function earsOff(why: string) { press(ui.mic, false, 'Microphone off'); note(why); if (!current) rest(); }
ears.onProgress = (p) => note(`Getting his hearing ready, once only: ${p}%`);
ears.onReady = () => { if (ui.mic.textContent !== 'Listening') sounds.play('on'); press(ui.mic, true, 'Listening'); note('Just talk. Your voice is understood on this computer and is not sent anywhere.'); if (!current) rest(); };
ears.onLevel = (l) => { if (!current) face.hear(l); };
ears.onTalking = (talking) => {
  // A noise that became no sentence must not count as the beginning of the next one.
  if (talking && !talkingNow && performance.now() - quietAt > 3000) talkFrom = null;
  if (talking) talkFrom ??= performance.now(); else quietAt = performance.now();
  talkingNow = talking;
  heardAt = lastActive = performance.now();
  // Talk over him and he lowers his voice at once. Go on, and he falls silent. What you said then decides: `judge`.
  if (current && spoken.length && echoes < 2) {
    clearTimeout(duckTimer);
    // Still a voice after he became quiet: that is you, not his echo.
    if (talking) { mouth.duck(true); duckTimer = window.setTimeout(() => mouth.hold(true), 1100); }
    else duckTimer = window.setTimeout(goOn, 3000);
  }
  if (talking && !current && face.mood !== 'curious') face.set('curious');
};
ears.onSentence = (t) => {
  const from = talkFrom;
  talkFrom = null;
  const when = current ? (spoken.length ? 'speaking' : 'thinking') : performance.now() - endedAt < 2500 ? 'after' : null;
  if (when) {
    const heard = judge(t, lastSaid, when);
    goOn();
    // His own voice comes back through the speakers: then lowering it at every sound would only be a nuisance.
    if (heard === 'echo') echoes++;
    if (heard === 'echo' || heard === 'ignore') return;
    if (heard === 'stop') { log('you', t); interrupt(walk ? 'keep' : 'back'); show('curious', 1200); return; }
  }
  heardAt = performance.now();
  saidFrom = from;
  // "Oui" alone is short enough to be heard as English.
  hearYou(yours === 'fr' && /^(we|wee|way)\W*$/i.test(t) ? 'Oui.' : t);
  saidFrom = null;
};
ears.onProblem = (code) => { sounds.play('trouble'); earsOff(code === 'denied' ? 'The microphone is blocked, missing or used by another app.' : 'His hearing could not load. The terminal shows why.'); };
/* ---------- your settings ---------- */
const manners = new Manners(), watchers = { camera: new Watcher(5000, 7, 1500), screen: new Watcher(8000, 2.2) };
let settings: Settings = settingsPanel($('sliders'), (s, changed) => {
  manners.tune(...FEEL.gestures[s.initiative]!);
  watchers.camera.tune(...FEEL.camera[s.camera]!);
  watchers.screen.tune(...FEEL.screen[s.screen]!);
  mouth.pace = FEEL.pace[s.pace]!;
  if (!s.cut) { mouth.duck(false); mouth.hold(false); }
  notes.on = s.memory;
  ears.cut = s.cut;
  if (changed === 'cut' && s.cut) ears.resume();
  mouth.volume = FEEL.voice[s.voice]!;
  sounds.volume = FEEL.sounds[s.sounds]!;
  // You hear a change of sound at once.
  if (changed === 'sounds') sounds.play('ask');
  if ((changed === 'pace' || changed === 'voice') && !mouth.muted) void quip(LINES[lang].sample, 'calm');
});
function tuning(on: boolean) {
  document.body.classList.toggle('tuning', on);
  $('tuning').hidden = !on;
  $('tune').setAttribute('aria-pressed', String(on));
  if (on && window.buddyApp && document.body.classList.contains('simple') && !passage.busy) { sounds.play('grow'); void passage.open(window.buddyApp, page.contains('computer')); }
}
$('tune').addEventListener('click', () => tuning(!!$('tuning').hidden));
$('tuneClose').addEventListener('click', () => tuning(false));

mouth.onWord = () => face.sayWord();
face.voice = () => mouth.levels() ?? [];

/* ---------- seeing ---------- */
const presence = new Presence(), nodding = new Swing(0.035, 2, 1500), shaking = new Swing(0.09, 2, 1500);
const grab = new Grab();
let hands = new Hands(), lips = new Lips(), smile = new Smile(), posture = new Posture();
/** Somebody else may sit down next, so what he learned about a face goes with it. */
function forgetFace() { hands = new Hands(); lips = new Lips(); smile = new Smile(); posture = new Posture(); facts.clear(); seenHands = []; box = null; lipsMove = false; owes = -Infinity; }
/** Small answers without words have their own manners: he is no mirror. */
const facts = new Facts(), gently = new Manners(6000, 20_000), smiles = new Manners(0, 20_000), asks = new Manners(0, 60_000);
const SMILED_AT_SCREEN = 'they smiled, facing their screen, long after your last words';
type FaceSeen = NonNullable<Extract<Sight, { kind: 'face' }>['face']>;
let box: { at: number; is: NonNullable<FaceSeen['box']> } | null = null, seenHands: { x: number; y: number; size: number; at: number }[] = [], handAtFace = -Infinity, lipsMove = false, hisLast = -Infinity, owes = -Infinity;
/** You are talking, to him or to anybody. His own voice in the microphone does not count. */
const youTalk = (now: number) => (ears.on ? face.phase !== 'speaking' && now - heardAt < (talkingNow ? 30_000 : 700) : lipsMove);
/** You are busy with your thoughts or with somebody else, so he says and does nothing by himself. */
const leaveYou = (now: number) => camera.on && (posture.holds || youTalk(now));
/** Set by the desktop app, the only place where he can really be carried */
let body: { take(): void; pull(dx: number, dy: number): void; letGo(vx: number, vy: number): void } | null = null;
let handAt = -Infinity, faceAt = -Infinity, usualSize = 0, greeted = false, moodUntil = 0;
const sees = (t: string) => { if (ui.sees.textContent !== t) ui.sees.textContent = t; };

/** He says hello once. After that he answers with movement. */
function greet(text: string) {
  if (greeted || current || turns.length) return false;
  greeted = true;
  void quip(text, 'happy');
  return true;
}
/** A short change of expression without a word. */
function show(mood: Mood, ms = 1800) {
  if (current) return;
  face.set(mood);
  const until = (moodUntil = performance.now() + ms);
  setTimeout(() => { if (moodUntil === until && !current && face.mood === mood) face.set('calm'); }, ms);
}
/** After the movement, a few words that fit the moment. Written fresh each time, never a fixed phrase. */
const offers = new Manners(0, 60_000);
function remark(about: string, what: string, shown: string) {
  if (current || !manners.mayTalk(about, performance.now())) return;
  void turn(`(No words from me, just a gesture: ${what}. Answer it out loud in one short, natural sentence, the way a colleague at the next desk would, linked to what we were doing if there is something. If you see me, use what you see. Do not describe or name the gesture, do not greet me again, and do not repeat an earlier line.)`, shown, { light: true });
}
/** A nod, a shake or a thumb answers the question he has just asked. */
function answer(yes: boolean, how: string) {
  if (current) return false;
  if (performance.now() - offeredAt < 20_000) {
    offeredAt = -Infinity;
    face.sign('coil', 0);
    if (yes) void turn(LINES[lang].show, `You let him look (${how})`, { look: true });
    else face.play('nod');
    return true;
  }
  if (performance.now() - askedAt > 20_000) return false;
  askedAt = -Infinity;
  if (yes) face.sign('check', 1300);
  const word = yes ? LINES[lang].yes : LINES[lang].no;
  hearYou(word, `${word} (${how})`);
  return true;
}

/** What your face shows, and what he does about it: a smile gets one back, and while you think he keeps still. Returns whether he keeps still. */
function person(f: FaceSeen, now: number): boolean {
  if (f.box) box = { at: now, is: f.box };
  if (face.phase === 'speaking') hisLast = now;
  if (f.looks) lipsMove = lips.update(f.looks.jaw, now);
  const talking = youTalk(now), away = posture.update(f, now - handAtFace < 1200, talking || now - typedAt < 2500, now);
  if (away !== null && away > 4000 && !current && gently.mayTalk('back', now)) show('curious', 900);
  if (posture.state === 'turned') facts.add(`they were turned away from you${talking ? ' and talking' : ''}`, now);
  if (f.looks && smile.update(f.looks.smile, f.facing, talking, now)) {
    const whose = belongs({ facing: f.facing, talking, silent: now - hisLast, screen: screen.on });
    if (whose === 'him') facts.add(now - hisLast < 6000 ? 'they smiled just after your last words' : 'they smiled, facing you', now);
    if (whose === 'screen') {
      facts.add(SMILED_AT_SCREEN, now);
      // He may look at what it was, in place of the next look and never more often.
      if (live && settings.screen > 0 && settings.initiative > 0 && asks.mayTalk('smile', now)) watchers.screen.ask();
    }
    if (whose !== 'nobody' && smiles.mayTalk('smile', now)) owes = now;
  }
  // In the middle of a sentence he finishes it first. If you still smile then, it still counts.
  if (current && smile.on && owes > 0) owes = now;
  if (!current && now - owes < 4000) { owes = -Infinity; show('happy', 2200); }
  return posture.state === 'quiet' && posture.holds && !current;
}

function onSight(s: Sight) {
  const now = performance.now();
  if (s.kind === 'motion') {
    if (now - handAt > 500 && !(presence.here && now - faceAt < 500)) { lastActive = now; face.lookAt(s.x, s.y, 700); sees('Something moved'); }
    return;
  }
  if (s.kind === 'face') {
    const f = s.face;
    if (now - handAt > 600) sees(f ? (!f.facing ? 'You are looking away' : smile.on ? 'You are smiling' : posture.state === 'quiet' && posture.holds ? 'He keeps still for you' : 'He sees you') : 'He is looking for you');
    const nod = nodding.update(f?.facing ? f.pitch : null, now), shake = shaking.update(f ? f.turn : null, now);
    if (f) {
      lastActive = faceAt = now;
      const quiet = person(f, now);
      if (now - handAt > 400 && !(quiet && face.busy)) face.lookAt(quiet ? 0 : f.x * 1.4, quiet ? 0 : f.y * 1.2, 700);
      // Your usual distance is learned slowly, so leaning in stands out.
      usualSize = usualSize ? usualSize + (f.size - usualSize) * 0.004 : f.size;
      const closer = Math.max(-1, Math.min(1, (f.size / usualSize - 1) * 2.2));
      if (!quiet) face.mirror(Math.max(-14, Math.min(14, f.tilt)), closer);
      // While you talk your head moves anyway. What you say with the microphone on counts more than a nod.
      const talking = youTalk(now);
      if (nod && !(talking && ears.on) && !answer(true, 'you nodded') && !talking) { face.play('nod'); sees('You nodded'); }
      if (shake && !(talking && ears.on) && !answer(false, 'you shook your head') && !talking) { face.play('shake'); show('worried', 1200); sees('You shook your head'); }
    }
    const event = presence.update(!!f, now);
    if (event === 'arrived') { if (!greet(LINES[lang].there)) face.play('nod'); }
    if (event === 'returned' && !current && settings.initiative > 0) void quip(LINES[lang].back, 'happy');
    if (event === 'left') forgetFace();
    if (event === 'left' && !current) face.set('sleepy');
    if (f && !current && face.mood === 'sleepy') face.set('calm');
    return;
  }
  if (s.hand) { seenHands = seenHands.filter((h) => now - h.at < 2000); seenHands.push({ ...s.hand, at: now }); }
  const meant = hands.update(s, box && now - box.at < 3000 ? box.is : null, now, { talking: youTalk(now), speaking: !!current && face.phase === 'speaking' });
  if (meant.face) handAtFace = now;
  if (body && settings.hands && page.contains('simple')) {
    grab.sure = FEEL.sure[settings.throwing]!;
    // Only a fist held up for him takes hold of him. Once he is held, every picture of the hand counts.
    const mine = grab.holding || meant.fist, g = grab.update(mine ? s.hand : null, mine ? s.sign : '', now, s.fingers);
    camera.follow = grab.holding;
    // His thread closes into a ring when he is sure, so you know when to move and when to throw.
    if (face.catch_(grab.state(now))) sounds.play('lock');
    if (g.event === 'grab') { sees('You have him'); body.take(); }
    if (g.event === 'move') body.pull(g.dx, g.dy);
    if (g.event === 'release') {
      body.letGo(g.vx, g.vy);
      // A fist that went nowhere was a greeting.
      if (!grab.carried) { face.play('flinch'); show('focused', 1400); remark('fist', 'I held my fist out to you, like a fist bump', 'Fist bump'); }
      else remark('carried', 'I grabbed you with my hand in the air and carried you to another place on my screen', 'You carried him by hand');
    }
    if (grab.holding || g.event) { handAt = lastActive = now; return; }
  }
  else face.catch_('none');
  const { sign, waved } = meant;
  if (youTalk(now) && s.hand && !meant.face) facts.add('they moved their hands while talking', now);
  // A hand that types, scratches or helps you talk is yours alone: he keeps looking at your face.
  if (!s.hand || !(meant.raised || sign || waved)) return;
  const appeared = now - handAt > 1500;
  handAt = lastActive = now;
  face.touch(s.hand.x, s.hand.y);
  face.lookAt(s.hand.x * 1.3, s.hand.y * 1.2, 500);
  sees(waved ? 'You waved' : SIGNS[sign ?? s.sign] ?? 'He is watching your hand');
  if (appeared && face.mood === 'calm' && gently.mayTalk('hand', now)) show('curious', 1200);
  if (waved) {
    face.ripple(s.hand.x, s.hand.y);
    if (!greet(LINES[lang].there)) { face.play('sway'); show('happy', 2400); remark('wave', 'I waved at you to get your attention', 'You waved'); }
    return;
  }
  if (!sign) {
    if (!current && meant.showing) {
      if (live) watchers.camera.ask();
      else if (offers.mayTalk('look', now)) void quip(LINES[lang].may, 'curious').then(() => { offeredAt = performance.now(); face.sign('ask', 6000); });
    }
    return;
  }
  // A single finger means nothing to him: it is mistaken too often. He still knows it, or he would think you hold something up.
  if (sign === 'Pointing_Up') return;
  face.ripple(s.hand.x, s.hand.y);
  // While he thinks, a raised hand changes nothing: cancelling then would look like he ignored you.
  if (sign === 'Open_Palm' && current && face.phase === 'speaking') { interrupt(); show('curious'); log('event', 'You raised a hand, so he stopped'); }
  if (sign.startsWith('Thumb') && desk.waiting) askedAt = now;
  if (sign === 'Thumb_Up' && news && !waits(news) && news.kind !== 'keep') { heardNews(); face.sign('check', 1300); show('happy'); sounds.play('on'); return; }
  if (sign === 'Thumb_Up' && !answer(true, 'thumbs up')) { face.sign('check', 1300); show('happy'); remark('up', 'I gave you a thumbs up, I am pleased', 'Thumbs up'); }
  if (sign === 'Thumb_Down' && !answer(false, 'thumbs down')) { face.play('shake'); show('worried'); remark('down', 'I gave you a thumbs down, something is not right', 'Thumbs down'); }
  if (sign === 'Victory') { face.play('wink'); show('happy'); remark('victory', 'I made a victory sign, something went well', 'Victory sign'); }
  if (sign === 'ILoveYou' && settings.hands) { void dance(); return; }
  if (sign === 'ILoveYou') { face.play('sway'); show('happy', 2600); remark('rock', 'I made a playful rock-and-roll sign', 'Rock on'); }
  if (sign === 'Closed_Fist') { face.play('flinch'); show('focused', 1400); remark('fist', 'I held my fist out to you, like a fist bump', 'Fist bump'); }
}
/** The horns: he plays a few seconds of his own tune and dances to it. */
let danced = -Infinity;
async function dance() {
  if (current || performance.now() - danced < 6000) return;
  danced = performance.now();
  sounds.play('dance');
  show('happy', 4400);
  const steps: Drawing[] = ['note', 'star', 'heart', 'spiral'];
  for (let i = 0; i < 8; i++) {
    if (current) return;
    if (i % 2 === 0) face.sign(steps[i / 2]!, 480);
    face.play(i % 2 ? 'nod' : 'sway');
    face.ripple(i % 2 ? .3 : -.3, .1);
    await new Promise((r) => setTimeout(r, 520));
  }
  remark('rock', 'I made the rock-and-roll horns, and you danced for a few seconds', 'Rock on');
}
const SIGNS: Record<string, string> = { Open_Palm: 'Open hand', Thumb_Up: 'Thumbs up', Thumb_Down: 'Thumbs down', Victory: 'Victory sign', ILoveYou: 'Rock on', Closed_Fist: 'Fist' };
function cameraOff() {
  camera.stop();
  forgetFace();
  ui.view.hidden = true;
  ui.preview.srcObject = null;
  press(ui.cam, false, 'Camera off');
}
ui.cam.addEventListener('click', async () => {
  if (camera.on) { cameraOff(); if (grab.holding) { grab.holding = false; body?.letGo(0, 0); } face.catch_('none'); camera.follow = false; sounds.play('off'); note(''); if (!screen.on) setLive(false); return; }
  press(ui.cam, true, 'Starting');
  note('Waking up his eyes. The first time can take a few seconds.');
  await new Promise((r) => setTimeout(r, 60));
  try {
    const tracking = await camera.start(onSight);
    if (!camera.on) return;
    ui.preview.srcObject = camera.stream;
    ui.view.hidden = false;
    press(ui.cam, true, 'Camera on');
    sounds.play('on');
    sees(tracking.face || tracking.hands ? 'He is looking for you' : 'Tracking is off');
    note(tracking.face && tracking.hands ? 'Smile, nod, shake your head, lean in or hold up a hand. A picture leaves your computer only when he looks, and it shows in the conversation.'
      : tracking.face ? 'He can follow your face, but hand signs could not load.'
      : tracking.hands ? 'He can see hand signs, but face tracking could not load.'
      : 'He can look when you ask, but tracking could not load. Check your connection.');
  } catch {
    cameraOff();
    sounds.play('trouble');
    note('The camera is blocked, missing or used by another app.');
  }
});
ui.screen.addEventListener('click', async () => {
  const off = () => press(ui.screen, false, 'Share screen');
  if (screen.on) { screen.stop(); off(); sounds.play('off'); if (!camera.on) setLive(false); return; }
  if (window.buddyApp && !(await pickScreen(window.buddyApp))) return;
  try { await screen.start(() => { off(); if (!camera.on) setLive(false); }); watchers.screen.now(); press(ui.screen, true, 'Sharing screen'); sounds.play('on'); note(await window.buddyApp?.canShow() ? 'Point at something and ask "what\'s this?", or ask "where do I click?" He gets a picture only when he looks.' : 'Ask him about what is on your screen. He gets a picture only when he looks.'); } catch { off(); }
});

/* ---------- live vision: the AI itself looks when something changes ---------- */
const before: Record<'camera' | 'screen', string | null> = { camera: null, screen: null };
let looking = false, looks = 0, troubles = 0, typedAt = -Infinity;
ui.text.addEventListener('input', () => { typedAt = performance.now(); });

function setLive(on: boolean) {
  live = on;
  press(ui.watch, on, on ? 'Live vision on' : 'Live vision off');
  ui.live.textContent = '';
  before.camera = before.screen = null;
  troubles = 0;
  if (on) { watchers.camera.now(); watchers.screen.now(); note('He now looks by himself when something changes. Each look sends a small picture to the AI.'); }
}
ui.watch.addEventListener('click', () => {
  if (live) { setLive(false); sounds.play('off'); note(''); return; }
  // Starting the camera makes its own sound.
  if (!camera.on && !screen.on) ui.cam.click();
  else sounds.play('on');
  setLive(true);
});

setInterval(() => {
  // While your hand carries him, nothing else may take time.
  if (!live || camera.follow) return;
  const now = performance.now();
  // What you want him to watch most comes first.
  for (const source of settings.screen > settings.camera ? (['screen', 'camera'] as const) : (['camera', 'screen'] as const)) {
    if (settings[source] === 0) continue;
    const video = (source === 'camera' ? camera : screen).picture;
    if (!video?.videoWidth) continue;
    const due = watchers[source].update(sketch(video), now, source === 'camera' ? handsIn(seenHands.filter((h) => now - h.at < 2000)) : null);
    // A look whose remark he would have to keep to himself is not worth sending.
    if (due && !looking && !current && !walk && now - typedAt > 2500 && !leaveYou(now)) { void glance(source); break; }
  }
}, 300);

async function glance(source: 'camera' | 'screen') {
  const shot = (source === 'camera' ? camera : screen).glimpse(), now = performance.now(), watcher = watchers[source];
  if (!shot) return;
  looking = true;
  watcher.looked(now);
  const body: GlanceRequest = {
    language: lang, tune: tuneOf(settings), source, now: shot, before: before[source], turns: turns.slice(-6),
    noticed: noticed.map((n) => ({ text: n.text, ago: (now - n.at) / 1000 })), sinceSpoke: Math.min(1e6, (now - spokeAt) / 1000),
    seen: camera.on ? facts.recent(now) : [],
  };
  // You smiled at something on your screen: your face and the screen belong together. The second picture takes the place of the earlier one.
  if (source === 'screen' && camera.on && settings.camera > 0 && body.seen!.some((f) => f.endsWith(SMILED_AT_SCREEN))) { const you = camera.glimpse(); if (you) { body.also = you; body.before = null; } }
  before[source] = shot;
  // Only in the small view: he never changes the view by himself.
  if (source === 'screen' && guide && page.contains('simple')) body.canShow = await window.buddyApp!.canShow().catch(() => false);
  try {
    const res = await fetch('/api/glance', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Buddy': '1' }, body: JSON.stringify(body) });
    if (!res.ok) throw new BrainError((await res.json().catch(() => ({ code: 'failed' }))).code);
    const g = (await res.json()) as Glance;
    troubles = 0;
    if (!live) return;
    ui.live.textContent = `${++looks} ${looks === 1 ? 'look' : 'looks'}${g.see ? `. Last: ${g.see}` : ''}`;
    if (g.see) { noticed.push({ text: `${source === 'screen' ? 'on their screen: ' : ''}${g.see}`, at: now }); if (noticed.length > 8) noticed.shift(); }
    // You started talking while he was looking: that comes first.
    if (current || performance.now() - typedAt < 2500 || performance.now() - heardAt < 2500 || leaveYou(performance.now())) return;
    const talk = g.say && performance.now() - spokeAt > FEEL.silence[settings.initiative]!;
    watcher.result(!!(talk || g.move || g.draw));
    if (g.move) face.play(g.move as Parameters<typeof face.play>[0]);
    if (g.draw) face.sign(g.draw as Drawing, talk ? 1500 : 2200);
    if (talk && g.place && body.canShow && guide) {
      const place = { ...g.place, at: 0 }, where = guide.find(place);
      void remarkAloud(g.say!, (g.mood ?? 'calm') as Mood, () => void guide.show(place, where, async () => {}));
    } else if (talk) void remarkAloud(g.say!, (g.mood ?? 'calm') as Mood);
    else if (g.mood && g.mood !== 'calm') show(g.mood as Mood, 2200);
  } catch (e) {
    const code = e instanceof BrainError ? e.code : 'failed';
    if (++troubles >= 3 || code !== 'failed') { setLive(false); note(`Live vision stopped. ${PROBLEMS[code] ?? PROBLEMS.failed}`); }
  } finally { looking = false; }
}
/** Something he says by himself. It becomes part of the conversation, so you can answer it. */
async function remarkAloud(text: string, mood: Mood, begins?: () => void) {
  const mine = (current = new AbortController());
  log('him', text);
  for (const s of takeSentences(text, 0, true).sentences) { await say(s, mood, begins); begins = undefined; }
  if (mine !== current) return;
  remember('assistant', text);
  if (/\?["»”)]*$/.test(text)) askedAt = performance.now();
  silent();
  current = null;
  ears.resume();
  rest();
}

/* ---------- his own computer ---------- */
const page = document.body.classList;
const passage = new Passage(ui.face, (small) => simple(small));
const reach = new Reach(() => { const r = ui.face.getBoundingClientRect(); return r.width && !passage.busy ? { x: r.left + r.width / 2, y: r.top + r.height * .68 } : null; });
// He has only one thread: while it is out there, it is not around him.
reach.onLent = (out) => { face.lent = out; };
function drawDesk() {
  document.body.classList.toggle('yours', desk.yours);
  press($('control'), desk.yours, desk.yours ? 'Give it back' : 'Take control');
  $('stopJob').hidden = !desk.job;
  if (desk.ready) $('doing').textContent = desk.yours ? 'You have the mouse and keyboard. He waits.' : desk.waiting ? 'He is waiting for your answer' : desk.job ? desk.doing ?? 'Getting started' : 'He has nothing to do. Ask him for something.';
  $('control').hidden = !desk.ready;
  drawShelf();
}
/* What lies between the two of you */
const handed: Handed[] = [];
/** Where the next new thing comes from, when you dropped it somewhere */
let from: { x: number; y: number } | null = null;
let given = new Set<string>();
try { given = new Set(JSON.parse(localStorage.given ?? '[]') as string[]); } catch { /* storage may be off */ }
function remembersGiven(name: string) {
  given.delete(name);
  given.add(name);
  try { localStorage.given = JSON.stringify([...given].slice(-200)); } catch { /* storage may be off */ }
}
const lying = new Set<string>();
function copyFrom(b: HTMLElement, text: string, label: string) {
  b.onclick = () => void navigator.clipboard.writeText(text).then(() => { b.textContent = LINES[lang].copied; sounds.play('sent'); setTimeout(() => { b.textContent = label; }, 1500); }, () => note('Copying did not work.'));
}
function slip(s: Slip) {
  const li = document.createElement('li'), b = document.createElement('button'), name = document.createElement('span'), what = document.createElement('small');
  li.className = s.kind;
  li.dataset.key = s.key;
  name.textContent = s.name;
  if (s.kind === 'text') {
    const label = s.side === 'him' ? LINES[lang].copy : LINES[lang].text;
    what.textContent = label;
    b.title = s.text!.slice(0, 400);
    b.onclick = () => void navigator.clipboard.writeText(s.text!).then(() => { what.textContent = LINES[lang].copied; sounds.play('sent'); setTimeout(() => { what.textContent = label; }, 1500); }, () => note('Copying did not work.'));
    b.draggable = true;
    b.addEventListener('dragstart', (e) => { leaving = true; e.dataTransfer!.setData('text/plain', s.text!); });
    b.addEventListener('dragend', () => { leaving = false; });
  } else {
    what.textContent = s.name.includes('.') ? s.name.split('.').pop()!.slice(0, 5) : '';
    b.title = s.key.startsWith('f') ? `${window.buddyApp ? 'Open' : 'Download'} ${s.name}${window.buddyApp ? ', or drag it where you want it' : ''}` : s.name;
    if (s.key.startsWith('f')) { b.onclick = () => void desk.take(s.name); carry(b, s.name); } else b.disabled = true;
  }
  b.append(name, what);
  li.append(b);
  return li;
}
function drawShelf() {
  const all = slips(table, desk.files, given, handed), shown = page.contains('computer') && !page.contains('simple'), fresh = all.filter((s) => !lying.has(s.key));
  for (const side of ['you', 'him'] as const) {
    const ul = $(side === 'you' ? 'fromYou' : 'fromHim'), mine = all.filter((s) => s.side === side);
    ul.parentElement!.hidden = !mine.length;
    // Only what changed is drawn again, so nothing jumps under your mouse.
    const old = new Map([...ul.children].map((c) => [(c as HTMLElement).dataset.key!, c]));
    ul.replaceChildren(...mine.map((s) => old.get(s.key) ?? slip(s)));
  }
  $('shelfHint').hidden = all.length > 0;
  if (shown && lying.size + fresh.length && !matchMedia('(prefers-reduced-motion: reduce)').matches) for (const s of fresh.slice(0, 6)) {
    const li = document.querySelector<HTMLElement>(`#shelf li[data-key="${CSS.escape(s.key)}"]`), to = li?.getBoundingClientRect();
    if (!li || !to?.width) continue;
    // Yours come from where you let go, his come from him.
    const r = ui.face.getBoundingClientRect(), start = s.side === 'you' ? from : { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    if (start) li.animate([{ transform: `translate(${start.x - to.left - to.width / 2}px, ${start.y - to.top - to.height / 2}px) scale(.4)`, opacity: 0 }, { opacity: 1, offset: .35 }, { transform: 'none' }], { duration: 620, easing: 'cubic-bezier(.25, .7, .15, 1)' });
  }
  from = null;
  lying.clear();
  for (const s of all) lying.add(s.key);
}
/** He puts something down for you. Where you can't see the shelf, it comes as a card. */
function handOver(name: string, text?: string) {
  if (text !== undefined) handed.push({ name, text });
  else { given.delete(name); }
  sounds.play('drop');
  log('event', `He handed you: ${name}`);
  drawShelf();
  face.sign('check', 1400);
  if (!page.contains('computer') || page.contains('simple')) tell('hand', name, text === undefined ? [name] : [], undefined, text);
}
function deskView(on: boolean) {
  if (page.contains('computer') === on) return;
  reach.away();
  passage.turn(() => {
    page.toggle('computer', on);
    $('desk').hidden = !on;
    press($('computer'), on, 'His computer');
    press($('withHim'), !on, 'Him');
  });
  drawShelf();
}
/** Lets you drag one of his files out of the app, to your desktop or into another program. */
function carry(el: HTMLElement, name: string) {
  const host = window.buddyApp;
  if (!host) return;
  // The file must already be here when the drag begins.
  el.draggable = true;
  el.addEventListener('pointerenter', () => host.prepare(name), { once: true });
  el.addEventListener('dragstart', (e) => { e.preventDefault(); host.carry(name); });
}

/* ---------- news from his work: it stays until you have seen it ---------- */
type News = { kind: 'hand' | 'ask' | 'done' | 'failed' | 'remind' | 'needs' | 'keep' | 'pull'; text: string; files: string[]; since: number; needs?: Needs; /** To copy */ copy?: string };
/** These wait for you, so he can't go on without an answer. */
const waits = (n: News | null) => n?.kind === 'ask' || n?.kind === 'needs';
let news: News | null = null;
/** News that waits behind the card you see, so nothing gets lost */
const later: News[] = [];
function tell(kind: News['kind'], text: string, files: string[], needs?: Needs, copy?: string) {
  const fresh: News = { kind, text, files, since: performance.now(), ...(needs ? { needs } : {}), ...(copy ? { copy } : {}) };
  // A question comes first, because he is waiting for you, then a reminder, because it has its time. The rest keeps its order.
  if (news && (waits(fresh) || (kind === 'remind' && !waits(news)))) { later.unshift(news); showNews(fresh); }
  else if (news && kind === 'remind') later.unshift(fresh);
  else if (news) later.push(fresh);
  else showNews(fresh);
  window.buddyApp?.news(newsTitle(fresh), settings.notify ? text : null, mouth.muted);
}
const newsTitle = (n: News) => (n.needs ? wording(n.needs, lang).title : ({ needs: '', hand: LINES[lang].hands, keep: LINES[lang].keepTitle, ask: LINES[lang].asks, done: LINES[lang].done, failed: LINES[lang].trouble, remind: LINES[lang].reminds, pull: LINES[lang].pulls })[n.kind]);
function showNews(n: News) {
  news = n;
  $('news').dataset.kind = n.kind;
  // The address may need two lines
  $('news').classList.toggle('long', n.needs?.kind === 'signin' && newsTitle(n).length > 38);
  // With a name for it, you know what you are about to paste.
  $('newsTitle').textContent = n.copy ? `${newsTitle(n)}${lang === 'fr' ? ' :' : ':'} ${n.text}` : newsTitle(n);
  // A file says its own name
  $('newsText').textContent = n.kind === 'hand' && n.files[0] === n.text ? '' : n.text;
  $('newsForm').hidden = n.kind !== 'ask';
  $('newsOk').hidden = waits(n) || n.kind === 'keep';
  showNeeds(n.needs ?? null);
  if (n.kind === 'keep') { $('newsNeeds').hidden = false; $('newsYes').textContent = LINES[lang].yes; $('newsNo').textContent = LINES[lang].no; }
  $('newsLater').hidden = n.kind !== 'remind';
  // Before you agree, everything it is about has room, and you can go and look for yourself.
  const agree = n.needs?.kind === 'approve' || n.needs?.kind === 'propose';
  page.toggle('agree', agree);
  $('newsLook').hidden = !agree;
  $('newsLook').textContent = n.needs?.kind === 'propose' ? LINES[lang].changes : LINES[lang].look;
  $('newsLook').classList.toggle('always', n.needs?.kind === 'propose');
  const l = LINES[lang], answer = $<HTMLInputElement>('newsAnswer');
  $('newsOk').textContent = l.ok;
  $('newsLater').textContent = l.later;
  $('newsForm').querySelector('button')!.textContent = l.answer;
  answer.placeholder = l.yourAnswer;
  answer.setAttribute('aria-label', l.yourAnswer);
  answer.value = '';
  $('newsFiles').replaceChildren(...n.files.map((name) => {
    const li = document.createElement('li'), b = document.createElement('button');
    // A long name gives way in the middle, so you still see what kind of file it is.
    const dot = name.lastIndexOf('.'), cut = dot > 0 && name.length - dot < 7 ? dot : name.length, stem = document.createElement('span');
    stem.textContent = name.slice(0, cut);
    b.setAttribute('aria-label', name);
    b.append(stem, Object.assign(document.createElement('b'), { textContent: name.slice(cut) }));
    b.title = window.buddyApp ? `Open ${name}, or drag it where you want it` : `Download ${name}`;
    b.onclick = () => void desk.take(name);
    carry(b, name);
    window.buddyApp?.prepare(name);
    // Only a long name gives up room
    if (name.length < 15) li.style.flexShrink = '0';
    li.append(b);
    return li;
  }));
  if (n.copy) {
    const li = document.createElement('li'), b = document.createElement('button');
    b.textContent = LINES[lang].copy;
    b.className = 'copy';
    copyFrom(b, n.copy, LINES[lang].copy);
    li.append(b);
    $('newsFiles').append(li);
    $('newsText').textContent = n.copy.length > 400 ? `${n.copy.slice(0, 400)}…` : n.copy;
  }
  // One bright button: the one thing he gives you, or else your answer.
  const gifts = $('newsFiles').querySelectorAll('button');
  gifts[0]?.classList.toggle('main', gifts.length === 1);
  $('newsOk').classList.toggle('main', gifts.length !== 1);
  $('news').hidden = false;
  page.add('news');
  // He can't go on without you, so open settings must not hide it.
  if (waits(n) && !$('tuning').hidden && !$('news').getClientRects().length) tuning(false);
}
/** The card for a yes, or to sign in. What you type here goes to the page in his browser and nowhere else. */
function showNeeds(e: Needs | null) {
  const form = $<HTMLFormElement>('newsSign'), yes = $<HTMLButtonElement>('newsYes');
  form.hidden = e?.kind !== 'signin';
  $('newsNeeds').hidden = !e;
  form.replaceChildren();
  if (!e) return;
  const w = wording(e, lang);
  yes.textContent = w.yes;
  $('newsNo').textContent = w.no;
  // A click that was meant for something else must not land here.
  yes.disabled = true;
  setTimeout(() => { yes.disabled = false; }, 700);
  if (e.kind !== 'signin') return;
  const names = lang === 'fr' ? { name: 'E-mail ou identifiant', password: 'Mot de passe', code: 'Code' } : { name: 'Email or user name', password: 'Password', code: 'Code' };
  form.append(...e.form.fields.map((f) => {
    const i = document.createElement('input');
    i.type = f.kind === 'name' ? 'text' : 'password';
    i.value = f.value;
    i.maxLength = 300;
    i.placeholder = names[f.kind];
    i.setAttribute('aria-label', `${names[f.kind]}, ${e.form.site}`);
    i.autocomplete = f.kind === 'name' ? 'off' : f.kind === 'code' ? 'one-time-code' : 'new-password';
    i.spellcheck = false;
    return i;
  }), Object.assign(document.createElement('button'), { hidden: true }));
}
function sayYes() {
  if (news?.kind === 'keep') return answerKeep(true);
  const e = news?.needs;
  if (!e || $<HTMLButtonElement>('newsYes').disabled) return;
  const boxes = [...$('newsSign').querySelectorAll('input')], values = boxes.map((b) => b.value);
  const empty = boxes.find((b) => !b.value);
  if (empty) return empty.focus();
  for (const b of boxes) b.value = '';
  sounds.play('sent');
  log('event', e.kind === 'signin' ? `You filled in the sign-in of ${e.form.site}` : `You said yes: ${wording(e, lang).title}`);
  void desk.decide(e.id, true, e.kind === 'signin' ? values : undefined);
}
/* One press asks, the second one does it. */
let sureUntil = 0, unsure = 0;
$('signOut').addEventListener('click', async () => {
  const b = $<HTMLButtonElement>('signOut'), say = $('signedOut');
  clearTimeout(unsure);
  if (performance.now() > sureUntil) {
    sureUntil = performance.now() + 5000;
    b.textContent = 'Yes, sign out everywhere';
    say.textContent = '';
    unsure = window.setTimeout(() => { b.textContent = 'Sign out everywhere'; }, 5000);
    return;
  }
  sureUntil = 0;
  b.disabled = true;
  b.textContent = 'Sign out everywhere';
  say.textContent = desk.ready ? 'Signing out…' : 'Starting his computer for this. That can take a while…';
  const ok = await desk.signOut();
  b.disabled = false;
  say.textContent = ok ? 'Done. He is signed out of everything.' : 'That did not work, so he may still be signed in. Is Docker Desktop running?';
  sounds.play(ok ? 'done' : 'trouble');
  if (ok) log('event', 'You signed him out everywhere');
});
const review = new Review($<HTMLDialogElement>('review'));
review.onYes = sayYes;
review.onNo = () => $('newsNo').click();
$('newsLook').addEventListener('click', async () => {
  const e = news?.needs;
  if (e?.kind !== 'propose') return $('computer').click();
  // There is no room to read changes in the small view.
  if (window.buddyApp && page.contains('simple')) await passage.open(window.buddyApp, page.contains('computer'));
  if (news?.needs === e) review.show(e, lang);
});
$('newsYes').addEventListener('click', sayYes);
$('newsSign').addEventListener('submit', (e) => { e.preventDefault(); sayYes(); });
$('newsNo').addEventListener('click', () => { if (news?.kind === 'keep') return answerKeep(false); const e = news?.needs; if (e) { log('event', `You said no: ${wording(e, lang).title}`); void desk.decide(e.id, false); } });
function heardNews() {
  if (!news) return;
  if (news.needs) review.close();
  news = null;
  const next = later.shift();
  if (next) return showNews(next);
  $('news').hidden = true;
  page.remove('news', 'agree');
  face.sign('coil', 0);
  window.buddyApp?.news(null, null, false);
}
$('newsLater').addEventListener('click', () => { if (news?.kind === 'remind') reminders.add(Date.now() + 600_000, news.text); heardNews(); });
$('newsOk').addEventListener('click', heardNews);
$('newsForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = $<HTMLInputElement>('newsAnswer').value.trim();
  if (!text) return;
  sounds.play('sent');
  hearYou(text);
});
// While you have not seen it, he shows it with his thread now and then, less often as time passes.
let shownAt = -Infinity;
setInterval(() => {
  const now = performance.now();
  if (!news || current || now - shownAt < (now - news.since > 120_000 ? 25_000 : 7000)) return;
  shownAt = now;
  face.sign(waits(news) || news.kind === 'keep' ? 'ask' : news.kind === 'done' || news.kind === 'hand' ? 'check' : 'bang', waits(news) ? 4000 : 1800);
  face.ripple(0, 0);
}, 500);

desk.watchEdge(note, (names) => { onTheWay = { names, until: performance.now() + 60_000 }; });
desk.onChange = () => {
  drawDesk();
  // Answered, by voice, by hand or in the other box
  if (!desk.waiting) {
    for (let i = later.length - 1; i >= 0; i--) if (waits(later[i]!)) later.splice(i, 1);
    if (waits(news)) heardNews();
  }
};
desk.onStatus = (s) => { $('doing').textContent = s.detail; if (s.state === 'ready') sounds.play('on'); if (s.state === 'failed') { whyOff = s.detail; sounds.play('trouble'); note(s.detail); deskView(false); } };
desk.onEvent = (e) => {
  if (e.kind === 'step') {
    const screen = !page.contains('simple') && page.contains('computer') && !desk.yours ? $('monitor').querySelector('canvas')?.getBoundingClientRect() : null;
    if (!e.point || !screen?.width) { face.lookAt(screen?.width ? -1 : e.point ? e.point.x / 500 - 1 : 0, screen?.width ? .3 : -.9, 1600); return; }
    // He looks where he works, and his thread goes there.
    const x = screen.left + e.point.x / 1000 * screen.width, y = screen.top + e.point.y / 1000 * screen.height, r = ui.face.getBoundingClientRect();
    face.lookAt(Math.max(-1, Math.min(1, (x - r.left - r.width / 2) / 400)), Math.max(-1, Math.min(1, (y - r.top - r.height / 2) / 400)), 2200);
    reach.to({ x, y });
    return;
  }
  if (e.kind === 'hand') return handOver(e.name, e.text);
  if (e.kind === 'stopped') { if (waits(news)) heardNews(); return void log('event', 'The job was stopped'); }
  // He waits for a pause in the conversation before he speaks up.
  const speakUp = async () => {
    while (current || performance.now() - typedAt < 2000 || performance.now() - heardAt < 2000) await new Promise((r) => setTimeout(r, 250));
    const needs = e.kind === 'approve' || e.kind === 'signin' || e.kind === 'propose' ? e : null, w = needs && wording(needs, lang), words = needs ? w!.say : (e as { text: string }).text;
    if (needs ? desk.needs?.id !== needs.id : e.kind === 'ask' && !desk.waiting) return;
    sounds.play(e.kind === 'failed' ? 'trouble' : e.kind === 'done' ? 'done' : 'ask', settings.ring);
    if (needs) tell('needs', w!.text, [], needs);
    else tell(e.kind as 'ask' | 'done' | 'failed', words, e.kind === 'done' ? e.files : []);
    page.add('telling');
    log('event', e.kind === 'done' ? 'He finished the job' : needs ? `He needs you: ${w!.title}` : e.kind === 'ask' ? 'He has a question about the job' : 'The job did not work out');
    await remarkAloud(words, e.kind === 'done' ? 'happy' : e.kind === 'failed' ? 'worried' : 'curious');
    // His words give way to the card, without a gap.
    wroteAt = -Infinity;
    page.add('hushed');
    page.remove('telling');
    // What he promised to do after this
    if ((e.kind === 'done' || e.kind === 'failed') && line.length && !desk.job && !queued) void begin(line.shift()!, null, true);
  };
  void speakUp();
};
$('computer').addEventListener('click', () => {
  void (async () => {
    if (window.buddyApp && page.contains('simple')) { deskView(true); await passage.open(window.buddyApp, true); }
    if (desk.on) return deskView(true);
    startDesk();
    void desk.open();
  })();
});
// Looking away never switches anything off: he goes on working.
$('withHim').addEventListener('click', () => { if (desk.yours) void desk.control(false); deskView(false); });
$('deskOff').addEventListener('click', () => { queued = null; line.length = 0; deskView(false); sounds.play('off'); void desk.close(); });
function startDesk() {
  deskView(true);
  $('control').hidden = !desk.ready;
  $('doing').textContent = 'Starting his computer';
}
$('control').addEventListener('click', () => void desk.control(!desk.yours));
$('stopJob').addEventListener('click', () => { line.length = 0; void desk.stopJob(); });

/* ---------- simple view: only him ---------- */
let quietTimer = 0;
function stir() {
  page.remove('quiet');
  clearTimeout(quietTimer);
  quietTimer = window.setTimeout(() => { if (page.contains('simple') && document.querySelector('.senses:hover, header:hover')) stir(); else page.toggle('quiet', page.contains('simple')); }, 2600);
}
function simple(on: boolean) {
  page.toggle('simple', on);
  page.remove('typing');
  $('simple').setAttribute('aria-pressed', 'false');
  $('simple').textContent = $('simple').title = on ? 'Show everything' : 'Simple view';
  if (window.buddyApp) {
    // In the app's small view all buttons sit in one row.
    if (on) document.querySelector('.senses')!.append($('tune'), $('simple'), $('hide'));
    else document.querySelector('header')!.append($('tune'), $('simple'), $('other'), $('minimize'), $('fill'), $('hide'));
  }
  // His screen has no place in the app's small view. He keeps working, and it is there again in the full one.
  if (on && window.buddyApp && desk.yours) void desk.control(false);
  // During the passage, the window is moved in steps.
  if (!passage.busy) window.buddyApp?.compact(on);
  if (on) reach.away();
  drawShelf();
  try { localStorage.simple = on ? '1' : ''; } catch { /* storage may be off */ }
  stir();
}
$('simple').addEventListener('click', () => { if (passage.busy) return; sounds.play(page.contains('simple') ? 'grow' : 'shrink'); $('simple').blur(); if (page.contains('simple')) void passage.open(window.buddyApp, page.contains('computer')); else void passage.close(window.buddyApp); });
addEventListener('pointermove', stir);
addEventListener('keydown', (e) => {
  if (!page.contains('simple') || desk.yours) return;
  if (e.key === 'Tab') return stir();
  // Just start typing: the line appears, and goes away once the message is sent.
  if (e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey && !typing(document.activeElement)) {
    if (news?.kind === 'ask') return $('newsAnswer').focus();
    // What you type without looking could be the password: it must not end up in the conversation.
    if (news?.needs?.kind === 'signin') return $('newsSign').querySelector('input')?.focus();
    page.add('typing');
    ui.text.focus();
  }
  if (e.key === 'Escape') { page.remove('typing'); ui.text.value = ''; ui.text.blur(); }
});
$('type').addEventListener('click', () => { if (page.toggle('typing')) ui.text.focus(); });
$('form').addEventListener('submit', () => { if (page.contains('simple')) { page.remove('typing'); ui.text.blur(); } });
// A few seconds after his last words, the caption goes too.
let wroteAt = performance.now();
new MutationObserver(() => { wroteAt = performance.now(); page.remove('hushed'); }).observe(ui.say, { childList: true, characterData: true, subtree: true });
/** What he is doing for you, and how long it still shows by itself */
let step = { text: '', until: 0 };
// His words and the notes share one place, so they take turns.
setInterval(() => {
  const hushed = !current && performance.now() - wroteAt > (noteLeft > 0 ? 2500 : step.text ? 3500 : 7000);
  page.toggle('hushed', hushed);
  // Point at him while he works, and he says what he is doing.
  // Each new step shows by itself for a moment.
  const now = performance.now(), at = queued ? 'Starting his computer' : desk.job ? desk.doing ?? 'Getting started' : '';
  face.busy = !!at && !desk.waiting && !desk.yours;
  if (at !== step.text) step = { text: at, until: now + 5000 };
  // It waits until his own words have gone.
  else if (!hushed && at) step.until = now + 4000;
  const busy = page.contains('simple') && noteLeft <= 0 && !!at && !news && (!page.contains('quiet') || now < step.until);
  if (busy) ui.note.textContent = at;
  page.toggle('noted', hushed && (noteLeft > 0 || busy));
  if (hushed && noteLeft > 0) noteLeft -= 250;
}, 250);
try { if (localStorage.simple && !window.buddyApp) simple(true); } catch { /* storage may be off */ }

// Lets a gesture be simulated from the console while developing
if (import.meta.env.DEV) Object.assign(self, { buddySight: onSight });

/* ---------- inside the desktop app ---------- */
/** Shows what can be shared, and lets you choose. */
function pickScreen(host: BuddyApp): Promise<boolean> {
  const box = $<HTMLDialogElement>('pick');
  return new Promise((done) => {
    void host.sources().catch(() => []).then((all) => {
      if (!all.length) { note('Nothing to share was found.'); done(false); return; }
      $('pickList').replaceChildren(...all.map((s) => {
        const li = document.createElement('li'), b = document.createElement('button'), img = new Image(), name = document.createElement('span');
        img.src = s.picture;
        img.alt = '';
        name.textContent = s.name;
        b.append(img, name);
        b.onclick = () => { host.choose(s.id); box.close('chosen'); };
        li.append(b);
        return li;
      }));
      box.returnValue = '';
      $('pickNone').onclick = () => box.close('');
      box.addEventListener('close', () => done(box.returnValue === 'chosen'), { once: true });
      box.showModal();
    });
  });
}
if (window.buddyApp) {
  const host = window.buddyApp;
  document.documentElement.classList.add('app');
  $('float').hidden = true;
  $('minimize').hidden = $('fill').hidden = $('hide').hidden = false;
  $('fill').onclick = () => host.fill();
  host.onScreens((n) => { $('other').hidden = n < 2; });
  $('other').onclick = () => { reach.away(); void host.other(); };
  host.onBig((big) => { page.toggle('big', big); $('fill').title = big ? 'Back to a window' : 'Fill the screen'; $('fill').setAttribute('aria-label', $('fill').title); });
  addEventListener('keydown', (e) => { if (e.key === 'F11' && !page.contains('simple') && !desk.yours) { e.preventDefault(); host.fill(); } });
  $('minimize').onclick = () => host.minimize();
  $('hide').onclick = () => { sounds.play('leave'); host.hide(); };
  host.onSummon(() => { sounds.play('call'); lastActive = performance.now(); if (face.mood === 'sleepy') face.set('calm'); face.ripple(0, 0); face.play('nod'); if (page.contains('simple')) page.add('typing'); ui.text.focus(); });
  host.onSettings(() => tuning(true));
  const side = (up: boolean) => page.toggle('up', up);
  host.onSide(side);
  host.onOver((over) => {
    if (!page.contains('simple')) return;
    if (over) return stir();
    clearTimeout(quietTimer);
    quietTimer = window.setTimeout(() => page.add('quiet'), 700);
  });
  // Everything is in place before the window shows, so nothing flashes.
  page.add('simple', 'quiet', 'waking', 'asleep');
  void new Promise((r) => setTimeout(r, 80)).then(() => host.ready()).then((w) => {
    simple(w?.compact ?? true);
    page.add('quiet');
    side(w?.up ?? false);
    const ms = face.wake();
    if (ms) sounds.play('wake');
    requestAnimationFrame(() => page.remove('asleep'));
    setTimeout(() => { page.remove('waking'); wroteAt = performance.now(); }, ms + 500);
  });
  let from: { x: number; y: number } | null = null, moving = false;

  /* Carrying him, by mouse or by hand in the air. He trails behind, wobbles when you let go, and flies on when thrown. */
  const speed = { x: 0, y: 0, at: 0 };
  let flips: number[] = [], lastWay = 0, dizzyAt = -Infinity, bumped = -Infinity, flying = false;
  /** Shows how fast he goes, and notices when he is shaken back and forth. */
  function feel(vx: number, vy: number) {
    const now = performance.now(), way = Math.abs(vx) > .6 ? Math.sign(vx) : 0;
    face.carry(vx, vy);
    if (flying) return;
    if (way && way !== lastWay) { if (lastWay) flips.push(now); lastWay = way; }
    flips = flips.filter((t) => now - t < 1500);
    if (flips.length < 5 || now - dizzyAt < 6000) return;
    dizzyAt = now;
    flips = [];
    sounds.play('dizzy');
    face.sign('spiral', 2400);
    show('surprised', 2400);
    setTimeout(() => remark('shaken', 'I shook you around the screen until you were dizzy', 'You shook him'), 2300);
  }
  /** By mouse: exactly where the pointer is */
  function go(dx: number, dy: number) {
    const now = performance.now(), dt = Math.max(4, Math.min(80, now - speed.at)), k = 1 - Math.exp(-dt / 45);
    speed.x += (dx / dt - speed.x) * k;
    speed.y += (dy / dt - speed.y) * k;
    speed.at = now;
    host.move(dx, dy);
    feel(speed.x, speed.y);
  }
  function lift(byHand = false) { guide?.end(); flying = false; host.still(); speed.x = speed.y = 0; speed.at = performance.now(); lastWay = 0; face.held = true; if (!byHand) sounds.play('lift'); if (!current) show('surprised', 700); }
  function letGo() {
    const late = performance.now() - speed.at > 90;
    toss(late ? 0 : speed.x, late ? 0 : speed.y, FEEL.byMouse[settings.throwing]!);
  }
  /** Lets go of him. Fast enough, and he flies off, tumbling. from: the speed that counts as a throw, in pixels per ms. */
  function toss(vx: number, vy: number, from: number) {
    face.held = false;
    const fast = Math.hypot(vx, vy);
    if (fast < from || matchMedia('(prefers-reduced-motion: reduce)').matches) { host.still(); return land(); }
    const k = Math.min(1, 5.5 / fast);
    flying = true;
    sounds.play('throw');
    face.tumble(Math.min(fast, 5) * Math.sign(vx || 1));
    host.toss(vx * k, vy * k);
  }
  function land() { flying = false; face.ripple(0, .4); sounds.play('land'); host.moved(); }
  host.onMotion((m) => {
    if (guide?.showing || !(flying || face.held)) face.carry(m.vx, m.vy); else feel(m.vx, m.vy);
    if (m.landed) return land();
    if ((m.hitX || m.hitY) && performance.now() - bumped > 120) {
      bumped = performance.now();
      sounds.play('bump');
      face.ripple(m.hitX ? Math.sign(-m.vx) * .7 : 0, m.hitY ? Math.sign(-m.vy) * .7 : 0);
      face.play('flinch');
    }
  });
  const wide = () => window.screen.availWidth * .8, high = () => window.screen.availHeight * .85;
  body = {
    take() { lift(true); host.hold(); },
    pull(dx, dy) { host.pull(dx * wide(), dy * high()); },
    // Your hand's own speed, not his: he is always a little behind it. A bit of help makes the throw feel right.
    letGo(vx, vy) { toss(vx * wide() * 1.3, vy * high() * 1.3, FEEL.byHand[settings.throwing]!); },
  };
  // Tells the window which places are his. The rest of it is only air.
  let sent = '';
  const tellZones = () => {
    if (!page.contains('simple')) return;
    const at = (el: HTMLElement, round = false) => { const b = el.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height), round }; };
    const quiet = page.contains('quiet'), typing = page.contains('typing'), senses = document.querySelector<HTMLElement>('.senses')!;
    const list = from ? [{ x: -5000, y: -5000, width: 10_000, height: 10_000, round: false }] : [at(ui.face, quiet)];
    if (!quiet) list.push(at(senses));
    else for (const b of senses.querySelectorAll<HTMLElement>('[aria-pressed=true]')) list.push(at(b));
    if (page.contains('news')) list.push(at($('news')));
    if (typing) list.push(at($('form')));
    else if (page.contains('noted')) list.push(at(ui.note));
    else if (!page.contains('hushed') && !page.contains('waking')) list.push(at(ui.say));
    if ($<HTMLDialogElement>('pick').open) list.push(at($('pick')));
    const text = JSON.stringify(list);
    if (text !== sent) { sent = text; host.zones(list); }
  };
  setInterval(tellZones, 120);
  // Drag him anywhere on your desktop. A short press is still a click.
  ui.face.addEventListener('pointerdown', (e) => { if (page.contains('simple') && e.button === 0) { from = { x: e.screenX, y: e.screenY }; moving = false; flying = false; host.still(); ui.face.setPointerCapture(e.pointerId); tellZones(); } });
  ui.face.addEventListener('pointermove', (e) => {
    if (!from) return;
    const dx = e.screenX - from.x, dy = e.screenY - from.y;
    if (!moving && Math.hypot(dx, dy) < 5) return;
    moving = true;
    if (!face.held) lift();
    from = { x: e.screenX, y: e.screenY };
    go(dx, dy);
  });
  const drop = () => { if (moving) letGo(); from = null; };
  ui.face.addEventListener('pointerup', drop);
  ui.face.addEventListener('pointercancel', drop);
  ui.face.addEventListener('click', (e) => { if (moving) { moving = false; e.stopImmediatePropagation(); } }, true);
}

/* ---------- floating above other apps ---------- */
type Pip = { requestWindow(o: { width: number; height: number }): Promise<Window> };
const pip = (self as unknown as { documentPictureInPicture?: Pip }).documentPictureInPicture;
let floating: Window | null = null;
if (!pip) $('float').hidden = true;
$('float').addEventListener('click', async () => {
  if (floating) return floating.close();
  const w = (floating = await pip!.requestWindow({ width: 340, height: 270 }));
  for (const s of document.querySelectorAll('style,link[rel=stylesheet]')) w.document.head.append(s.cloneNode(true));
  w.document.body.className = 'floating';
  w.document.body.append(ui.stage);
  w.addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); if (!current) face.set('surprised'); } });
  w.addEventListener('drop', dropped);
  face.moveTo(w);
  camera.moveTo(w);
  press($('float'), true, 'Bring him back');
  w.addEventListener('pagehide', () => {
    floating = null;
    ui.home.append(ui.stage);
    face.moveTo(window);
    camera.moveTo(window);
    press($('float'), false, 'Float on top');
  });
});

/* ---------- what he promised to remind you of ---------- */
reminders.onChange = drawReminders;
function drawReminders() {
  $('reminders').hidden = !reminders.list.length;
  $('reminderItems').replaceChildren(...reminders.list.map((x) => {
    const li = document.createElement('li'), text = document.createElement('span'), off = document.createElement('button');
    text.textContent = x.text;
    text.append(Object.assign(document.createElement('small'), { textContent: moment(x, lang) }));
    off.textContent = 'Remove';
    off.setAttribute('aria-label', `Remove the reminder: ${x.text}`);
    off.onclick = () => reminders.remove(x);
    li.append(text, off);
    return li;
  }));
}
drawReminders();
setInterval(() => {
  const x = reminders.due(), now = performance.now();
  // He waits for a pause, but not for long: a reminder has its time.
  if (!x || current || (Date.now() - x.at < 30_000 && (now - typedAt < 2000 || now - heardAt < 2000))) return;
  // It keeps its time of now for what he says. In the list it may already wait for the next one.
  const told = { ...x };
  reminders.said(x);
  void remind(told);
}, 1000);
async function remind(x: Reminder) {
  const late = Date.now() - x.at > 120_000, text = late ? `${when(x.at, lang)}: ${x.text}` : x.text;
  sounds.play('ask', settings.ring);
  tell('remind', text, []);
  page.add('telling');
  log('event', 'Reminder');
  await remarkAloud(x.text, 'curious');
  wroteAt = -Infinity;
  page.add('hushed');
  page.remove('telling');
}

/* ---------- news from his pull requests: the server looks, this window tells it once ---------- */
let pullTelling = false;
setInterval(() => void pullNews(), 30_000);
void pullNews();
async function pullNews() {
  if (pullTelling || current) return;
  pullTelling = true;
  try {
    const r = await fetch('/api/github/news', { headers: { 'X-Buddy': '1' } });
    const found = r.ok ? ((await r.json()) as { news: PullNews[] }).news : [];
    if (!found.length || current) return;
    const text = sayPulls(found, lang);
    sounds.play('ask', settings.ring);
    tell('pull', text, []);
    // Shown on its card, so it counts as told: it is not said again after a restart.
    await fetch('/api/github/news/heard', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Buddy': '1' }, body: JSON.stringify({ ids: found.map((n) => n.id) }) }).catch(() => {});
    page.add('telling');
    log('event', 'News from a pull request');
    await remarkAloud(text, found.some((n) => n.kind === 'merged') ? 'happy' : 'curious');
    wroteAt = -Infinity;
    page.add('hushed');
    page.remove('telling');
  } catch { /* no news is not a problem to announce */ } finally { pullTelling = false; }
}

/* ---------- his memory ---------- */
$('noteForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const box = $<HTMLInputElement>('noteText'), text = box.value.trim();
  if (text) void notes.change({ op: 'add', section: 'you', text }, true).then((ok) => { if (ok) box.value = ''; });
});
// Once you have been silent for a while, he brings his notes up to date.
setInterval(() => {
  if (current || desk.job || performance.now() - Math.max(answeredAt, heardAt, typedAt) < 45_000) return;
  void notes.learn(turns, lang).then((learned) => { for (const l of learned) log('event', `He will remember: ${l}`); });
}, 5000);

/* His light falls on the room around him. */
let lit = '';
setInterval(() => { if (face.light !== lit) document.documentElement.style.setProperty('--glow', (lit = face.light)); }, 400);

/* ---------- start ---------- */
ui.say.textContent = LINES[lang].hello;
notes.onCount = (n) => { $('notesCount').textContent = n ? `, ${n} ${n === 1 ? 'note' : 'notes'}` : ', no notes yet'; };
kept.onCount = (n) => { $('guidesCount').textContent = n ? `${n} ${n === 1 ? 'guide' : 'guides'}` : 'None yet'; };
notes.onCount(0);
kept.onCount(0);
void notes.refresh();
kept.draw();
void kept.refresh();
void account.refresh();
$('githubPart').addEventListener('toggle', () => { if ($<HTMLDetailsElement>('githubPart').open) void account.refresh(); });
// If something was left unfinished, he picks it up himself. It is part of the conversation, so "yes" is an answer.
if (notes.on) void notes.hello(lang).then((hello) => { if (!hello || turns.length || current) return; ui.say.textContent = hello; log('him', hello); remember('assistant', hello); });
loadVoice();
void fetch('/api/info', { headers: { 'X-Buddy': '1' } }).then((r) => r.json()).then((i: { name: string; provider: string; ready: boolean }) => {
  document.title = $('name').textContent = i.name;
  $('provider').textContent = i.provider === 'claude' ? 'Testing with Claude' : 'Running on Nebius';
  if (!i.ready) { face.set('worried'); ui.say.textContent = PROBLEMS.no_key!; }
}).catch(() => {});
