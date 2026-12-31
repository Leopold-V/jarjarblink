import { contextBridge, ipcRenderer } from 'electron';

/** The few things the page may ask of the desktop app. */
contextBridge.exposeInMainWorld('buddyApp', {
  isCompact: () => ipcRenderer.invoke('compact?'),
  compact: (on: boolean) => ipcRenderer.send('compact', on),
  move: (dx: number, dy: number) => ipcRenderer.send('move', dx, dy),
  moved: () => ipcRenderer.send('moved'),
  hide: () => ipcRenderer.send('hide'),
  minimize: () => ipcRenderer.send('minimize'),
  sources: () => ipcRenderer.invoke('sources'),
  choose: (id: string) => ipcRenderer.send('choose', id),
  onSummon: (f: () => void) => { ipcRenderer.on('summoned', () => f()); },
});
