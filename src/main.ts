import type { ChatRequest, Turn } from '../server/types.ts';
import { think, BrainError } from './brain.ts';
import { Camera, SharedScreen, type Sight } from './eyes.ts';
import { Face } from './face.ts';
import { readItem, type TableItem } from './files.ts';
import { HeldSign, Presence, Wave } from './presence.ts';
import { parseReply, takeSentences, type Mood } from './reply.ts';
import { Ears, loudness, Mouth, type Lang } from './voice.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const ui = { face: $('face'), say: $('say'), stage: $('stage'), home: $('home'), log: $('log'), items: $('items'), note: $('note'), text: $<HTMLInputElement>('text'), mic: $('mic'), cam: $('cam'), screen: $('screen'), drop: $('drop'), lang: $<HTMLSelectElement>('lang'), view: $('view'), preview: $<HTMLVideoElement>('preview'), sees: $('sees') };

const LINES = {
  en: { hello: "Hey. I'm at the desk next to yours.", there: 'There you are.', back: 'Welcome back.', cant: "I can't open that kind of file yet.", big: 'That one is too big for me.', hi: 'Hey, hello!', yes_: 'Yes? I’m listening.', yes: 'Yes (thumbs up)', no: 'No (thumbs down)' },
  fr: { hello: 'Salut. Je suis au bureau d’à côté.', there: 'Ah, te voilà.', back: 'Content de te revoir.', cant: 'Je ne sais pas encore ouvrir ce type de fichier.', big: 'Celui-là est trop gros pour moi.', hi: 'Hé, salut !', yes_: 'Oui ? Je t’écoute.', yes: 'Oui (pouce levé)', no: 'Non (pouce baissé)' },
};
const PROBLEMS: Record<string, string> = {
  no_key: 'I have no Nebius key yet. Add NEBIUS_API_KEY to the .env file and restart.',
  bad_key: 'Nebius refused the key in the .env file.',
  no_credit: 'The Nebius account is out of credit.',
  not_logged_in: 'Claude is not logged in on this computer. Run "claude" in a terminal, log in, then try again.',
  busy: 'I need a short break: the usage limit was reached. Try again in a moment.',
  failed: "I couldn't think just now. The terminal shows why.",
};

let lang: Lang = 'en';
try { if (localStorage.lang === 'fr' || (!localStorage.lang && navigator.language.startsWith('fr'))) lang = 'fr'; } catch { /* storage may be off */ }
ui.lang.value = lang;

const face = new Face(ui.face), mouth = new Mouth(), ears = new Ears(), camera = new Camera(), screen = new SharedScreen();
const turns: Turn[] = [];
const table: TableItem[] = [];
let current: AbortController | null = null;
let spoken: string[] = [];
let askedAt = -Infinity;
let lastActive = performance.now();

const note = (t: string) => { ui.note.textContent = t; };
const press = (b: HTMLElement, on: boolean, label: string) => { b.setAttribute('aria-pressed', String(on)); b.textContent = label; };
const rest = () => { face.phase = ears.on ? 'listening' : 'idle'; };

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

/** Stops him mid-sentence. He remembers only what he had time to say. */
function interrupt() {
  if (!current) return;
  current.abort();
  current = null;
  mouth.stop();
  if (spoken.length) remember('assistant', spoken.join(' ') + ' (interrupted)');
  spoken = [];
  ears.resume();
  rest();
}

async function say(text: string, mood: Mood | null) {
  await mouth.say(text, lang, () => {
    ears.pause();
    if (mood) face.set(mood);
    face.phase = 'speaking';
    ui.say.textContent = text;
    spoken.push(text);
  });
}

async function turn(text: string, shown = text) {
  interrupt();
  lastActive = performance.now();
  const mine = (current = new AbortController());
  remember('user', text);
  log(shown === text ? 'you' : 'event', shown);
  face.set('thinking');
  face.phase = 'thinking';
  // A cough or a passing noise must not cancel the answer. Escape and his face still do.
  ears.pause();
  const extra: ChatRequest['images'] = [];
  const senses = { camera: camera.on, screen: screen.on };
  let reply = '';
  try {
    // He may ask to look once at the camera and once at the screen before answering.
    for (let looks = 0; looks < 3; looks++) {
      let next = 0, talks: Promise<void>[] = [], bubble: HTMLElement | null = null;
      const hear = (raw: string, final: boolean) => {
        if (mine !== current) return;
        const p = parseReply(raw);
        if (p.waiting || p.look) return;
        const got = takeSentences(p.body, next, final);
        next = got.next;
        bubble ??= log('him', '');
        bubble.textContent = p.body;
        bubble.scrollIntoView({ block: 'end' });
        for (const s of got.sentences) talks.push(say(s, p.mood));
      };
      const pictures = table.filter((i) => i.kind === 'image').slice(-3).map((i) => ({ label: i.name, dataUrl: i.dataUrl }));
      const raw = await think({
        language: lang, turns, senses,
        files: table.filter((i) => i.kind === 'text').map(({ name, text }) => ({ name, text })),
        images: [...pictures, ...extra],
      }, mine.signal, (soFar) => hear(soFar, false));
      if (mine !== current) return;
      const p = parseReply(raw);
      if (p.look) {
        const shot = p.look === 'camera' ? camera.snapshot() : screen.snapshot();
        senses[p.look] = false;
        if (shot) { extra.push({ label: p.look, dataUrl: shot }); log('event', p.look === 'camera' ? 'He looked through the camera' : 'He looked at your screen', shot); }
        continue;
      }
      hear(raw, true);
      reply = p.body.trim();
      await Promise.all(talks);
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
    log('event', problem);
  }
  spoken = [];
  current = null;
  lastActive = performance.now();
  ears.resume();
  rest();
}

/** A short line of his own that costs no AI call. */
async function quip(text: string, mood: Mood) {
  if (current) return;
  const mine = (current = new AbortController());
  await say(text, mood);
  if (mine !== current) return;
  spoken = [];
  current = null;
  ears.resume();
  rest();
}

/* ---------- typing and clicking ---------- */
$('form').addEventListener('submit', (e) => {
  e.preventDefault();
  const t = ui.text.value.trim();
  if (!t) return;
  ui.text.value = '';
  void turn(t);
});
ui.face.addEventListener('click', () => {
  if (current) return interrupt();
  lastActive = performance.now();
  face.set('surprised');
  setTimeout(() => { if (face.mood === 'surprised') face.set('calm'); }, 700);
});
addEventListener('keydown', (e) => { if (e.key === 'Escape') interrupt(); });
addEventListener('pointermove', (e) => {
  lastActive = performance.now();
  if (camera.on) return;
  const r = ui.home.getBoundingClientRect();
  face.lookAt((e.clientX - r.left - r.width / 2) / (innerWidth * .45), (e.clientY - r.top - r.height / 2) / (innerHeight * .45));
});
ui.lang.addEventListener('change', () => {
  lang = ui.lang.value as Lang;
  try { localStorage.lang = lang; } catch { /* storage may be off */ }
  if (ears.on) { ears.stop(); ears.start(lang); }
});
$('mute').addEventListener('click', () => {
  mouth.muted = !mouth.muted;
  press($('mute'), mouth.muted, mouth.muted ? 'Muted' : 'Mute him');
  if (mouth.muted) self.speechSynthesis?.cancel();
});
setInterval(() => {
  if (!current && !ears.on && performance.now() - lastActive > 120_000 && face.mood !== 'sleepy') face.set('sleepy');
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
}
async function take(files: File[]) {
  const names: string[] = [];
  let refused: string | null = null;
  for (const f of files.slice(0, 10)) {
    const item = await readItem(f).catch(() => 'unsupported' as const);
    if (typeof item === 'string') refused = item === 'too_big' ? LINES[lang].big : LINES[lang].cant;
    else { table.push(item); names.push(item.name); }
  }
  drawTable();
  if (names.length) void turn(`(I just put this on the table: ${names.join(', ')}. Tell me in a sentence or two what you notice that matters most.)`, `You showed him ${names.join(', ')}`);
  else if (refused) void quip(refused, 'worried');
}
const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files');
let beforeDrop: Mood = 'calm';
addEventListener('dragover', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  if (ui.drop.hidden) { beforeDrop = face.mood; ui.drop.hidden = false; if (!current) face.set('surprised'); }
  const r = ui.home.getBoundingClientRect();
  face.lookAt((e.clientX - r.left - r.width / 2) / (r.width / 2), (e.clientY - r.top - r.height / 2) / (r.height / 2));
});
addEventListener('dragleave', (e) => { if (!e.relatedTarget) { ui.drop.hidden = true; if (!current) face.set(beforeDrop); } });
function dropped(e: DragEvent) {
  if (!hasFiles(e)) return;
  e.preventDefault();
  ui.drop.hidden = true;
  void take([...e.dataTransfer!.files]);
}
addEventListener('drop', dropped);
addEventListener('paste', (e) => { const f = [...(e.clipboardData?.files ?? [])]; if (f.length) { e.preventDefault(); void take(f); } });
const picker = $<HTMLInputElement>('picker');
$('add').addEventListener('click', () => picker.click());
picker.addEventListener('change', () => { void take([...picker.files!]); picker.value = ''; });

/* ---------- hearing ---------- */
let stopLevel: (() => void) | null = null;
if (!Ears.available) ui.mic.hidden = true;
ui.mic.addEventListener('click', async () => {
  if (ears.on) { ears.stop(); earsOff(); return; }
  try { stopLevel = await loudness((l) => face.hear(l)); }
  catch { note('The microphone is blocked. Allow it from the icon in the address bar.'); return; }
  ears.start(lang);
  press(ui.mic, true, 'Listening');
  note('Just talk. Chrome turns your speech into text using Google’s service.');
  if (!current) rest();
});
function earsOff() { stopLevel?.(); stopLevel = null; press(ui.mic, false, 'Microphone off'); note(''); if (!current) rest(); }
ears.onPartial = (t) => { lastActive = performance.now(); ui.say.textContent = t; face.nodOnce(); if (!current && face.mood !== 'curious') face.set('curious'); };
ears.onSentence = (t) => void turn(t);
ears.onProblem = (code) => { earsOff(); note(code === 'denied' ? 'The microphone is blocked. Allow it from the icon in the address bar.' : code === 'offline' ? 'Speech recognition needs an internet connection, and works best in Chrome.' : 'Speech recognition stopped. Turn the microphone on again.'); };
mouth.onWord = () => face.sayWord();

/* ---------- seeing ---------- */
const presence = new Presence(), held = new HeldSign(), wave = new Wave();
let facing = false, handAt = -Infinity;
const sees = (t: string) => { if (ui.sees.textContent !== t) ui.sees.textContent = t; };
function onSight(s: Sight) {
  const now = performance.now();
  if (s.kind === 'face') {
    if (now - handAt > 500) sees(s.face ? 'He sees you' : 'He is looking for you');
    if (s.face) {
      lastActive = now;
      face.lookAt(s.face.x * 1.5, s.face.y * 1.3, 700);
      // You turned towards him: he nods.
      if (s.face.facing && !facing && !current && face.mood === 'calm') face.nodOnce();
      facing = s.face.facing;
    }
    const event = presence.update(!!s.face, now);
    if (event === 'arrived') void quip(LINES[lang].there, 'happy');
    if (event === 'returned') void quip(LINES[lang].back, 'happy');
    if (event === 'left' && !current) face.set('sleepy');
    return;
  }
  const waved = wave.update(s.hand?.x ?? null, now);
  const sign = held.update(s.sign, now, current ? 300 : 800);
  if (s.hand) sees(s.sign === 'Open_Palm' ? 'He sees your open hand' : s.sign === 'Thumb_Up' || s.sign === 'Thumb_Down' ? 'He sees your thumb' : 'He sees your hand');
  if (s.hand) lastActive = handAt = now;
  if (waved && !current) return void quip(LINES[lang].hi, 'happy');
  if (sign === 'Open_Palm') {
    // While he thinks, a raised hand changes nothing: cancelling then would look like he ignored you.
    if (current && face.phase === 'speaking') { interrupt(); face.set('curious'); log('event', 'You raised a hand, so he stopped'); }
    else if (!current) void quip(LINES[lang].yes_, 'curious');
  }
  if ((sign === 'Thumb_Up' || sign === 'Thumb_Down') && !current && now - askedAt < 20_000) {
    askedAt = -Infinity;
    void turn(sign === 'Thumb_Up' ? LINES[lang].yes : LINES[lang].no);
  }
}
function cameraOff() {
  camera.stop();
  ui.view.hidden = true;
  ui.preview.srcObject = null;
  press(ui.cam, false, 'Camera off');
}
ui.cam.addEventListener('click', async () => {
  if (camera.on) { cameraOff(); note(''); return; }
  press(ui.cam, true, 'Starting');
  try {
    const tracking = await camera.start(onSight);
    if (!camera.on) return;
    ui.preview.srcObject = camera.stream;
    ui.view.hidden = false;
    press(ui.cam, true, 'Camera on');
    sees(tracking.face || tracking.hands ? 'He is looking for you' : 'Tracking is off');
    note(tracking.face && tracking.hands ? 'Wave to say hello, raise a hand to stop him, or answer with a thumb. A picture leaves your computer only when he looks, and it shows in the conversation.'
      : tracking.face ? 'He can follow your face, but hand signs could not load.'
      : tracking.hands ? 'He can see hand signs, but face tracking could not load.'
      : 'He can look when you ask, but tracking could not load. Check your connection.');
  } catch {
    cameraOff();
    note('The camera is blocked, missing or used by another app.');
  }
});
ui.screen.addEventListener('click', async () => {
  const off = () => press(ui.screen, false, 'Share screen');
  if (screen.on) { screen.stop(); off(); return; }
  try { await screen.start(off); press(ui.screen, true, 'Sharing screen'); note('Ask him about what is on your screen. He gets a picture only when he looks.'); } catch { off(); }
});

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

/* ---------- start ---------- */
ui.say.textContent = LINES[lang].hello;
void fetch('/api/info', { headers: { 'X-Buddy': '1' } }).then((r) => r.json()).then((i: { name: string; provider: string; ready: boolean }) => {
  document.title = $('name').textContent = i.name;
  $('provider').textContent = i.provider === 'claude' ? 'Testing with Claude' : 'Running on Nebius';
  if (!i.ready) { face.set('worried'); ui.say.textContent = PROBLEMS.no_key!; }
}).catch(() => {});
