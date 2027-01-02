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
  /** A job a problem ended, kept until he goes on with it, a newer one fails, or you choose another job instead */
  unfinished: string | null = null;
  /** The job he is doing now is that unfinished one, picked up again */
  private goingOn = false;
  doing: string | null = null;
  waiting = false;
  /** The card that needs your hand: a yes, or a sign-in */
  needs: Extract<JobEvent, { kind: 'approve' | 'signin' | 'propose' }> | null = null;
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
    const rfb = (this.rfb = new Screen(this.target, `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/computer/screen`, { credentials: { password } }));
    rfb.scaleViewport = true;
    rfb.background = 'transparent';
    rfb.viewOnly = !this.yours;
    rfb.addEventListener('disconnect', () => { if (this.rfb === rfb && this.on) setTimeout(() => { if (this.rfb === rfb && this.on) void this.connect(password); }, 1500); });
  }
  /**
   * You have the mouse on his screen and carry a file past its edge: there your own computer has to take over,
   * because to it his screen is only a picture.
   */
  watchEdge(say: (text: string) => void, mine: (names: string[]) => void) {
    const host = window.buddyApp;
    if (!host) return;
    let down = false, asked = false;
    addEventListener('pointerdown', (e) => { down = this.yours && e.button === 0 && e.target instanceof HTMLCanvasElement && this.target.contains(e.target); asked = false; }, true);
    for (const up of ['pointerup', 'pointercancel']) addEventListener(up, () => { down = false; }, true);
    addEventListener('pointermove', (e) => {
      const r = this.target.querySelector('canvas')?.getBoundingClientRect();
      if (!down || asked || !r || (e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom)) return;
      asked = true;
      void host.lift().then(({ files, left }) => {
        if (!files.length && !left) return;
        const held = down;
        // On his side the drag is called off, so nothing is moved or pinned there.
        if (held) {
          this.rfb?.sendKey(0xff1b, 'Escape');
          window.dispatchEvent(new MouseEvent('mouseup', { button: 0, buttons: 0, clientX: e.clientX, clientY: e.clientY }));
          down = false;
        }
        if (!files.length) return say('Only files up to 50 MB can come over, no folders.');
        if (!held) return say('That was quick. Hold it at the edge for a moment, then it comes with you.');
        mine(files);
        if (left) say('Folders and files over 50 MB stay there.');
        host.carryOut();
      });
    }, true);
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

  /** more: what you said when he goes on with a job that a problem ended */
  async start(task: string, language: string, tune: Tune, more: string | null = null): Promise<boolean> {
    const r = await call('/api/job', { task, language, tune, ...(more === null ? {} : { resume: true, more }) });
    if (!r.ok) return false;
    this.job = task;
    // Only going on with it uses the offer up: a job that was waiting its turn must not lose it.
    this.goingOn = more !== null;
    if (this.goingOn) this.unfinished = null;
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
        this.needs = e.kind === 'approve' || e.kind === 'signin' || e.kind === 'propose' ? e : null;
        this.waiting = e.kind === 'ask' || !!this.needs;
        const over = e.kind === 'done' || e.kind === 'failed' || e.kind === 'stopped';
        if (e.kind === 'hand' && e.text === undefined) await this.refresh();
        // A failure is the new offer. Another job ending well, or being stopped, leaves the offer standing;
        // the unfinished job itself, finished or stopped by you, leaves nothing to offer.
        if (over) { if (e.kind === 'failed') this.unfinished = this.job; else if (this.goingOn) this.unfinished = null; this.goingOn = false; this.job = this.doing = null; await this.refresh(); }
        this.onChange();
        this.onEvent(e);
        if (over) return;
      }
    }
  }
  /**
   * The job that an addition lets him go on with, or null. about: the job he was doing when you said it.
   * If that one ended well meanwhile, your words belong to it and must not wake up an older job that failed.
   */
  goesOn(about: string | null) { return about === null || about === this.unfinished ? this.unfinished : null; }
  /** You chose a different job instead of going on with the unfinished one: the offer ends there. */
  forgetUnfinished() { this.unfinished = null; }
  /** Adds something to the job he is doing. False if it was already over. */
  async tell(text: string) { return call('/api/job/tell', { text }).then((r) => r.ok, () => false); }
  /** Something for the job he is doing. text: null for a file he already has. False if the job was over. */
  async pass(name: string, text: string | null) { return call('/api/job/give', { name, text: text?.slice(0, 12_000) ?? null }).then((r) => r.ok, () => false); }
  async answer(text: string) { this.waiting = false; this.needs = null; this.onChange(); await call('/api/job/answer', { text }); }
  async decide(id: number, yes: boolean, values?: string[]) {
    const asked = this.needs;
    if (asked?.id !== id) return;
    this.needs = null;
    this.waiting = false;
    this.onChange();
    await call('/api/job/decide', { id, yes, ...(values ? { values } : {}), ...(asked.kind === 'propose' ? { print: asked.card.print } : {}) }).catch(() => {});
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
