import { app, BrowserWindow, desktopCapturer, globalShortcut, ipcMain, Menu, nativeImage, screen, session, shell, Tray, utilityProcess, type UtilityProcess } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** The desktop app: one window that is either just him, floating above everything, or the full view. */
const ROOT = resolve(__dirname, '..'), PORT = 5180, HOME = `http://localhost:${PORT}`, SUMMON = 'CommandOrControl+Shift+Space';
/** In the small view he is in the middle, with free room above and below for words and buttons. Must match --side and --him in style.css. */
const HIM = { width: 360, height: 272 }, SIDE = 172, SMALL = { width: HIM.width, height: HIM.height + 2 * SIDE };
type Box = { x: number; y: number; width: number; height: number };
type Zone = Box & { round: boolean };
/** spot: where he is, without the room around him */
type Memory = { spot: { x: number; y: number } | null; full: Box | null };
const file = () => join(app.getPath('userData'), 'window.json');
let memory: Memory = { spot: null, full: null };
// He always starts in the small view.
let compact = true, up = false, through = false, zones: Zone[] = [];
let win: BrowserWindow | null = null, tray: Tray | null = null, server: UtilityProcess | null = null;
let shown = false, quitting = false, chosen: string | null = null;

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => summon());

const remember = () => { try { writeFileSync(file(), JSON.stringify(memory)); } catch { /* not important */ } };
/** A saved place may be on a screen that is no longer there. */
const visible = (b: Box) => screen.getAllDisplays().some(({ workArea: w }) => b.x + b.width > w.x + 60 && b.x < w.x + w.width - 60 && b.y >= w.y - 10 && b.y < w.y + w.height - 60);

/** Puts him somewhere, never off the screen. Words and buttons go above him when there is no room below. */
function putHim(x: number, y: number) {
  if (!win) return;
  const { workArea: w } = screen.getDisplayNearestPoint({ x: Math.round(x + HIM.width / 2), y: Math.round(y + HIM.height / 2) });
  const keep = (v: number, size: number, from: number, room: number) => Math.round(Math.max(from + 90 - size / 2, Math.min(from + room - 90 - size / 2, v)));
  const spot = (memory.spot = { x: keep(x, HIM.width, w.x, w.width), y: keep(y, HIM.height, w.y, w.height) });
  win.setBounds({ x: spot.x, y: spot.y - SIDE, ...SMALL });
  const now = spot.y + HIM.height + SIDE > w.y + w.height;
  if (now !== up) { up = now; win.webContents.send('side', up); }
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
    const width = Math.min(1280, area.width - 80), height = Math.min(860, area.height - 60);
    win.setBounds(memory.full && visible(memory.full) ? memory.full : { width, height, x: area.x + Math.round((area.width - width) / 2), y: area.y + Math.round((area.height - height) / 2) });
  }
  win.setAlwaysOnTop(compact, 'floating');
  win.setSkipTaskbar(compact);
}
function keepPlace() {
  if (!win || win.isMinimized() || !win.isVisible()) return;
  if (!compact) memory.full = win.getBounds();
  remember();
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
    const p = (server = utilityProcess.fork(join(ROOT, 'dist-app', 'server.mjs'), [], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), BUDDY_TESTING: app.isPackaged ? '' : '1' }, stdio: 'inherit', serviceName: 'Buddy' }));
    p.on('message', (m) => { if (m === 'ready') ready(); });
    p.on('exit', (code) => { server = null; fail(new Error(`The helper stopped (${code})`)); if (!quitting) app.quit(); });
  });
}

function openWindow() {
  win = new BrowserWindow({
    ...SMALL, show: false, frame: false, transparent: true, hasShadow: false, backgroundColor: '#00000000', title: 'Buddy', icon: join(ROOT, 'desktop', 'icon.png'),
    // He must keep moving and listening when another window is in front.
    webPreferences: { preload: join(ROOT, 'dist-app', 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' },
  });
  place();
  win.on('close', (e) => { if (!quitting) { e.preventDefault(); win?.hide(); } });
  win.on('moved', keepPlace);
  win.on('resized', keepPlace);
  // Only his own page runs in this window. Links open in the normal browser.
  win.webContents.on('will-navigate', (e, url) => { if (new URL(url).origin !== HOME) e.preventDefault(); });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) void shell.openExternal(url); return { action: 'deny' }; });
  // The page asks to be shown when he is ready to wake up. If it never does, show it anyway.
  setTimeout(() => { if (win && !shown) win.show(); }, 10_000);
  setInterval(watchPointer, 50);
  void win.loadURL(HOME);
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
    const none = () => { try { answer({}); } catch { /* the page is told that nothing was shared */ } };
    if (!id || !ours(request.securityOrigin)) return none();
    void desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 0, height: 0 } }).then((all) => { const video = all.find((s) => s.id === id); if (video) answer({ video }); else none(); }).catch(none);
  });
}

function listen() {
  const fromHim = (e: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) => e.sender === win?.webContents && ours(e.senderFrame?.url);
  ipcMain.handle('ready', (e) => {
    if (!fromHim(e)) return null;
    if (!shown) { shown = true; win?.show(); }
    return { compact, up };
  });
  ipcMain.on('compact', (e, on: unknown) => {
    if (!fromHim(e) || on === compact) return;
    keepPlace();
    compact = on === true;
    place();
    remember();
  });
  ipcMain.on('move', (e, dx: unknown, dy: unknown) => {
    if (!fromHim(e) || !compact || !memory.spot || !Number.isFinite(dx) || !Number.isFinite(dy)) return;
    putHim(memory.spot.x + (dx as number), memory.spot.y + (dy as number));
  });
  ipcMain.on('zones', (e, list: unknown) => {
    if (!fromHim(e) || !Array.isArray(list)) return;
    zones = list.slice(0, 12).filter((z: Zone) => z && [z.x, z.y, z.width, z.height].every(Number.isFinite));
    watchPointer();
  });
  ipcMain.on('moved', (e) => { if (fromHim(e)) keepPlace(); });
  ipcMain.on('hide', (e) => { if (fromHim(e)) win?.hide(); });
  ipcMain.on('minimize', (e) => { if (fromHim(e)) win?.minimize(); });
  ipcMain.handle('sources', async (e) => {
    if (!fromHim(e)) return [];
    const all = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 200 } });
    return all.filter((s) => s.name !== 'Buddy' || s.id.startsWith('screen')).map((s) => ({ id: s.id, name: s.name, picture: s.thumbnail.toDataURL() }));
  });
  ipcMain.on('choose', (e, id: unknown) => { if (fromHim(e) && typeof id === 'string') chosen = id; });
}

function openTray() {
  tray = new Tray(nativeImage.createFromPath(join(ROOT, 'desktop', 'icon.png')).resize({ width: 32, height: 32 }));
  const menu = () => tray?.setContextMenu(Menu.buildFromTemplate([
    { label: 'Call him (Ctrl+Shift+Space)', click: summon },
    { label: 'Hide', click: () => win?.hide() },
    { type: 'separator' },
    ...(app.isPackaged ? [{ label: 'Start with the computer', type: 'checkbox' as const, checked: app.getLoginItemSettings().openAtLogin, click: (i: Electron.MenuItem) => app.setLoginItemSettings({ openAtLogin: i.checked }) }] : []),
    { label: 'Quit', click: () => app.quit() },
  ]));
  tray.setToolTip('Buddy');
  tray.on('click', () => (win?.isVisible() ? win.hide() : summon()));
  menu();
}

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
  if (!server) return;
  // Give the helper time to switch off his computer.
  e.preventDefault();
  const force = setTimeout(() => server?.kill(), 8000);
  server.once('exit', () => { clearTimeout(force); server = null; app.exit(0); });
  server.postMessage('stop');
});
