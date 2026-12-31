export type TableItem = { id: number; name: string; kind: 'text'; text: string } | { id: number; name: string; kind: 'image'; dataUrl: string };

const TEXT = /\.(txt|md|csv|tsv|json|ya?ml|xml|html?|css|[cm]?[jt]sx?|py|java|cs|c|h|cpp|go|rs|rb|php|sql|sh|ps1|log|toml|ini|srt)$/i;
export const MAX_TEXT_BYTES = 400_000;
let id = 0;

export function kindOf(f: { name: string; type: string; size: number }): 'text' | 'image' | 'too_big' | 'unsupported' {
  if (/^image\/(png|jpeg|webp|gif|bmp)$/.test(f.type)) return f.size > 30_000_000 ? 'too_big' : 'image';
  if (TEXT.test(f.name) || f.type.startsWith('text/')) return f.size > MAX_TEXT_BYTES ? 'too_big' : 'text';
  return 'unsupported';
}

export function toJpeg(source: CanvasImageSource, w: number, h: number, max: number): string {
  const scale = Math.min(1, max / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * scale));
  c.height = Math.max(1, Math.round(h * scale));
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(source, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.82);
}

export async function readItem(f: File): Promise<TableItem | 'too_big' | 'unsupported'> {
  const kind = kindOf(f);
  if (kind === 'text') return { id: ++id, name: f.name, kind, text: await f.text() };
  if (kind === 'image') {
    const bmp = await createImageBitmap(f);
    return { id: ++id, name: f.name, kind, dataUrl: toJpeg(bmp, bmp.width, bmp.height, 1280) };
  }
  return kind;
}
