import { app, shell } from 'electron';
import { mkdtempSync, rmSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { extname, join, parse } from 'node:path';

/** Brings files from his computer to yours. They were made by an AI that reads the web, so they are treated like any download. */
const OPENS = new Set(['.pdf', '.txt', '.md', '.csv', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.xlsx', '.ods', '.docx', '.odt', '.pptx']);
const LIMIT = 50_000_000;

/** A name that is safe on every system */
export function safeName(name: string) {
  const { name: base, ext } = parse(name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '').slice(-150));
  return `${!base || base.startsWith('.') || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(base) ? `_${base}` : base}${ext}`;
}

export class Handover {
  private home: string;
  private headers: Record<string, string>;
  private temp = '';
  /** cookie: opens the door of the server, see server/door.ts */
  constructor(home: string, cookie: string) { this.home = home; this.headers = { 'X-Buddy': '1', Cookie: cookie }; }

  private async fetch(name: string, from = `files/${encodeURIComponent(name)}`) {
    const r = await fetch(`${this.home}/api/computer/${from}`, { headers: this.headers });
    if (!r.ok) throw new Error('his computer did not give the file');
    const data = Buffer.from(await r.arrayBuffer());
    if (data.length > LIMIT) throw new Error('too large');
    return data;
  }
  /** Saves without ever replacing something you have. */
  private async save(folder: string, name: string, data: Buffer) {
    await mkdir(folder, { recursive: true });
    const { name: base, ext } = parse(safeName(name));
    for (let i = 1; ; i++) {
      const path = join(folder, i === 1 ? base + ext : `${base} (${i})${ext}`);
      try { await writeFile(path, data, { flag: 'wx' }); } catch (e) { if ((e as { code?: string }).code === 'EEXIST' && i < 500) continue; throw e; }
      // Windows then knows it did not come from this computer, and opens it with care.
      if (process.platform === 'win32') await writeFile(`${path}:Zone.Identifier`, '[ZoneTransfer]\r\nZoneId=3\r\n').catch(() => {});
      return path;
    }
  }
  async take(name: string) {
    const path = await this.save(join(app.getPath('downloads'), 'Jarjarblink'), name, await this.fetch(name));
    if (OPENS.has(extname(path).toLowerCase())) { if (await shell.openPath(path)) shell.showItemInFolder(path); } else shell.showItemInFolder(path);
  }
  /** The latest version, ready to be dragged */
  prepare(name: string) {
    const path = (async () => this.save(this.room(), name, await this.fetch(name)))();
    path.then((p) => this.done.set(name, p), () => {});
  }
  private room() {
    this.temp ||= mkdtempSync(join(app.getPath('temp'), 'buddy-'));
    return mkdtempSync(join(this.temp, 'f'));
  }
  private inHand: string[] = [];
  /** What you are dragging on his screen, brought over while you hold it. left: folders and files that are too large */
  async lift(): Promise<{ files: string[]; left: number }> {
    this.inHand = [];
    const r = await fetch(`${this.home}/api/computer/held`, { headers: this.headers });
    if (!r.ok) return { files: [], left: 0 };
    const { files, left } = (await r.json()) as { files: string[]; left: number };
    this.inHand = await Promise.all(files.map(async (name, i) => this.save(this.room(), name, await this.fetch(name, `held/${i}`))));
    return { files, left };
  }
  /** Once only: what you carried is yours now. */
  lifted() { const all = this.inHand; this.inHand = []; return all; }
  private done = new Map<string, string>();
  prepared(name: string) { return this.done.get(name) ?? null; }
  clear() { if (this.temp) try { rmSync(this.temp, { recursive: true, force: true }); } catch { /* still open in a program */ } }
}
