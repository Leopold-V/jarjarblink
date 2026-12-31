import { contextBridge, ipcRenderer } from 'electron';

/** The few things the page may ask of the desktop app. */
contextBridge.exposeInMainWorld('buddyApp', {
  ready: () => ipcRenderer.invoke('ready'),
  compact: (on: boolean) => ipcRenderer.send('compact', on),
  move: (dx: number, dy: number) => ipcRenderer.send('move', dx, dy),
  zones: (list: unknown[]) => ipcRenderer.send('zones', list),
  onSide: (f: (up: boolean) => void) => { ipcRenderer.on('side', (_e, up: boolean) => f(up)); },
  onOver: (f: (over: boolean) => void) => { ipcRenderer.on('over', (_e, over: boolean) => f(over)); },
  moved: () => ipcRenderer.send('moved'),
  hide: () => ipcRenderer.send('hide'),
  minimize: () => ipcRenderer.send('minimize'),
  sources: () => ipcRenderer.invoke('sources'),
  choose: (id: string) => ipcRenderer.send('choose', id),
  onSummon: (f: () => void) => { ipcRenderer.on('summoned', () => f()); },
});
