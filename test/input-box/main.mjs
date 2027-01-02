// Measures the real height of the input box in a hidden Electron window.
// The page links the app's own src/style.css and puts the textarea in the
// same surrounding elements as index.html: body > footer > form#form.
// Prints one line, INPUT-BOX followed by JSON, for test/input-box.test.ts.
import { app, BrowserWindow } from 'electron';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = join(import.meta.dirname, '..', '..');
const dir = mkdtempSync(join(tmpdir(), 'jarjarblink-input-box-'));
const page = join(dir, 'page.html');
writeFileSync(page, `<!doctype html>
<html><head><meta charset="utf-8">
<link rel="stylesheet" href="${pathToFileURL(join(root, 'src', 'style.css'))}">
</head><body>
<header></header>
<main></main>
<footer>
  <form id="form">
    <button id="add" type="button" title="Give him a file" aria-label="Give him a file"></button>
    <textarea id="text" rows="1" autocomplete="off" aria-label="Message" placeholder="Say something"></textarea>
    <button id="send" class="main" title="Send">Send</button>
  </form>
</footer>
</body></html>`);

const measure = `(async () => {
  const box = document.getElementById('text');
  async function at(lines) {
    box.value = lines === 0 ? '' : Array.from({ length: lines }, (_, i) => 'line ' + (i + 1)).join('\\n');
    box.dispatchEvent(new Event('input', { bubbles: true }));
    void box.offsetHeight; // force the layout the height is read from
    await new Promise((resolve) => setTimeout(resolve, 30));
    return {
      height: box.getBoundingClientRect().height,
      maxHeight: parseFloat(getComputedStyle(box).maxHeight),
      scrollHeight: box.scrollHeight,
      clientHeight: box.clientHeight,
    };
  }
  const one = await at(1), three = await at(3), six = await at(6), twenty = await at(20);
  box.scrollTop = box.scrollHeight;
  void box.offsetHeight;
  const scrolled = box.scrollTop;
  const cleared = await at(0);
  return { one, three, six, twenty, scrolled, cleared };
})()`;

app.disableHardwareAcceleration();
setTimeout(() => { console.error('input box measurement timed out'); app.exit(2); }, 30_000).unref();

// No top-level await here: Electron emits 'ready' only once the main
// script has finished evaluating, so awaiting it would deadlock.
app.whenReady().then(async () => {
  const window = new BrowserWindow({
    show: false, width: 1000, height: 800,
    webPreferences: { nodeIntegration: false, contextIsolation: true, backgroundThrottling: false },
  });
  window.setSize(1000, 800); // headless ozone starts windows at 1x1, whatever was asked
  await window.loadFile(page);
  const result = await window.webContents.executeJavaScript(measure);
  console.log(`INPUT-BOX ${JSON.stringify(result)}`);
  app.exit(0);
}).catch((error) => {
  console.error(error);
  app.exit(1);
}).finally(() => rmSync(dir, { recursive: true, force: true }));
