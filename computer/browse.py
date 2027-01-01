"""Drives the Firefox you see on the screen by its page and not by its pixels: he reads a numbered list of what is there and acts on a number.
It speaks Marionette, Firefox's own remote control, which listens only inside this computer."""
import json, re, shutil, socket, subprocess, time
from pathlib import Path
from urllib.parse import urlparse

ELEMENT = "element-6066-11e4-a52e-4f735466cecf"

# Lists what can be read and used, top to bottom: the window and four more below it, so he scrolls less. Numbers stay valid until the page changes.
LOOK = r"""
const [max, base, REACH] = arguments, w = window, H = innerHeight, W = innerWidth;
const seen = (e) => { const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > H * REACH || r.right < 0 || r.left > W) return false; return e.checkVisibility ? e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : true; };
const tidy = (t, n = 110) => (t || '').replace(/\s+/g, ' ').trim().slice(0, n);
const label = (e) => tidy(e.getAttribute('aria-label') || (e.labels && e.labels[0] && e.labels[0].innerText) || e.getAttribute('placeholder') || e.innerText || e.title || e.alt || e.name || (e.querySelector && e.querySelector('img[alt]') || {}).alt || '');
const USE = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[contenteditable=true],[role=button],[role=link],[role=tab],[role=menuitem],[role=option],[role=checkbox],[role=radio],[role=switch],[role=combobox],[role=textbox],[onclick]';
// What was there last time, to tell him what is new after a click
const before = w.__known, fresh = []; w.__known = new WeakSet();
w.__buddy = []; const out = [], frames = []; let size = 0, end = 0, skip = null;
const add = (line, node) => { if (line && out[out.length - 1] !== line && size < max) { out.push(line); size += line.length + 1; if (node) end = Math.max(end, node.getBoundingClientRect().bottom); } };
const walk = (node) => {
  if (size >= max || node === skip) return;
  if (node.nodeType === 3) { const t = tidy(node.data, 400); if (t.length > 1 && node.parentElement && seen(node.parentElement)) add(t, node.parentElement); return; }
  if (node.nodeType !== 1 && node.nodeType !== 11) return;
  if (node.nodeType === 1) {
    if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|svg|SVG|HEAD)$/.test(node.tagName) || node.getAttribute('aria-hidden') === 'true') return;
    if (node.matches(USE) && seen(node)) {
      const tag = node.tagName.toLowerCase(), type = node.type || '', n = base + w.__buddy.push(node);
      const kind = tag === 'a' || node.getAttribute('role') === 'link' ? 'link' : tag === 'select' ? 'list' : tag === 'textarea' || node.isContentEditable || /^(text|search|email|url|tel|number|date|time|password|month|datetime-local)$/.test(type) || /^(textbox|combobox)$/.test(node.getAttribute('role') || '') ? 'field' : /^(checkbox|radio)$/.test(type) ? type : 'button';
      let line = `[${n}] ${kind} "${label(node)}"`;
      if (kind === 'field' && type !== 'password' && node.value) line += ` = "${tidy(node.value, 60)}"`;
      if (type === 'password') line += ' (secret: only "signin" can fill it)';
      if (kind === 'list') line += ` = "${tidy((node.selectedOptions[0] || {}).text)}" of: ${tidy([...node.options].map((o) => o.text.trim()).join(' / '), 260)}`;
      if (node.checked) line += ' (on)';
      if (node.disabled) line += ' (off limits now)';
      if (node.getAttribute('aria-expanded')) line += node.getAttribute('aria-expanded') === 'true' ? ' (open)' : ' (closed)';
      if (before && !before.has(node)) fresh.push(out.length);
      add(line, node);
      return;
    }
    if (/^H[1-4]$/.test(node.tagName) && seen(node)) { add('# ' + tidy(node.innerText, 200), node); if (!node.querySelector(USE)) return; }
    // A short paragraph or cell reads better in one piece.
    else if (/^(P|TD|TH|DT|DD|LI|FIGCAPTION|LABEL)$/.test(node.tagName) && !node.querySelector(USE) && seen(node)) { add(tidy(node.innerText, 600), node); return; }
    if (node.tagName === 'IFRAME' || node.tagName === 'FRAME') { const r = node.getBoundingClientRect(); if (seen(node) && r.width >= 80 && r.height >= 30 && frames.length < 6) { add('\u0002' + frames.length, node); frames.push(node); } return; }
  }
  for (const c of (node.shadowRoot || node).childNodes) walk(c);
};
// A window on top of the page comes first: nothing behind it can be used before it is gone.
const front = [...document.querySelectorAll('dialog[open],[aria-modal=true]')].find((d) => { if (!seen(d)) return false; const r = d.getBoundingClientRect(), at = document.elementFromPoint(Math.min(W - 1, Math.max(0, r.left + r.width / 2)), Math.min(H - 1, Math.max(0, r.top + r.height / 2))); return at && d.contains(at); });
if (front) { add('(A window is open on top of the page:)'); walk(front); add('(Behind it, not usable before it is closed:)'); skip = front; }
if (document.body) walk(document.body);
for (const e of document.querySelectorAll(USE)) if (!e.checkVisibility || e.checkVisibility({ visibilityProperty: true })) w.__known.add(e);
if (fresh.length && fresh.length < w.__buddy.length * .6) for (const i of fresh) if (out[i]) out[i] += ' (new)';
const s = SCROLLER, all = s.scrollHeight, y = Math.round(s.scrollTop), high = s.clientHeight;
w.__end = end;
return { url: location.href, title: document.title, lines: out, frames, used: w.__buddy.length, above: y > 20, below: all - y - Math.max(high, Math.min(end, H * REACH)) > 60, cut: size >= max };
"""

# Some pages scroll inside a box of their own instead of the window.
SCROLLER = "(() => { const d = document.scrollingElement || document.documentElement; if (d.scrollHeight > innerHeight + 40) return d; let best = d, size = 0; for (const e of document.querySelectorAll('main,div,section,article,ul')) { if (e.scrollHeight < e.clientHeight + 40 || e.clientHeight < innerHeight * .3) continue; const o = getComputedStyle(e).overflowY; if (!/auto|scroll|overlay/.test(o)) continue; const r = e.getBoundingClientRect(), a = r.width * r.height; if (a > size) { size = a; best = e; } } return best; })()"
LOOK = LOOK.replace("SCROLLER", SCROLLER)
# Goes to the next place with these words, whatever the accents and capitals.
SEEK = r"""
const flat = (t) => t.normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').toLowerCase(), want = flat(arguments[0]).trim();
const hits = [], roots = [document.body]; for (const e of document.querySelectorAll('*')) if (e.shadowRoot) roots.push(e.shadowRoot);
for (const root of roots) { const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); for (let t = walk.nextNode(); t; t = walk.nextNode()) { const p = t.parentElement; if (p && !/^(SCRIPT|STYLE|NOSCRIPT)$/.test(p.tagName) && flat(t.data).includes(want) && p.getClientRects().length) hits.push(p); } }
if (!hits.length) for (const e of document.querySelectorAll('p,li,td,th,h1,h2,h3,h4,a,button,label,span,div')) if (e.childElementCount < 6 && (e.innerText || '').length < 400 && flat(e.innerText || '').includes(want)) { hits.push(e); break; }
if (!hits.length) return 0;
const same = window.__want === want; window.__want = want; window.__hit = same ? (window.__hit + 1) % hits.length : 0;
hits[window.__hit].scrollIntoView({ block: 'start', behavior: 'instant' });
(SCROLLER).scrollBy({ top: -innerHeight * .15, behavior: 'instant' });
return [window.__hit + 1, hits.length];
""".replace("SCROLLER", SCROLLER)

# Refuses cookies when a banner offers it. Never accepts, and touches nothing that is not about cookies.
REFUSE = r"""
const words = /^(tout refuser|refuser( tout| les cookies| tous les cookies)?|je refuse|continuer sans accepter.*|reject( all)?( cookies)?|decline( all)?( cookies)?|refuse( all)?|deny( all)?|only (necessary|essential)( cookies)?|(use )?necessary( cookies)? only|essential cookies only|cookies nécessaires uniquement)[ →>.]*$/i;
const roots = [document]; for (const e of document.querySelectorAll('*')) if (e.shadowRoot) roots.push(e.shadowRoot);
for (const root of roots) for (const b of root.querySelectorAll('button,a,[role=button],input[type=button],input[type=submit],span[onclick],div[onclick]')) {
  if (!words.test((b.innerText || b.value || '').replace(/\s+/g, ' ').trim()) || !b.getClientRects().length) continue;
  let box = b; for (let i = 0; i < 8 && box; i++) { if (/cookie|consent|traceur|vie priv|privacy/i.test(box.innerText || '')) { b.click(); return true; } box = box.parentElement || (box.getRootNode() || {}).host; }
}
return false;
"""
WHERE = "const e = (window.__buddy || [])[arguments[0] - 1]; if (!e || !e.isConnected) return null; e.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = e.getBoundingClientRect(); return { e, type: e.type || '', tag: e.tagName, x: (mozInnerScreenX + r.left + r.width / 2), y: (mozInnerScreenY + r.top + r.height / 2) };"


# Directly, not inside "alwaysMatch": Firefox ignores them there without a word.
# "eager": Firefox itself waits until the new page is there. With "none" he would read the page before it, think nothing happened and try again.
SETTINGS = {"pageLoadStrategy": "eager", "unhandledPromptBehavior": "ignore", "timeouts": {"script": 8000, "pageLoad": 22000, "implicit": 0}}


def popup(problem):
    return "dialog" in str(problem).lower() or "alert" in str(problem).lower()


class Browser:
    def __init__(self, command, port=2828):
        self.command, self.port, self.socket, self.count, self.windows = command, port, None, 0, []
        # Which numbers stand in which frame, and the page as he read it last
        self.frames, self.last = [], ""

    # --- the wire: "length:json"
    def receive(self):
        size = b""
        while not size.endswith(b":"):
            c = self.socket.recv(1)
            if not c:
                raise OSError("closed")
            size += c
        left, parts = int(size[:-1]), []
        while left:
            part = self.socket.recv(min(left, 65536))
            if not part:
                raise OSError("closed")
            parts.append(part)
            left -= len(part)
        return json.loads(b"".join(parts))

    def ask(self, name, **options):
        self.count += 1
        data = json.dumps([0, self.count, name, options]).encode()
        self.socket.sendall(str(len(data)).encode() + b":" + data)
        while True:
            answer = self.receive()
            if isinstance(answer, list) and answer[0] == 1 and answer[1] == self.count:
                break
        if answer[2]:
            raise ValueError(f"{answer[2].get('error')}: {str(answer[2].get('message', ''))[:160]}")
        return answer[3]

    def connect(self):
        if self.socket:
            try:
                self.windows = self.ask("WebDriver:GetWindowHandles")
                return
            except (OSError, ValueError):
                self.drop()
        # The first start can take half a minute on a busy computer. Starting it again meanwhile would only open more windows.
        end, started = time.time() + 75, 0
        while time.time() < end:
            try:
                self.socket = socket.create_connection(("127.0.0.1", self.port), timeout=5)
                self.receive()
                self.ask("WebDriver:NewSession", **SETTINGS)
                self.socket.settimeout(40)
                self.windows = self.ask("WebDriver:GetWindowHandles")
                return
            except (OSError, ValueError):
                self.drop()
                if not self.running() and time.time() - started > 5:
                    self.launch()
                    started = time.time()
                time.sleep(.25)
        raise ValueError("the browser does not start")

    def running(self):
        return subprocess.run(["pgrep", "-f", str(Path.home() / ".mozilla" / "buddy")], capture_output=True).returncode == 0

    def launch(self, *more):
        subprocess.Popen([*self.command, *more], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)

    def wipe(self):
        """Signs out everywhere: everything websites left behind goes, such as cookies and history. His files stay."""
        self.drop()
        home = Path.home()
        profile, gone = home / ".mozilla" / "buddy", [home / ".mozilla" / "buddy", home / ".cache" / "mozilla"]
        running = self.running
        for signal, tries in (("-TERM", 20), ("-KILL", 20)):
            if running():
                subprocess.run(["pkill", signal, "-f", str(profile)], capture_output=True)
            for _ in range(tries):
                if not running():
                    break
                time.sleep(.25)
        # Its helpers may write for a moment longer.
        for _ in range(12):
            for folder in gone:
                shutil.rmtree(folder, ignore_errors=True)
            time.sleep(.25)
            if not running() and not any(folder.exists() for folder in gone):
                return
        raise OSError("still there")

    def drop(self):
        if self.socket:
            self.socket.close()
        self.socket = None

    def run(self, script, *values):
        return self.ask("WebDriver:ExecuteScript", script=script, args=list(values), newSandbox=False, sandbox=None)["value"]

    def newest(self):
        """A click can open a new tab: follow it there."""
        now = self.ask("WebDriver:GetWindowHandles")
        fresh = [w for w in now if w not in self.windows]
        if fresh or not self.windows:
            self.windows = now
            self.show((fresh or now)[-1])
        else:
            try:
                self.ask("WebDriver:GetCurrentURL")
            except ValueError as e:
                if popup(e):
                    return
                self.windows = now
                self.show(now[-1])
        self.windows = now

    def show(self, handle):
        """Goes to a tab and brings it to the front. A window of Firefox itself, such as its terms, can prevent that: then he says so instead of waiting for it."""
        self.ask("WebDriver:SwitchToWindow", handle=handle, focus=False)
        try:
            if self.run("return document.visibilityState") == "visible":
                return
        except ValueError:
            pass
        self.socket.settimeout(5)
        try:
            self.ask("WebDriver:SwitchToWindow", handle=handle, focus=True)
            self.socket.settimeout(40)
        except OSError:
            self.drop()
            raise ValueError("a window of the browser itself is in the way, so its tabs cannot be changed. Use \"look\" to see it. If it asks to agree to something, ask your colleague to take control")

    def settle(self, limit=6.0):
        """Waits until the page has something to show and stops changing. Usually much less than a second."""
        end, last, calm = time.time() + limit, None, 0
        while time.time() < end:
            try:
                state = self.run("return [document.readyState, location.href, document.body ? document.body.innerText.length : 0, document.querySelectorAll('*').length]")
            except ValueError as e:
                if popup(e):
                    return
                state = None
            # Many sites first send an empty page and fill it afterwards.
            empty = bool(state) and state[2] < 3 and time.time() < end - limit / 3
            calm = calm + 1 if state and not empty and state == last and state[0] != "loading" and state[1] != "about:blank" else 0
            if calm >= (1 if state and state[0] == "complete" else 4):
                return
            last = state
            time.sleep(.15)

    def top(self):
        self.ask("WebDriver:SwitchToFrame", element=None, id=None, focus=False)

    def enter(self, frame):
        self.top()
        if frame:
            self.ask("WebDriver:SwitchToFrame", element=frame, focus=False)

    def read(self):
        """The page with its frames, which may come from other websites, such as a sign-in or a payment."""
        self.top()
        p, self.frames = self.run(LOOK, 9000, 0, 5), []
        used = p["used"]
        for i, e in enumerate(p["frames"]):
            mark, lines = f"\u0002{i}", []
            try:
                frame = next(iter(e.values()))
                self.enter(frame)
                f = self.run(LOOK, 2600, used, 3)
                if f["lines"]:
                    self.frames.append((used, used + f["used"], frame))
                    used += f["used"]
                    lines = [f"(In a frame of {urlparse(f['url']).hostname or 'this page'}:)", *[l for l in f["lines"] if not l.startswith("\u0002")], "(End of the frame)"]
            except (ValueError, StopIteration):
                pass
            finally:
                self.top()
            at = p["lines"].index(mark)
            p["lines"][at:at + 1] = lines
        return p

    def tabs(self):
        if len(self.windows) < 2:
            return []
        here, names = self.ask("WebDriver:GetWindowHandle")["value"], []
        for i, w in enumerate(self.windows[:8]):
            self.ask("WebDriver:SwitchToWindow", handle=w, focus=False)
            names.append(f"{i + 1}: {str(self.ask('WebDriver:GetTitle')['value'])[:50]}{' (this one)' if w == here else ''}")
        self.ask("WebDriver:SwitchToWindow", handle=here, focus=False)
        return ["TABS " + " | ".join(names)]

    def look(self, refuse=False, acted=False):
        """acted: he has just done something, so it matters whether the page changed."""
        before = self.last
        text = self.text(refuse)
        # Many pages need a moment to answer a click.
        end = time.time() + 2.4
        plain = lambda t: t.replace(" (new)", "")
        while acted and plain(text) == plain(before) and time.time() < end:
            time.sleep(.3)
            text = self.text(False)
        self.last = text
        return ("(Nothing on the page changed after that.)\n" if acted and plain(text) == plain(before) else "") + text

    def text(self, refuse):
        self.newest()
        self.settle()
        if refuse:
            for _ in range(3):
                try:
                    if self.run(REFUSE):
                        self.settle(3)
                        break
                except ValueError:
                    break
                time.sleep(.2)
        for attempt in range(2):
            try:
                p = self.read()
                break
            except ValueError as e:
                if popup(e):
                    try:
                        text = self.ask("WebDriver:GetAlertText")["value"]
                    except ValueError:
                        text = ""
                    return f'The page asks in a window of its own: "{str(text)[:300]}". Answer with the key Return for yes or Escape for no.'
                if attempt:
                    raise
                self.settle()
        more = (["(more above)"] if p["above"] else []) + p["lines"] + (["(more below: \"down\")"] if p["below"] or p["cut"] else [])
        return "\n".join([f"PAGE {p['title'][:120]} | {p['url'][:200]}", *self.tabs(), *more])

    # --- what he can do
    def go(self, url):
        self.connect()
        self.newest()
        try:
            # A question that is still open would block every other page. This answers no.
            self.ask("WebDriver:DismissAlert")
        except ValueError:
            pass
        before = self.ask("WebDriver:GetCurrentURL")["value"].split("#")[0]
        try:
            self.ask("WebDriver:Navigate", url=url)
        except ValueError as e:
            # A slow page may still be good enough to read.
            if "timeout" not in str(e).lower() and "timed out" not in str(e).lower():
                raise ValueError("this page does not open: " + str(e))
            if self.ask("WebDriver:GetCurrentURL")["value"].split("#")[0] == before:
                raise ValueError("this website has not answered for 22 seconds: try it once more, then tell your colleague")
        return self.look(refuse=True)

    def find(self, number):
        self.connect()
        self.newest()
        gone = ValueError("that number is not on the page any more: use \"see\" to read it again")
        base, _, frame = next((f for f in self.frames if f[0] < int(number) <= f[1]), (0, 0, None))
        try:
            self.enter(frame)
            found = self.run(WHERE, int(number) - base)
        except ValueError as e:
            if popup(e):
                raise
            raise gone
        if not found:
            raise gone
        # Its number inside the frame it stands in. The browser stays in that frame until the page is read again.
        return {**found, "local": int(number) - base}

    def tap(self, number, more=False):
        found = self.find(number)
        try:
            self.ask("WebDriver:ElementClick", id=found["e"][ELEMENT])
        except ValueError as e:
            if "timeout" in str(e).lower() or "timed out" in str(e).lower():
                return self.look(acted=True), found
            if "intercepted" not in str(e) and "interactable" not in str(e):
                raise
            self.run("window.__buddy[arguments[0] - 1].click()", found["local"])
        time.sleep(.12)
        return ("" if more else self.look(refuse=True, acted=True)), found

    def fill(self, number, text, enter=False, more=False):
        found = self.find(number)
        if found["type"] == "password":
            raise ValueError('a password is for your colleague: use "signin"')
        ident = found["e"][ELEMENT]
        if found["tag"] == "SELECT":
            if not self.run("const s = window.__buddy[arguments[0] - 1], t = arguments[1].toLowerCase(), o = [...s.options].find((o) => o.text.trim().toLowerCase() === t) || [...s.options].find((o) => o.text.toLowerCase().includes(t)); if (!o) return false; s.value = o.value; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); return true;", found["local"], text):
                raise ValueError("that choice is not in the list")
        else:
            try:
                self.ask("WebDriver:ElementClear", id=ident)
            except ValueError:
                pass
            # Only real characters: codes for special keys would do more than writing.
            clean = re.sub(r"[\ue000-\uf8ff]", "", text)[:4000]
            # A plain Enter would send the message in many programs. With Shift it is only a new line.
            clean = re.sub(r"\r?\n|\r", " " if found["tag"] == "INPUT" else "\ue008\ue007\ue008", clean)
            self.ask("WebDriver:ElementSendKeys", id=ident, text=clean + ("\ue007" if enter else ""))
        time.sleep(.25 if enter else .05)
        # In a series, the numbers he planned with must stay as they were.
        return ("" if more else self.look(refuse=enter, acted=True)), found

    def scroll(self, way):
        self.connect()
        self.newest()
        self.top()
        # He has read further than the window shows, so the next part begins where that ended.
        self.run("const s = " + SCROLLER + "; s.scrollBy({ top: arguments[0] < 0 ? -innerHeight * 2 : Math.max(innerHeight * .85, (window.__end || 0) - innerHeight * .12), behavior: 'instant' })", -1 if way == "up" else 1)
        return self.look(acted=True)

    def seek(self, words):
        self.connect()
        self.newest()
        self.top()
        hit = self.run(SEEK, str(words)[:200])
        if not hit:
            raise ValueError("these words are not on this page")
        return f"(Found, {hit[0]} of {hit[1]}. It is near the top here. The same again goes to the next one.)\n" + self.look()

    def tab(self, number):
        self.connect()
        if not 1 <= int(number) <= len(self.windows):
            raise ValueError("there is no such tab")
        self.show(self.windows[int(number) - 1])
        return self.look()

    def back(self):
        self.connect()
        self.top()
        self.run("history.back()")
        time.sleep(.2)
        return self.look(refuse=True)

    def see(self):
        self.connect()
        return self.look()
