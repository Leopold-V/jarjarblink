import { app, BrowserWindow, desktopCapturer, globalShortcut, ipcMain, Menu, nativeImage, Notification, safeStorage, screen, session, shell, Tray, utilityProcess, type UtilityProcess } from 'electron';
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Handover } from './files.ts';
import { isWish, Keeper } from './keeper.ts';
import { Motion, type Limits } from './motion.ts';
import { Door } from '../server/door.ts';
import { Aim } from './aim.ts';
import { beside, reach } from './point.ts';

/** The desktop app: one window that is either just him, floating above everything, or the full view. */
const ROOT = resolve(__dirname, '..'), PORT = 5180, HOME = `http://localhost:${PORT}`, SUMMON = 'CommandOrControl+Shift+Space', ICON = join(ROOT, 'desktop', 'icon.png');
/** In the small view he is in the middle, with free room above and below for words and buttons. Must match --side and --him in style.css. */
const HIM = { width: 360, height: 272 }, SIDE = 236, SMALL = { width: HIM.width, height: HIM.height + 2 * SIDE };
type Box = { x: number; y: number; width: number; height: number };
type Zone = Box & { round: boolean };
/** spot: where he is, without the room around him */
type Memory = { spot: { x: number; y: number } | null; full: Box | null; /** You made the full view a window with its button. Otherwise it fills the screen. */ framed?: boolean };
const file = () => join(app.getPath('userData'), 'window.json');
let memory: Memory = { spot: null, full: null };
// He always starts in the small view.
let compact = true, up = false, big = false, through = false, zones: Zone[] = [];
/** New at each start. Only the server and the window ever get it. */
const KEY = randomBytes(32).toString('hex'), door = new Door(PORT, KEY);
const files = new Handover(HOME, door.cookie);
let notice: Notification | null = null;
let win: BrowserWindow | null = null, tray: Tray | null = null, server: UtilityProcess | null = null;
let shown = false, quitting = false, chosen: string | null = null;

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => summon());

const remember = () => { try { writeFileSync(file(), JSON.stringify(memory)); } catch { /* not important */ } };
/** A saved place may be on a screen that is no longer there. */
const visible = (b: Box) => screen.getAllDisplays().some(({ workArea: w }) => b.x + b.width > w.x + 60 && b.x < w.x + w.width - 60 && b.y >= w.y - 10 && b.y < w.y + w.height - 60);

/** How far his middle may go. A side that leads to another screen stays open. */
function limits(cx: number, cy: number, margin: number): Limits {
  const { workArea: w } = screen.getDisplayNearestPoint({ x: Math.round(cx), y: Math.round(cy) }), all = screen.getAllDisplays();
  const leads = (x: number, y: number) => all.some(({ bounds: b }) => x >= b.x && x < b.x + b.width && y >= b.y && y < b.y + b.height);
  return {
    left: leads(w.x - margin, cy) ? -Infinity : w.x + margin, right: leads(w.x + w.width + margin, cy) ? Infinity : w.x + w.width - margin,
    top: leads(cx, w.y - margin) ? -Infinity : w.y + margin, bottom: leads(cx, w.y + w.height + margin) ? Infinity : w.y + w.height - margin,
  };
}
const middle = (s: { x: number; y: number }) => ({ x: s.x + HIM.width / 2, y: s.y + HIM.height / 2 });
/** Puts him somewhere, never off the screen. Words and buttons go above him when there is no room below. */
function putHim(x: number, y: number) {
  if (!win) return;
  const m = middle({ x, y }), l = limits(m.x, m.y, 90);
  const spot = { x: Math.round(Math.max(l.left, Math.min(l.right, m.x)) - HIM.width / 2), y: Math.round(Math.max(l.top, Math.min(l.bottom, m.y)) - HIM.height / 2) };
  memory.spot = spot;
  // Compare with where the window really is. The remembered place says nothing about that when the app has just started.
  const b = win.getBounds();
  if (b.x === spot.x && b.y === spot.y - SIDE && b.width === SMALL.width && b.height === SMALL.height) return;
  win.setBounds({ x: spot.x, y: spot.y - SIDE, ...SMALL });
  const { workArea: w } = screen.getDisplayNearestPoint({ x: Math.round(m.x), y: Math.round(m.y) }), now = words ? words === 'up' : spot.y + HIM.height + SIDE > w.y + w.height;
  if (now !== up) { up = now; win.webContents.send('side', up); }
}
/** The side his words must take while he shows something, so they don't cover it */
let words: 'up' | 'down' | null = null;
const part = { x: 0, y: 0 };
/** Carried or thrown by hand, he moves here, on a clock of its own. */
const motion = new Motion();
let clock: NodeJS.Timeout | null = null, ticked = 0, told = 0;
function still() { motion.stop(); if (clock) clearInterval(clock); clock = null; }
function run() {
  ticked = performance.now();
  clock ??= setInterval(() => {
    if (!win || !compact || motion.mode === 'still') return still();
    const going = motion.mode === 'going', now = performance.now(), m = motion.step(now - ticked, limits(motion.x, motion.y, motion.mode === 'flying' ? 128 : 90));
    ticked = now;
    putHim(m.x - HIM.width / 2, m.y - HIM.height / 2);
    if (going && m.landed) { still(); win.webContents.send('motion', { ...m, landed: false, vx: 0, vy: 0 }); const next = arrived; arrived = null; next?.(); return; }
    // The page only draws the effect, so half as often is enough.
    if (m.hitX || m.hitY || m.landed || now - told > 28) { told = now; win.webContents.send('motion', m); }
    if (m.landed) { still(); keepPlace(); }
  }, 8);
}

/* ---------- "show me": he flies next to something and puts his thread around it ---------- */
/** The screen that is shared, if it is a whole one */
let shared: string | null = null;
/** Where he was before he went to show something */
let home: { x: number; y: number } | null = null;
let arrived: (() => void) | null = null, showing = 0;
/** A see-through window, only for his thread and only as large as it needs. It never takes a click or a key. */
let sheet: BrowserWindow | null = null, sheetReady: Promise<unknown> = Promise.resolve();
/** Where the mouse was, to know what "this" means */
const aim = new Aim();
setInterval(() => {
  if (!shared) return aim.clear();
  const p = screen.getCursorScreenPoint(), b = win?.isVisible() && !win.isMinimized() ? win.getBounds() : null;
  // In the small view, the air around him is not him.
  aim.see(p.x, p.y, !!b && !through && p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height, performance.now());
}, 100).unref();
const sharedDisplay = () => screen.getAllDisplays().find((d) => String(d.id) === shared) ?? null;
function openSheet(size: Box) {
  if (!sheet) {
    sheet = new BrowserWindow({ ...size, show: false, frame: false, transparent: true, hasShadow: false, focusable: false, skipTaskbar: true, resizable: false, backgroundColor: '#00000000', title: 'His thread', webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false } });
    sheet.setIgnoreMouseEvents(true);
    sheet.setAlwaysOnTop(true, 'floating');
    sheet.webContents.on('will-navigate', (e) => e.preventDefault());
    sheet.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    sheetReady = sheet.loadURL(`${HOME}/pointer.html`);
  }
  sheet.setBounds(size);
  return sheet;
}
function goTo(x: number, y: number, then: () => void) {
  if (!memory.spot) return;
  const m = middle(memory.spot);
  still();
  arrived = then;
  motion.go(m.x, m.y, x, y);
  run();
}
/** About where it is: he sets off at once, and showPlace corrects the last bit. */
function approach(x: number, y: number) {
  const d = sharedDisplay();
  if (!win || !compact || !memory.spot || !d) return;
  const b = d.bounds, m = middle(memory.spot), to = beside({ x: b.x + x * b.width - 40, y: b.y + y * b.height - 12, width: 80, height: 24 }, m, d.workArea);
  showing++;
  home ??= { ...m };
  win.showInactive();
  words = to.words;
  goTo(to.x, to.y, () => {});
}
type Line = { top: number; bottom: number; left: number; right: number };
function showPlace(p: Box & { lines?: Line[]; above?: number; below?: number }) {
  const display = sharedDisplay();
  if (!win || !compact || !memory.spot || !display) return;
  const mine = ++showing, b = display.bounds, target = { x: b.x + p.x * b.width, y: b.y + p.y * b.height, width: p.width * b.width, height: p.height * b.height };
  const m = middle(memory.spot), to = beside(target, m, display.workArea);
  home ??= { ...m };
  if (sheet?.isVisible()) void sheet.webContents.executeJavaScript('hide()').catch(() => {});
  win.showInactive();
  words = to.words;
  goTo(to.x, to.y, () => {
    if (mine !== showing || !win) return;
    const a = reach(to, target), edge = 40, x = Math.floor(Math.max(b.x, Math.min(a.x, target.x) - edge)), y = Math.floor(Math.max(b.y, Math.min(a.y, target.y) - edge));
    const area = { x, y, width: Math.ceil(Math.min(b.x + b.width, Math.max(a.x, target.x + target.width) + edge)) - x, height: Math.ceil(Math.min(b.y + b.height - 1, Math.max(a.y, target.y + target.height) + edge)) - y };
    const s = openSheet(area);
    void sheetReady.then(() => {
      if (mine !== showing) return;
      s.showInactive();
      win?.moveTop();
      const round = (v: number) => Math.round(v * 10) / 10, across = (v: number) => round(b.x + v * b.width - x), down = (v: number) => round(b.y + v * b.height - y);
      const free = (v?: number) => (v === undefined ? null : round(v * b.height));
      const lines = p.lines?.map((l) => ({ top: down(l.top), bottom: down(l.bottom), left: across(l.left), right: across(l.right) })) ?? null;
      win?.webContents.send('there', Math.sign(target.x + target.width / 2 - to.x), Math.max(-1, Math.min(1, (target.y + target.height / 2 - to.y) / 160)));
      return s.webContents.executeJavaScript(`show(${JSON.stringify({ x: round(a.x - x), y: round(a.y - y) })}, ${JSON.stringify({ x: round(target.x - x), y: round(target.y - y), width: round(target.width), height: round(target.height), above: free(p.above), below: free(p.below) })}, ${JSON.stringify(lines)})`);
    }).catch((e) => console.error('His thread:', e instanceof Error ? e.message : e));
  });
}
/** Takes his thread back, but he stays where he is: the next step comes soon. */
function pullBack() {
  const mine = ++showing;
  arrived = null;
  if (motion.mode === 'going') still();
  if (sheet?.isVisible()) { void sheet.webContents.executeJavaScript('hide()').catch(() => {}); setTimeout(() => { if (mine === showing) sheet?.hide(); }, 450); }
}
/** Takes his thread back. back: he also returns to where he was, unless you have moved him yourself. */
function endShow(back: boolean) {
  showing++;
  arrived = null;
  words = null;
  const s = sheet, mine = showing;
  if (s?.isVisible()) { void s.webContents.executeJavaScript('hide()').catch(() => {}); setTimeout(() => { if (mine === showing) s.hide(); }, 450); }
  const h = home;
  home = null;
  if (h && back && compact) goTo(h.x, h.y, keepPlace);
}

/** Where the full view goes: where you left it, perhaps on your other screen. */
function fullBounds(): Box {
  const kept = memory.full && visible(memory.full) ? memory.full : null, area = screen.getDisplayMatching(kept ?? win!.getBounds()).workArea;
  if (!memory.framed) return area;
  const width = Math.min(1280, area.width - 80), height = Math.min(860, area.height - 60);
  return kept ?? { width, height, x: area.x + Math.round((area.width - width) / 2), y: area.y + Math.round((area.height - height) / 2) };
}
function place() {
  if (!win) return;
  const area = screen.getDisplayMatching(win.getBounds()).workArea;
  win.setResizable(!compact);
  win.setMinimumSize(compact ? SMALL.width : 920, compact ? SMALL.height : 640);
  if (compact) {
    const spot = memory.spot && visible({ ...HIM, ...memory.spot }) ? memory.spot : { x: area.x + area.width - HIM.width + 24, y: area.y + area.height - HIM.height + 16 };
    putHim(spot.x, spot.y);
  } else {
    letThrough(false);
    win.setBounds(fullBounds());
    big = !memory.framed;
    win.webContents.send('big', big);
  }
  win.setAlwaysOnTop(compact, 'floating');
  win.setSkipTaskbar(compact);
}
function keepPlace() {
  if (!win || win.isMinimized() || !win.isVisible()) return;
  if (!compact && !big) memory.full = win.getBounds();
  remember();
}
/** Fills the screen, or goes back. Done by hand, because Windows does not maximize see-through windows properly. */
function fill(on: boolean) {
  if (!win || compact || on === big) return;
  if (on) { keepPlace(); big = true; memory.framed = false; remember(); win.setBounds(screen.getDisplayMatching(win.getBounds()).workArea); }
  else { big = false; memory.framed = true; place(); remember(); }
  win.webContents.send('big', big);
}
/** The empty room around him must not get in the way: clicks there go to whatever is behind. */
function letThrough(on: boolean) {
  if (!win || on === through) return;
  through = on;
  win.setIgnoreMouseEvents(on);
  win.webContents.send('over', !on);
}
function watchPointer() {
  if (!win || !compact || !memory.spot || !win.isVisible()) return;
  const p = screen.getCursorScreenPoint(), x = p.x - memory.spot.x, y = p.y - memory.spot.y + SIDE;
  letThrough(!zones.some((z) => z.round
    ? ((x - z.x - z.width / 2) / (z.width / 2)) ** 2 + ((y - z.y - z.height / 2) / (z.height / 2)) ** 2 <= 1
    : x >= z.x && x <= z.x + z.width && y >= z.y && y <= z.y + z.height));
}
function summon() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  win.webContents.send('summoned');
}

/** The part that thinks, speaks, hears and runs his computer. */
function startServer() {
  return new Promise<void>((ready, fail) => {
    const p = (server = utilityProcess.fork(join(ROOT, 'dist-app', 'server.mjs'), [], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), BUDDY_KEY: KEY, BUDDY_TESTING: app.isPackaged ? '' : '1' }, stdio: 'inherit', serviceName: 'Jarjarblink' }));
    const keeper = new Keeper(join(app.getPath('userData'), 'github.key'), safeStorage);
    p.on('message', (m) => { if (m === 'ready') ready(); else if (isWish(m)) p.postMessage(keeper.answer(m)); });
    p.on('exit', (code) => { server = null; fail(new Error(`The helper stopped (${code})`)); if (!quitting) app.quit(); });
  });
}

function openWindow() {
  win = new BrowserWindow({
    ...SMALL, show: false, frame: false, transparent: true, hasShadow: false, backgroundColor: '#00000000', title: 'Jarjarblink', icon: join(ROOT, 'desktop', 'icon.png'),
    // He must keep moving and listening when another window is in front.
    webPreferences: { preload: join(ROOT, 'dist-app', 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' },
  });
  place();
  win.on('close', (e) => { if (!quitting) { e.preventDefault(); win?.hide(); } });
  // A double click on the top bar asks Windows to maximize: do it our way.
  win.on('maximize', () => { win?.unmaximize(); fill(true); });
  // Moved or resized by hand: that is his new normal size.
  const byHand = () => {
    if (!win) return;
    const b = win.getBounds(), w = screen.getDisplayMatching(b).workArea;
    if (big && (Math.abs(b.x - w.x) > 8 || Math.abs(b.y - w.y) > 8 || Math.abs(b.width - w.width) > 16 || Math.abs(b.height - w.height) > 16)) { big = false; win.webContents.send('big', false); }
    keepPlace();
  };
  win.on('moved', byHand);
  win.on('resized', byHand);
  // Only his own page runs in this window. Links open in the normal browser.
  win.webContents.on('will-navigate', (e, url) => { if (new URL(url).origin !== HOME) e.preventDefault(); });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) void shell.openExternal(url); return { action: 'deny' }; });
  // The page asks to be shown when he is ready to wake up. If it never does, show it anyway.
  setTimeout(() => { if (win && !shown) win.show(); }, 10_000);
  setInterval(watchPointer, 50);
  void win.loadURL(HOME + door.way);
}

const ours = (url: string | undefined) => { try { return new URL(url ?? '').origin === HOME; } catch { return false; } };
function setPermissions() {
  const allowed = new Set(['media', 'display-capture', 'clipboard-sanitized-write', 'fullscreen']);
  session.defaultSession.setPermissionRequestHandler((_w, what, answer, details) => answer(allowed.has(what) && ours(details.requestingUrl)));
  session.defaultSession.setPermissionCheckHandler((_w, what, origin) => allowed.has(what) && ours(origin));
  // The page shows the choice. Without one made by the user, nothing is shared.
  session.defaultSession.setDisplayMediaRequestHandler((request, answer) => {
    const id = chosen;
    chosen = null;
    shared = null;
    const none = () => { try { answer({}); } catch { /* the page is told that nothing was shared */ } };
    if (!id || !ours(request.securityOrigin)) return none();
    void desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 0, height: 0 } }).then((all) => { const video = all.find((s) => s.id === id); if (!video) return none(); const all2 = screen.getAllDisplays(); shared = !video.id.startsWith('screen') ? null : video.display_id && all2.some((d) => String(d.id) === video.display_id) ? video.display_id : all2.length === 1 ? String(all2[0]!.id) : null; answer({ video }); }).catch(none);
  });
}

function listen() {
  const fromHim = (e: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) => e.sender === win?.webContents && ours(e.senderFrame?.url);
  ipcMain.handle('ready', (e) => {
    if (!fromHim(e)) return null;
    if (!shown) { shown = true; win?.show(); }
    count();
    return { compact, up };
  });
  ipcMain.on('compact', (e, on: unknown) => {
    if (!fromHim(e) || on === compact) return;
    keepPlace();
    big = false;
    endShow(false);
    still();
    compact = on === true;
    place();
    remember();
  });
  /* The way into the full view and back, in steps, because the page plays the light in between. */
  let lives: { x: number; y: number } | null = null;
  ipcMain.handle('open', (e, computer: unknown) => {
    if (!fromHim(e) || !win || !compact || !memory.spot) return;
    endShow(false);
    lives = { ...memory.spot };
    const b = fullBounds();
    return new Promise<void>((there) => {
      goTo(b.x + (computer === true ? b.width - 180 : b.width * .36), b.y + (computer === true ? 120 : b.height * .4), there);
      // You may catch him on the way.
      setTimeout(there, 1100);
    });
  });
  ipcMain.handle('grow', (e) => {
    if (!fromHim(e) || !win || !compact || !memory.spot) return null;
    const m = middle(memory.spot);
    still();
    arrived = null;
    memory.spot = lives ?? memory.spot;
    lives = null;
    compact = false;
    place();
    remember();
    const b = win.getBounds();
    return { x: m.x - b.x, y: m.y - b.y };
  });
  ipcMain.handle('shrink', (e, x: unknown, y: unknown) => {
    if (!fromHim(e) || !win || compact || !numbers(x, y)) return;
    keepPlace();
    const b = win.getBounds(), from = { x: b.x + (x as number) - HIM.width / 2, y: b.y + (y as number) - HIM.height / 2 };
    big = false;
    compact = true;
    // First where he would live, so that a saved place on a screen that is gone is corrected.
    place();
    const home = middle(memory.spot!);
    remember();
    putHim(from.x, from.y);
    const mine = showing;
    setTimeout(() => { if (compact && motion.mode === 'still' && mine === showing) goTo(home.x, home.y, keepPlace); }, 420);
  });
  ipcMain.handle('other', (e) => {
    const all = screen.getAllDisplays();
    if (!fromHim(e) || !win || compact || all.length < 2) return;
    const here = screen.getDisplayMatching(win.getBounds()), next = all[(all.findIndex((d) => d.id === here.id) + 1) % all.length]!.workArea, b = memory.full ?? { width: 1280, height: 860 };
    const width = Math.min(b.width, next.width - 40), height = Math.min(b.height, next.height - 40);
    memory.full = { width, height, x: next.x + Math.round((next.width - width) / 2), y: next.y + Math.round((next.height - height) / 2) };
    place();
    remember();
  });
  const count = () => win?.webContents.send('screens', screen.getAllDisplays().length);
  screen.on('display-added', count);
  screen.on('display-removed', count);
  const numbers = (...n: unknown[]) => n.every(Number.isFinite);
  ipcMain.on('move', (e, dx: unknown, dy: unknown) => {
    if (!fromHim(e) || !compact || !memory.spot || !numbers(dx, dy)) return;
    if (home) endShow(false);
    still();
    // On a scaled screen the mouse moves by parts of a pixel. They add up, or slow movements would be lost.
    part.x += dx as number; part.y += dy as number;
    const x = Math.trunc(part.x), y = Math.trunc(part.y);
    part.x -= x; part.y -= y;
    if (x || y) putHim(memory.spot.x + x, memory.spot.y + y);
  });
  ipcMain.handle('canShow', (e) => fromHim(e) && !!sharedDisplay());
  ipcMain.on('show', (e, p: Parameters<typeof showPlace>[0]) => {
    const part = (...v: unknown[]) => numbers(...v) && v.every((n) => (n as number) >= 0 && (n as number) <= 1);
    if (!fromHim(e) || !p || !part(p.x, p.y, p.width, p.height)) return;
    const lines = Array.isArray(p.lines) && p.lines.length <= 60 && p.lines.every((l) => l && part(l.top, l.bottom, l.left, l.right)) ? p.lines : undefined;
    showPlace({ x: p.x, y: p.y, width: p.width, height: p.height, ...(lines ? { lines } : {}), ...(part(p.above) ? { above: p.above } : {}), ...(part(p.below) ? { below: p.below } : {}) });
  });
  ipcMain.on('approach', (e, x: unknown, y: unknown) => { if (fromHim(e) && numbers(x, y) && [x, y].every((v) => (v as number) >= 0 && (v as number) <= 1)) approach(x as number, y as number); });
  ipcMain.on('unshow', (e, stay: unknown) => { if (fromHim(e)) { if (stay === true) pullBack(); else endShow(true); } });
  ipcMain.handle('pointed', (e, since: unknown, last: unknown) => {
    const d = sharedDisplay();
    if (!fromHim(e) || !d || !numbers(since)) return null;
    const now = performance.now(), p = aim.rested(now - Math.max(0, Math.min(20_000, since as number)), now, last === true), b = d.bounds;
    return p && p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height ? { x: (p.x - b.x) / b.width, y: (p.y - b.y) / b.height } : null;
  });
  // Where he is on the shared screen, so that he can tell his own movements from yours
  ipcMain.handle('where', (e) => {
    const d = sharedDisplay();
    if (!fromHim(e) || !win || !d) return null;
    const w = win.getBounds(), b = d.bounds;
    return { x: (w.x - b.x) / b.width, y: (w.y - b.y) / b.height, width: w.width / b.width, height: w.height / b.height };
  });
  ipcMain.on('take', (e) => { if (fromHim(e) && compact && memory.spot) { if (home) endShow(false); const m = middle(memory.spot); motion.take(m.x, m.y); run(); } });
  ipcMain.on('pull', (e, dx: unknown, dy: unknown) => { if (fromHim(e) && numbers(dx, dy)) motion.pull(dx as number, dy as number); });
  ipcMain.on('toss', (e, vx: unknown, vy: unknown) => {
    if (!fromHim(e) || !compact || !memory.spot || !numbers(vx, vy)) return;
    const m = middle(memory.spot), most = (v: number) => Math.max(-8, Math.min(8, v));
    motion.toss(m.x, m.y, most(vx as number), most(vy as number));
    run();
  });
  ipcMain.on('still', (e) => { if (fromHim(e) && motion.mode !== 'going') still(); });
  ipcMain.on('zones', (e, list: unknown) => {
    if (!fromHim(e) || !Array.isArray(list)) return;
    zones = list.slice(0, 12).filter((z: Zone) => z && [z.x, z.y, z.width, z.height].every(Number.isFinite));
    watchPointer();
  });
  ipcMain.on('moved', (e) => { if (fromHim(e)) keepPlace(); });
  ipcMain.on('hide', (e) => { if (fromHim(e)) win?.hide(); });
  const named = (x: unknown): x is string => typeof x === 'string' && x.length > 0 && x.length < 260;
  ipcMain.handle('take', async (e, name: unknown) => {
    if (!fromHim(e) || !named(name)) return false;
    return files.take(name).then(() => true, (x) => { console.error('File:', x instanceof Error ? x.message : x); return false; });
  });
  ipcMain.on('prepare', (e, name: unknown) => { if (fromHim(e) && named(name)) files.prepare(name); });
  ipcMain.on('carry', (e, name: unknown) => {
    const path = fromHim(e) && named(name) ? files.prepared(name) : null;
    if (path) e.sender.startDrag({ file: path, icon: nativeImage.createFromPath(ICON).resize({ width: 48, height: 48 }) });
  });
  ipcMain.handle('lift', async (e) => (fromHim(e) ? files.lift().catch((x) => { console.error('File:', x instanceof Error ? x.message : x); return { files: [], left: 0 }; }) : { files: [], left: 0 }));
  ipcMain.on('carryOut', (e) => {
    const all = fromHim(e) ? files.lifted() : [];
    if (all.length) e.sender.startDrag({ file: all[0]!, files: all, icon: nativeImage.createFromPath(ICON).resize({ width: 48, height: 48 }) });
  });
  ipcMain.on('news', (e, title: unknown, text: unknown, muted: unknown) => {
    if (!fromHim(e)) return;
    notice?.close();
    notice = null;
    tray?.setToolTip(named(title) ? `${win?.getTitle()}: ${title}` : win?.getTitle() ?? 'Jarjarblink');
    // When you can see and hear him, that is enough.
    if (!named(title) || typeof text !== 'string' || !Notification.isSupported()) return;
    if (muted !== true && win?.isVisible() && !win.isMinimized()) return;
    notice = new Notification({ title, body: text.slice(0, 300), icon: ICON, silent: true });
    notice.on('click', () => { if (win?.isMinimized()) win.restore(); win?.show(); win?.focus(); });
    notice.show();
  });
  ipcMain.on('fill', (e) => { if (fromHim(e)) fill(!big); });
  ipcMain.on('minimize', (e) => { if (fromHim(e)) win?.minimize(); });
  ipcMain.handle('sources', async (e) => {
    if (!fromHim(e)) return [];
    const all = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 200 } });
    return all.filter((s) => (s.name !== win?.getTitle() && s.name !== 'His thread') || s.id.startsWith('screen')).map((s) => ({ id: s.id, name: s.name, picture: s.thumbnail.toDataURL() }));
  });
  ipcMain.on('choose', (e, id: unknown) => { if (fromHim(e) && typeof id === 'string') chosen = id; });
}

function openTray() {
  tray = new Tray(nativeImage.createFromPath(join(ROOT, 'desktop', 'icon.png')).resize({ width: 32, height: 32 }));
  const menu = () => tray?.setContextMenu(Menu.buildFromTemplate([
    { label: 'Call him (Ctrl+Shift+Space)', click: summon },
    { label: 'Settings', click: () => { if (win?.isMinimized()) win.restore(); win?.show(); win?.webContents.send('settings'); } },
    { label: 'Hide', click: () => win?.hide() },
    { type: 'separator' },
    ...(app.isPackaged ? [{ label: 'Start with the computer', type: 'checkbox' as const, checked: app.getLoginItemSettings().openAtLogin, click: (i: Electron.MenuItem) => app.setLoginItemSettings({ openAtLogin: i.checked }) }] : []),
    { label: 'Quit', click: () => app.quit() },
  ]));
  tray.setToolTip('Jarjarblink');
  tray.on('click', () => (win?.isVisible() ? win.hide() : summon()));
  menu();
}

// Windows shows notifications only for a program it can name.
if (process.platform === 'win32') app.setAppUserModelId(app.isPackaged ? 'app.buddy.desktop' : process.execPath);

void app.whenReady().then(async () => {
  try { memory = { ...memory, ...JSON.parse(readFileSync(file(), 'utf8')) }; } catch { /* first start */ }
  setPermissions();
  listen();
  await startServer();
  openWindow();
  openTray();
  if (!globalShortcut.register(SUMMON, summon)) console.warn('Ctrl+Shift+Space is already used by another program.');
}).catch((e) => { console.error(e instanceof Error ? e.message : e); app.quit(); });

app.on('window-all-closed', () => { /* he stays in the tray */ });
app.on('before-quit', (e) => {
  if (quitting && !server) return;
  quitting = true;
  globalShortcut.unregisterAll();
  files.clear();
  if (!server) return;
  // Give the helper time to switch off his computer.
  e.preventDefault();
  const leave = () => {
    server = null;
    // He must never stay behind unseen: he would block the next start.
    setTimeout(() => process.kill(process.pid, 'SIGKILL'), 2000);
    app.exit(0);
  };
  const force = setTimeout(() => { server?.kill(); leave(); }, 8000);
  server.once('exit', () => { clearTimeout(force); leave(); });
  server.postMessage('stop');
});
