export type TableItem = { id: number; name: string; kind: 'text'; text: string; /** You dropped or pasted it as text, it is no file */ handed?: boolean } | { id: number; name: string; kind: 'image'; dataUrl: string };

const TEXT = /\.(txt|md|csv|tsv|json|ya?ml|xml|html?|css|[cm]?[jt]sx?|py|java|cs|c|h|cpp|go|rs|rb|php|sql|sh|ps1|log|toml|ini|srt)$/i;
export const MAX_TEXT_BYTES = 400_000;
let id = 0;
/** Text or a link you hand him */
export const noteItem = (name: string, text: string): TableItem => ({ id: ++id, name, kind: 'text', text, handed: true });

export function kindOf(f: { name: string; type: string; size: number }): 'text' | 'image' | 'pdf' | 'too_big' | 'unsupported' {
  if (/^image\/(png|jpeg|webp|gif|bmp)$/.test(f.type)) return f.size > 30_000_000 ? 'too_big' : 'image';
  if (TEXT.test(f.name) || f.type.startsWith('text/')) return f.size > MAX_TEXT_BYTES ? 'too_big' : 'text';
  if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) return f.size > 50_000_000 ? 'too_big' : 'pdf';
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
  if (kind === 'pdf') return readPdf(f);
  return kind;
}

/** Reads the text of a PDF here, on this computer. A scanned one has no text: then he gets a picture of its first page. */
async function readPdf(f: File): Promise<TableItem | 'unsupported'> {
  const [pdf, { default: worker }] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
  pdf.GlobalWorkerOptions.workerSrc = worker;
  const loading = pdf.getDocument({ data: await f.arrayBuffer() }), doc = await loading.promise;
  try {
    let text = '';
    const pages = Math.min(doc.numPages, 80);
    for (let n = 1; n <= pages && text.length < MAX_TEXT_BYTES; n++) {
      const { items } = await (await doc.getPage(n)).getTextContent();
      text += `\n[page ${n}]\n` + items.map((i) => ('str' in i ? i.str + (i.hasEOL ? '\n' : ' ') : '')).join('');
    }
    if (doc.numPages > pages) text += `\n(${doc.numPages - pages} more pages were not read)`;
    if (text.replace(/\[page \d+\]|\s/g, '').length > 20 * Math.min(3, pages)) return { id: ++id, name: f.name, kind: 'text', text: text.trim() };
    const page = await doc.getPage(1), size = page.getViewport({ scale: 1 }), viewport = page.getViewport({ scale: 1280 / Math.max(size.width, size.height) });
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.ceil(viewport.width), height: Math.ceil(viewport.height) });
    await page.render({ canvas, viewport }).promise;
    return { id: ++id, name: `${f.name} (first page)`, kind: 'image', dataUrl: toJpeg(canvas, canvas.width, canvas.height, 1280) };
  } finally { void loading.destroy(); }
}
