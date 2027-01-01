import { chmodSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';

/** The part of Electron that locks something with your account on this computer (on Windows: DPAPI). */
type Lock = { isEncryptionAvailable(): boolean; encryptString(s: string): Buffer; decryptString(b: Buffer): string; getSelectedStorageBackend?(): string };
export type Wish = { safe: 'save' | 'load' | 'clear'; id: number; text?: string };
export const isWish = (m: unknown): m is Wish => !!m && typeof m === 'object' && ['save', 'load', 'clear'].includes((m as Wish).safe) && Number.isInteger((m as Wish).id);

/** Keeps the one key he has, in a file that only your account on this computer can open. Without a real lock nothing is kept. */
export class Keeper {
  private path: string;
  private lock: Lock;
  constructor(path: string, lock: Lock) { this.path = path; this.lock = lock; }
  answer(w: Wish): { safe: 'answer'; id: number; ok: boolean; text: string | null } {
    const said = (ok: boolean, text: string | null = null) => ({ safe: 'answer' as const, id: w.id, ok, text });
    try {
      if (w.safe === 'clear') { rmSync(this.path, { force: true }); return said(true); }
      let file: Buffer | null = null;
      if (w.safe === 'load') { try { file = readFileSync(this.path); } catch { return said(true); } }
      // On some Linux systems there is no safe, and Electron would only pretend.
      if (!this.lock.isEncryptionAvailable() || (process.platform === 'linux' && this.lock.getSelectedStorageBackend?.() === 'basic_text')) return said(false);
      if (file) return said(true, this.lock.decryptString(file));
      if (typeof w.text !== 'string' || !w.text || w.text.length > 20_000) return said(false);
      const next = `${this.path}.new`;
      writeFileSync(next, this.lock.encryptString(w.text), { mode: 0o600 });
      chmodSync(next, 0o600);
      renameSync(next, this.path);
      return said(true);
    } catch { return said(false); }
  }
}
