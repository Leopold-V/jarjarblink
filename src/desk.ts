import type RFB from '@novnc/novnc';
import type { ComputerState } from '../server/computer.ts';
import type { JobEvent } from '../server/job.ts';
import type { Tune } from '../server/tune.ts';

const HEADERS = { 'X-Buddy': '1', 'Content-Type': 'application/json' };
const call = (path: string, body?: unknown) => fetch(path, { method: body === undefined ? 'GET' : 'POST', headers: HEADERS, body: body === undefined ? undefined : JSON.stringify(body) });
export type SharedFile = { name: string; size: number };

/** Buddy's computer as seen from the page: his live screen, his job, and the shared folder. */
export class Desk {
  ready = false;
  /** You have the mouse */
  yours = false;
  job: string | null = null;
  doing: string | null = null;
  waiting = false;
  /** The card that needs your hand: a yes, or a sign-in */
  needs: Extract<JobEvent, { kind: 'approve' | 'signin' }> | null = null;
  files: SharedFile[] = [];
  onChange: () => void = () => {};
  onEvent: (e: JobEvent) => void = () => {};
  onStatus: (s: ComputerState) => void = () => {};
  private rfb: RFB | null = null;
  /** Switched on, or starting */
  on = false;
  private target: HTMLElement;

  constructor(target: HTMLElement) { this.target = target; }

  private opening: Promise<void> = Promise.resolve();
  /** Starts his computer. Ends when it is ready, or has failed. */
  open(): Promise<void> {
    if (!this.on) { this.on = true; this.opening = this.begin(); }
    return this.opening;
  }
  private async begin() {
    await call('/api/computer/start', {});
    while (this.on) {
      const s = (await call('/api/computer').then((r) => r.json()).catch(() => ({ state: 'failed', detail: 'His computer does not answer.' }))) as ComputerState;
      if (!this.on) return;
      this.onStatus(s);
      if (s.state === 'ready') { await this.connect(s.screenKey ?? ''); this.ready = true; await this.refresh(); return; }
      if (s.state === 'failed') { this.on = false; return; }
      await new Promise((r) => setTimeout(r, 700));
    }
  }
  private async connect(password: string) {
    const { default: Screen } = await import('@novnc/novnc');
    this.rfb?.disconnect();
    const rfb = (this.rfb = new Screen(this.target, `ws://${location.host}/api/computer/screen`, { credentials: { password } }));
    rfb.scaleViewport = true;
    rfb.background = 'transparent';
    rfb.viewOnly = !this.yours;
    rfb.addEventListener('disconnect', () => { if (this.rfb === rfb && this.on) setTimeout(() => { if (this.rfb === rfb && this.on) void this.connect(password); }, 1500); });
  }
  async close() {
    this.on = this.ready = this.yours = this.waiting = false;
    this.job = this.doing = this.needs = null;
    this.files = [];
    const old = this.rfb;
    this.rfb = null;
    old?.disconnect();
    await call('/api/computer/stop', {});
    this.onChange();
  }
  async control(yours: boolean) {
    this.yours = yours;
    if (this.rfb) { this.rfb.viewOnly = !yours; if (yours) this.rfb.focus(); }
    this.onChange();
    await call('/api/job/control', { yours });
  }

  async start(task: string, language: string, tune: Tune): Promise<boolean> {
    const r = await call('/api/job', { task, language, tune });
    if (!r.ok) return false;
    this.job = task;
    this.doing = null;
    this.onChange();
    void this.follow();
    return true;
  }
  private async follow() {
    for (let from = 0; this.job; ) {
      const r = await call(`/api/job/events?from=${from}`).then((x) => (x.ok ? (x.json() as Promise<{ events: JobEvent[] }>) : null)).catch(() => null);
      if (!r) { await new Promise((w) => setTimeout(w, 1500)); if (!this.on) return; continue; }
      from += r.events.length;
      for (const e of r.events) {
        if (e.kind === 'step' && e.note) this.doing = e.note;
        this.needs = e.kind === 'approve' || e.kind === 'signin' ? e : null;
        this.waiting = e.kind === 'ask' || !!this.needs;
        const over = e.kind === 'done' || e.kind === 'failed' || e.kind === 'stopped';
        if (e.kind === 'hand' && e.text === undefined) await this.refresh();
        if (over) { this.job = this.doing = null; await this.refresh(); }
        this.onChange();
        this.onEvent(e);
        if (over) return;
      }
    }
  }
  /** Adds something to the job he is doing. False if it was already over. */
  async tell(text: string) { return call('/api/job/tell', { text }).then((r) => r.ok, () => false); }
  /** Something for the job he is doing. text: null for a file he already has. False if the job was over. */
  async pass(name: string, text: string | null) { return call('/api/job/give', { name, text: text?.slice(0, 12_000) ?? null }).then((r) => r.ok, () => false); }
  async answer(text: string) { this.waiting = false; this.needs = null; this.onChange(); await call('/api/job/answer', { text }); }
  async decide(id: number, yes: boolean, values?: string[]) {
    if (this.needs?.id !== id) return;
    this.needs = null;
    this.waiting = false;
    this.onChange();
    await call('/api/job/decide', { id, yes, ...(values ? { values } : {}) }).catch(() => {});
  }
  /** Of every website, on his computer. True when it is certain. */
  async signOut() { return call('/api/computer/signout', {}).then((r) => r.ok, () => false); }
  async stopJob() { await call('/api/job/stop', {}); }

  /** What is on his screen now */
  async picture(): Promise<string | null> {
    const r = await call('/api/computer/picture').then((x) => (x.ok ? x.json() : null)).catch(() => null) as { picture: string } | null;
    return r && `data:image/jpeg;base64,${r.picture}`;
  }

  async refresh() {
    if (!this.on) return;
    this.files = await call('/api/computer/files').then((r) => (r.ok ? r.json() : [])).catch(() => []) as SharedFile[];
    this.onChange();
  }
  async give(file: File): Promise<boolean> {
    if (file.size > 50_000_000) return false;
    const r = await fetch(`/api/computer/files/${encodeURIComponent(file.name)}`, { method: 'PUT', headers: { 'X-Buddy': '1' }, body: file }).catch(() => null);
    return !!r?.ok;
  }
  /** Puts a file on your computer: straight in your Downloads, or through the browser. */
  async take(name: string) {
    if (window.buddyApp) return void (await window.buddyApp.take(name));
    await this.download(name);
  }
  private async download(name: string) {
    const r = await fetch(`/api/computer/files/${encodeURIComponent(name)}`, { headers: { 'X-Buddy': '1' } });
    if (!r.ok) return;
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(await r.blob()), download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  }
}
