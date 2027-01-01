import type { TableItem } from './files.ts';

/** A piece of text or a link that he hands you while he works */
export type Handed = { name: string; text: string };
export type Slip = { key: string; name: string; kind: 'file' | 'text'; side: 'you' | 'him'; text?: string };

/** What lies between the two of you. Your things on one side, his on the other, the newest first. */
export function slips(table: TableItem[], files: { name: string }[], given: ReadonlySet<string>, handed: readonly Handed[]): Slip[] {
  const shared = new Set(files.map((f) => f.name)), out: Slip[] = [];
  for (const i of [...table].reverse()) if (!shared.has(i.name)) out.push({ key: `t${i.id}`, name: i.name, kind: i.kind === 'text' && i.handed ? 'text' : 'file', side: 'you', ...(i.kind === 'text' && i.handed ? { text: i.text } : {}) });
  handed.toReversed().forEach((h, n) => out.push({ key: `h${handed.length - n}`, name: h.name, kind: 'text', side: 'him', text: h.text }));
  for (const f of files) out.push({ key: `f${f.name}`, name: f.name, kind: 'file', side: given.has(f.name) ? 'you' : 'him' });
  return out;
}

const LINK = /^https?:\/\/[^\s<>"]+$/i;
/** Text you drop or paste becomes something on the table, with a short name to talk about it. */
export function nameOf(text: string): string {
  const t = text.trim();
  if (LINK.test(t)) try { const u = new URL(t); return `${u.hostname.replace(/^www\./, '')}${u.pathname.length > 1 ? u.pathname.slice(0, 24) : ''}`; } catch { /* then it is just text */ }
  const line = t.split('\n')[0]!.trim();
  return line.length > 34 ? `${line.slice(0, 33).replace(/\s+\S*$/, '')}…` : line;
}
/** From a drop or the clipboard. A link comes with its address, not only its words. */
export function textOf(data: DataTransfer | null): string {
  const link = data?.getData('text/uri-list').split(/\r?\n/).find((l) => LINK.test(l));
  return (link ?? data?.getData('text/plain') ?? '').trim().slice(0, 100_000);
}
