import { contextBridge, ipcRenderer } from 'electron';

/** The few things the page may ask of the desktop app. */
contextBridge.exposeInMainWorld('buddyApp', {
  ready: () => ipcRenderer.invoke('ready'),
  compact: (on: boolean) => ipcRenderer.send('compact', on),
  move: (dx: number, dy: number) => ipcRenderer.send('move', dx, dy),
  hold: () => ipcRenderer.send('take'),
  pull: (dx: number, dy: number) => ipcRenderer.send('pull', dx, dy),
  toss: (vx: number, vy: number) => ipcRenderer.send('toss', vx, vy),
  still: () => ipcRenderer.send('still'),
  zones: (list: unknown[]) => ipcRenderer.send('zones', list),
  onSide: (f: (up: boolean) => void) => { ipcRenderer.on('side', (_e, up: boolean) => f(up)); },
  onOver: (f: (over: boolean) => void) => { ipcRenderer.on('over', (_e, over: boolean) => f(over)); },
  onMotion: (f: (m: unknown) => void) => { ipcRenderer.on('motion', (_e, m: unknown) => f(m)); },
  moved: () => ipcRenderer.send('moved'),
  take: (name: string) => ipcRenderer.invoke('take', name),
  prepare: (name: string) => ipcRenderer.send('prepare', name),
  carry: (name: string) => ipcRenderer.send('carry', name),
  news: (title: string | null, text: string | null, muted: boolean) => ipcRenderer.send('news', title, text, muted),
  onSettings: (f: () => void) => { ipcRenderer.on('settings', () => f()); },
  hide: () => ipcRenderer.send('hide'),
  fill: () => ipcRenderer.send('fill'),
  onBig: (f: (big: boolean) => void) => { ipcRenderer.on('big', (_e, big: boolean) => f(big)); },
  minimize: () => ipcRenderer.send('minimize'),
  sources: () => ipcRenderer.invoke('sources'),
  choose: (id: string) => ipcRenderer.send('choose', id),
  onSummon: (f: () => void) => { ipcRenderer.on('summoned', () => f()); },
});
