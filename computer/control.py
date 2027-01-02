"""Runs inside Buddy's computer. Takes pictures of the screen, moves the mouse, types, and holds the shared folder.
Every request needs the token that was made when this computer started."""
import csv, ctypes, datetime, hmac, http.client, io, ipaddress, json, os, re, shutil, socket, subprocess, tempfile, threading, time, urllib.error, urllib.request
from html.parser import HTMLParser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote, unquote, urlencode, urljoin, urlparse

import openpyxl
import openpyxl.styles

from browse import Browser
from guard import Guard

TOKEN = os.environ.pop("BUDDY_TOKEN")
SHARED = Path.home() / "Shared"
WIDTH, HEIGHT = 1280, 800
LIMIT = 50_000_000
APPS = {
    "browser": ["/opt/buddy/browser"],
    "files": ["pcmanfm", str(SHARED)],
    "editor": ["mousepad"],
    "sheet": ["soffice", "--norestore", "--nologo", "--calc"],
    "document": ["soffice", "--norestore", "--nologo", "--writer"],
    "slides": ["soffice", "--norestore", "--nologo", "--impress"],
}
browser = Browser(APPS["browser"])
guard = Guard(browser)
# While a password is in the page, nobody takes a picture and nothing else happens.
private = threading.RLock()
KEYS = re.compile(r"^[A-Za-z0-9_]+(\+[A-Za-z0-9_]+){0,3}$")


def x(*args):
    subprocess.run(["xdotool", *map(str, args)], check=True, timeout=20)


def point(a):
    """Positions are thousandths of the screen, so they don't depend on its size."""
    return (round(max(0, min(1000, float(a["x"]))) * (WIDTH - 1) / 1000), round(max(0, min(1000, float(a["y"]))) * (HEIGHT - 1) / 1000))


def move(a):
    # Without "--sync": when the mouse is already there, that waits 15 seconds for nothing.
    x("mousemove", *point(a))
    time.sleep(.04)


def shared(name):
    clean = Path(name).name
    # A .desktop file is a program: opening it would run whatever it says.
    if not clean or clean.startswith(".") or clean.lower().endswith(".desktop"):
        raise ValueError("bad name")
    return SHARED / clean


def existing(name):
    file = shared(name)
    if file.is_symlink() or not file.is_file():
        raise ValueError("no such file in the Shared folder")
    return file


def office(file, kind, folder, *more):
    """LibreOffice without a window. It has its own profile, so it also works while he has a document open."""
    done = subprocess.run(["soffice", "-env:UserInstallation=file:///tmp/office", "--headless", *more, "--convert-to", kind, "--outdir", str(folder), str(file)], capture_output=True, timeout=100)
    made = Path(folder) / f"{file.stem}.{kind.split(':')[0]}"
    if not made.is_file():
        raise ValueError("this file could not be converted: " + done.stderr.decode("utf-8", "replace")[-200:])
    return made


MADE = set()
# A page may use pictures of its own folder and of the web. It may not put other files of this computer in the PDF, such as what his browser keeps.
PAPER = """
import sys, pathlib, urllib.request
page, out, shared = sys.argv[1:]
own = pathlib.Path(shared).resolve()
# Here every file passes, whichever part of the page asks for it: pictures, styles and attachments.
real = urllib.request.FileHandler.file_open
def file_open(self, asked):
    if own not in pathlib.Path(urllib.request.url2pathname(asked.selector)).resolve().parents:
        raise urllib.request.URLError("outside the Shared folder")
    return real(self, asked)
urllib.request.FileHandler.file_open = file_open
import weasyprint
weasyprint.HTML(filename=page).write_pdf(out)
"""


def make(file, kind):
    """Turns a page into a PDF or Word file, a table into an Excel file, and an office file into a PDF."""
    source, target = file.suffix.lower(), file.with_suffix("." + kind)
    if target.exists() and target.name not in MADE:
        raise ValueError(f"{target.name} is already there: rename your source, so nothing gets replaced")
    with tempfile.TemporaryDirectory() as folder:
        if kind == "pdf" and source in (".html", ".htm"):
            out = Path(folder) / target.name
            done = subprocess.run(["python3", "-I", "-c", PAPER, str(file), str(out), str(SHARED)], capture_output=True, timeout=90)
            if done.returncode:
                raise ValueError("the PDF could not be made: " + done.stderr.decode("utf-8", "replace")[-200:])
        elif kind == "pdf" and source in OFFICE:
            out = office(file, "pdf", folder)
        elif kind == "docx" and source in (".html", ".htm"):
            # Through its own format first: straight from HTML, Word files lose their page setup.
            out = office(office(file, "odt:writer8", folder, "--infilter=HTML (StarWriter)"), "docx", folder)
        elif kind == "xlsx" and source == ".csv":
            out = office(table(file, Path(folder) / "in" / target.name), "xlsx", folder)
        else:
            raise ValueError("possible: html to pdf or docx, csv to xlsx, and any office file to pdf")
        shutil.copyfile(out, target)
    MADE.add(target.name)


def table(file, out):
    """An Excel file with real numbers and working formulas"""
    text = file.read_text("utf-8-sig")
    first = text.split("\n", 1)[0]
    book = openpyxl.Workbook()
    sheet = book.active
    sheet.title = re.sub(r"[\\\[\]:*?/]", " ", file.stem)[:31] or "Sheet1"
    for row in csv.reader(io.StringIO(text), delimiter=";" if first.count(";") > first.count(",") else ","):
        sheet.append([number(v) for v in row])
    for cell in sheet[1]:
        cell.font = openpyxl.styles.Font(bold=True)
    sheet.freeze_panes = "A2"
    for column in sheet.columns:
        sheet.column_dimensions[column[0].column_letter].width = min(50, max(9, 2 + max(len(str(c.value or "")) if not str(c.value).startswith("=") else 0 for c in column)))
    out.parent.mkdir()
    book.save(out)
    return out


def number(v):
    # 007 or a phone number must stay as they are.
    return float(v) if re.fullmatch(r"-?(0|[1-9]\d{0,14})\.\d+", v) else int(v) if re.fullmatch(r"-?(0|[1-9]\d{0,14})", v) else v


OFFICE = {".docx", ".doc", ".odt", ".rtf", ".xlsx", ".xls", ".xlsm", ".ods", ".pptx", ".ppt", ".odp"}


def public(url):
    """Only real websites: nothing on this computer or on the network at home."""
    parts = urlparse(str(url))
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise ValueError("bad address")
    try:
        found = socket.getaddrinfo(parts.hostname, parts.port or 443, proto=socket.IPPROTO_TCP)
    except OSError:
        raise ValueError("this website does not exist or does not answer")
    if any(not ipaddress.ip_address(f[4][0]).is_global for f in found):
        raise ValueError("this address is not a public website")
    return parts.geturl()


class Careful(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, url):
        return super().redirect_request(req, fp, code, msg, headers, public(url))


def fetch(url):
    request = urllib.request.Request(quote(public(url), safe="%/:=&?~#+!$,;'@()*[]"), headers={"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) Buddy/1.0", "Accept": "text/html,application/json,text/*", "Accept-Language": "fr,en;q=0.8"})
    try:
        with urllib.request.build_opener(Careful).open(request, timeout=20) as r:
            kind, data = r.headers.get_content_type(), r.read(3_000_000)
            return kind, data.decode(r.headers.get_content_charset() or "utf-8", "replace")
    except urllib.error.HTTPError as e:
        raise ValueError(f"the website answered {e.code}: open it in the browser instead")
    except (urllib.error.URLError, TimeoutError, http.client.HTTPException) as e:
        raise ValueError(f"the website does not answer: {e}")


class Words(HTMLParser):
    """The words of a page, without its menus, scripts and pictures"""
    SKIP = {"script", "style", "noscript", "svg", "nav", "footer", "form", "iframe", "template", "head"}
    LINES = {"p", "div", "li", "tr", "br", "h1", "h2", "h3", "h4", "section", "article", "table", "dt", "dd"}

    def __init__(self, base):
        super().__init__()
        self.base, self.out, self.links, self.skip, self.link = base, [], [], [], None

    def handle_starttag(self, tag, attrs):
        if tag in self.SKIP:
            self.skip.append(tag)
        elif tag in self.LINES:
            self.out.append("\n")
        elif tag in ("td", "th"):
            self.out.append(" | ")
        elif tag == "a" and not self.skip:
            self.link = (dict(attrs).get("href") or "", len(self.out))

    def handle_endtag(self, tag):
        if tag in self.skip:
            while self.skip and self.skip.pop() != tag:
                pass
        elif tag == "a" and self.link:
            words = " ".join("".join(self.out[self.link[1]:]).split())
            href = urljoin(self.base, self.link[0])
            if len(words) > 3 and href.startswith("http"):
                self.links.append(f"{words[:80]}: {href[:200]}")
            self.link = None

    def handle_data(self, data):
        if not self.skip:
            self.out.append(data)


def page(url):
    kind, text = fetch(url)
    if kind != "text/html":
        return text[:9000]
    words = Words(str(url))
    words.feed(text)
    body = re.sub(r"\n\s*\n+", "\n", re.sub(r"[ \t\xa0]+", " ", "".join(words.out))).strip()
    if len(body) < 200:
        return body + "\n(almost no text: this page needs the browser)"
    links = "\n".join(dict.fromkeys(words.links))
    return f"{body[:9000]}{' (cut here)' if len(body) > 9000 else ''}\n\nLinks on this page:\n{links[:2500]}"


SKY = {0: "clear", 1: "mostly clear", 2: "partly cloudy", 3: "overcast", 45: "fog", 48: "freezing fog", 51: "light drizzle", 53: "drizzle", 55: "heavy drizzle", 56: "freezing drizzle", 57: "freezing drizzle",
       61: "light rain", 63: "rain", 65: "heavy rain", 66: "freezing rain", 67: "freezing rain", 71: "light snow", 73: "snow", 75: "heavy snow", 77: "snow grains",
       80: "light showers", 81: "showers", 82: "violent showers", 85: "snow showers", 86: "heavy snow showers", 95: "thunderstorm", 96: "thunderstorm with hail", 99: "thunderstorm with hail"}


def weather(place):
    """Seven days for any town, from Open-Meteo"""
    found = json.loads(fetch("https://geocoding-api.open-meteo.com/v1/search?" + urlencode({"name": place, "count": 1}))[1]).get("results")
    if not found:
        raise ValueError("no town with that name")
    town = found[0]
    data = json.loads(fetch("https://api.open-meteo.com/v1/forecast?" + urlencode({
        "latitude": town["latitude"], "longitude": town["longitude"], "timezone": "auto", "forecast_days": 7,
        "current": "temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code",
        "daily": "weather_code,temperature_2m_min,temperature_2m_max,precipitation_probability_max,precipitation_sum,wind_speed_10m_max"}))[1])
    now, days = data["current"], data["daily"]
    out = [f"Weather for {town['name']}, {town.get('admin1', '')}, {town.get('country', '')}. Source to mention: Open-Meteo.com",
           f"Now ({now['time']}): {SKY.get(now['weather_code'], '?')}, {now['temperature_2m']} °C, feels like {now['apparent_temperature']} °C, wind {now['wind_speed_10m']} km/h, humidity {now['relative_humidity_2m']} %"]
    for i, day in enumerate(days["time"]):
        out.append(f"{datetime.date.fromisoformat(day):%A} {day}: {SKY.get(days['weather_code'][i], '?')}, {days['temperature_2m_min'][i]} to {days['temperature_2m_max'][i]} °C, rain {days['precipitation_probability_max'][i]} % ({days['precipitation_sum'][i]} mm), wind up to {days['wind_speed_10m_max'][i]} km/h")
    return "\n".join(out)


def read(file):
    kind = file.suffix.lower()
    with tempfile.TemporaryDirectory() as folder:
        if kind in (".xlsx", ".xls", ".xlsm", ".ods"):
            text = cells(file) if kind in (".xlsx", ".xlsm") else None
            # Some programs save formulas without their results: then they are calculated here.
            if text is None or "None (=" in text:
                text = cells(office(file, "xlsx", folder))
            return text[:12000]
        if kind in OFFICE or kind == ".pdf":
            pdf = file if kind == ".pdf" else office(file, "pdf", folder)
            text = subprocess.run(["pdftotext", "-layout", "-l", "30", str(pdf), "-"], check=True, capture_output=True, timeout=30).stdout
            return text.decode("utf-8", "replace")[:12000] if text.strip() else "(no text in it: open it to see it)"
    data = file.read_bytes()[:20_000]
    if b"\0" in data:
        raise ValueError("not a text file: open it in a program instead")
    return data.decode("utf-8", "replace")[:6000]


def cells(file):
    """Every sheet as text. Formulas are shown next to their result."""
    formulas, values = openpyxl.load_workbook(file), openpyxl.load_workbook(file, data_only=True)
    out = []
    for sheet in formulas.worksheets:
        out.append(f"[sheet {sheet.title}: {sheet.max_row} rows, {sheet.max_column} columns]")
        for row in sheet.iter_rows(max_row=min(sheet.max_row, 200), max_col=min(sheet.max_column, 30)):
            line = [f"{values[sheet.title][c.coordinate].value} ({c.value})" if isinstance(c.value, str) and c.value.startswith("=") else "" if c.value is None else str(c.value) for c in row]
            if any(line):
                out.append(f"{row[0].row}: " + " | ".join(line))
    return "\n".join(out)


def act(a):
    kind = a["action"]
    if kind in ("click", "double_click", "drag"):
        move(a)
    gate = guard.check(a, point({"x": a["to_x"], "y": a["to_y"]} if kind == "drag" else a) if "x" in a and "y" in a else None)
    if gate and a.get("allowed") != gate["id"]:
        return {"gate": gate}
    if kind in ("go", "tap", "fill", "down", "up", "find", "tab", "back", "see", "signin") or kind == "open":
        tuck()
    if kind == "signin":
        return {"signin": guard.form()}
    if kind in ("click", "double_click", "right_click"):
        move(a)
        x("click", "--repeat", 2 if kind == "double_click" else 1, "--delay", 90, 3 if kind == "right_click" else 1)
    elif kind == "move":
        move(a)
    elif kind == "drag":
        move(a)
        x("mousedown", 1)
        move({"x": a["to_x"], "y": a["to_y"]})
        x("mouseup", 1)
    elif kind == "scroll":
        if "x" in a and "y" in a:
            move(a)
        x("click", "--repeat", max(1, min(20, int(a.get("amount", 5)))), "--delay", 20, 4 if a.get("direction") == "up" else 5)
    elif kind == "type":
        x("type", "--delay", 12, "--", str(a["text"])[:4000])
    elif kind == "key":
        keys = str(a["keys"])
        if not KEYS.match(keys):
            raise ValueError("bad keys")
        x("key", "--", keys)
    elif kind == "open" and a["app"] == "browser" and (a.get("file") or a.get("url")) or kind == "go":
        if a.get("file"):
            return browser.go(existing(a["file"]).as_uri())
        if urlparse(str(a["url"])).scheme not in ("http", "https"):
            raise ValueError("bad address")
        return browser.go(str(a["url"]))
    elif kind in ("tap", "fill"):
        text, spot = browser.tap(a["on"], a.get("more") is True) if kind == "tap" else browser.fill(a["on"], str(a["text"]), a.get("enter") is True, a.get("more") is True)
        return {"text": text or None, "x": round(spot["x"] / WIDTH * 1000), "y": round(spot["y"] / HEIGHT * 1000)}
    elif kind in ("down", "up"):
        return browser.scroll(kind)
    elif kind == "find":
        return browser.seek(a["text"])
    elif kind == "tab":
        return browser.tab(a["on"])
    elif kind == "back":
        return browser.back()
    elif kind == "see":
        return browser.see()
    elif kind == "open" and a["app"] == "browser":
        # The one he has, not one more window
        return browser.see()
    elif kind == "open":
        command = list(APPS[a["app"]])
        if a.get("file"):
            file = existing(a["file"])
            command.append(str(file))
        subprocess.Popen(command, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        time.sleep(1.5)
    elif kind == "save":
        file = shared(a["file"])
        # The mark at the start makes every program read accents and signs correctly in a web page.
        file.write_text(str(a["text"])[:200_000], encoding="utf-8-sig" if file.suffix.lower() in (".html", ".htm") else "utf-8")
    elif kind == "make":
        make(existing(a["file"]), str(a["as"]).lower())
    elif kind == "read":
        return read(existing(a["file"]))
    elif kind == "page":
        return page(a["url"])
    elif kind == "weather":
        return weather(str(a["place"])[:100])
    else:
        raise ValueError("unknown action")
    return None


def held():
    """The addresses of what the mouse is dragging on this screen right now. Programs offer them to whoever asks during a drag."""
    x, ulong, ptr = ctypes.CDLL("libX11.so.6"), ctypes.c_ulong, ctypes.c_void_p
    x.XOpenDisplay.restype = ptr
    for name in ("XInternAtom", "XGetSelectionOwner", "XDefaultRootWindow", "XCreateSimpleWindow"):
        getattr(x, name).restype = ulong
    # An error must not end this service.
    quiet = ctypes.CFUNCTYPE(ctypes.c_int, ptr, ptr)(lambda *_: 0)
    x.XSetErrorHandler.restype = ptr
    x.XSetErrorHandler(quiet)
    held.keep = quiet
    d = x.XOpenDisplay(None)
    if not d:
        return []
    d = ptr(d)
    try:
        root, atom = ulong(x.XDefaultRootWindow(d)), lambda n: ulong(x.XInternAtom(d, n.encode(), 0))
        a, b, mask, at = ulong(), ulong(), ctypes.c_uint(), [ctypes.c_int() for _ in range(4)]
        x.XQueryPointer(d, root, ctypes.byref(a), ctypes.byref(b), *map(ctypes.byref, at), ctypes.byref(mask))
        drag, kind, place = atom("XdndSelection"), atom("text/uri-list"), atom("JAR_HELD")
        if not mask.value & 256 or not x.XGetSelectionOwner(d, drag):
            return []
        me = ulong(x.XCreateSimpleWindow(d, root, 0, 0, 1, 1, 0, ulong(0), ulong(0)))
        x.XConvertSelection(d, drag, kind, place, me, ulong(0))
        x.XFlush(d)
        event = (ctypes.c_long * 24)()
        for _ in range(50):
            if x.XCheckTypedWindowEvent(d, me, 31, event):
                break
            time.sleep(.02)
        else:
            return []
        real, size, count, rest, data = ulong(), ctypes.c_int(), ulong(), ulong(), ctypes.POINTER(ctypes.c_char)()
        x.XGetWindowProperty(d, me, place, ctypes.c_long(0), ctypes.c_long(16384), 1, ulong(0), ctypes.byref(real), ctypes.byref(size), ctypes.byref(count), ctypes.byref(rest), ctypes.byref(data))
        text = ctypes.string_at(data, count.value).decode("utf-8", "replace") if data and size.value == 8 else ""
        if data:
            x.XFree(data)
        return [line for line in text.splitlines() if line.startswith("file://")]
    finally:
        x.XCloseDisplay(d)


def liftable(address, home=Path.home()):
    """Only his ordinary files may leave with your mouse: nothing hidden, such as where his browser keeps your sign-ins."""
    try:
        path, home = Path(unquote(urlparse(address).path)).resolve(), home.resolve()
        inside = path.relative_to(home).parts
    except (ValueError, OSError):
        return None
    return path if inside and not any(p.startswith(".") for p in inside) and path.exists() else None


lifted = []


TALK = Path("/tmp/terminal.txt")
# Commands run in a container of their own. This window only shows them, so nothing typed in it goes anywhere.
WINDOW = ["xterm", "-T", "Terminal", "-fa", "DejaVu Sans Mono", "-fs", "11", "-sl", "3000", "-b", "14", "-bg", "#0c0e17", "-fg", "#d9def0", "-cr", "#0c0e17", "-e", "tail", "-n", "300", "-F", str(TALK)]


def talk(text):
    # Only plain letters: other signs could give this window orders.
    plain = "".join(c if c in "\n\t" or c.isprintable() else "" for c in text.replace("\r\n", "\n").replace("\r", "\n"))[:20_000]
    with open(TALK, "a", encoding="utf-8") as f:
        f.write(plain)
    if subprocess.run(["xdotool", "search", "--class", "XTerm", "windowactivate"], capture_output=True, timeout=10).returncode:
        subprocess.Popen(WINDOW, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)


def tuck():
    """His browser comes back in front of it."""
    subprocess.run(["xdotool", "search", "--onlyvisible", "--class", "XTerm", "windowminimize"], capture_output=True, timeout=10)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def reply(self, code, body, kind="application/json"):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def handle_one(self, method):
        if not hmac.compare_digest(self.headers.get("Authorization", "").encode(), f"Bearer {TOKEN}".encode()):
            return self.reply(401, {"error": "token"})
        path = urlparse(self.path).path
        size = int(self.headers.get("Content-Length") or 0)
        if size > LIMIT:
            return self.reply(413, {"error": "too large"})
        try:
            if method == "GET" and path == "/screen":
                with private:
                    picture = subprocess.run(["maim", "--format=jpg", "--quality=7"], check=True, capture_output=True, timeout=10).stdout
                return self.reply(200, picture, "image/jpeg")
            if method == "GET" and path == "/files":
                files = [p for p in SHARED.iterdir() if p.is_file() and not p.is_symlink() and not p.name.startswith(".")]
                return self.reply(200, [{"name": p.name, "size": p.stat().st_size, "at": p.stat().st_mtime} for p in sorted(files, key=lambda p: -p.stat().st_mtime)[:200]])
            if method == "GET" and path == "/held":
                found = [p for p in map(liftable, held()) if p]
                lifted[:] = [p for p in found if p.is_file() and p.stat().st_size <= LIMIT][:10]
                return self.reply(200, {"files": [p.name for p in lifted], "left": len(found) - len(lifted)})
            if method == "GET" and re.fullmatch(r"/held/\d", path):
                file = lifted[int(path[6:])] if int(path[6:]) < len(lifted) else None
                if not file or liftable(file.as_uri()) != file or not file.is_file():
                    return self.reply(404, {"error": "file"})
                return self.reply(200, file.read_bytes(), "application/octet-stream")
            if path.startswith("/files/"):
                file = shared(unquote(path[7:]))
                if method == "PUT":
                    if self.headers.get("Content-Length") is None:
                        return self.reply(411, {"error": "size missing"})
                    file.write_bytes(self.rfile.read(size))
                    return self.reply(200, {"name": file.name})
                if file.is_symlink() or not file.is_file() or file.stat().st_size > LIMIT:
                    return self.reply(404, {"error": "file"})
                return self.reply(200, file.read_bytes(), "application/octet-stream")
            if method == "POST" and path == "/act":
                with private:
                    done = act(json.loads(self.rfile.read(size)))
                return self.reply(200, {"ok": True, **(done if isinstance(done, dict) else {"text": done})})
            if method == "POST" and path == "/terminal":
                talk(str(json.loads(self.rfile.read(size))["text"]))
                return self.reply(200, {"ok": True})
            if method == "POST" and path == "/signout":
                with private:
                    browser.wipe()
                return self.reply(200, {"ok": True})
            if method == "POST" and path == "/signin":
                asked = json.loads(self.rfile.read(size))
                with private:
                    # Which of them are secret is known here, from the form itself.
                    secrets = guard.sign(str(asked["site"]), list(asked["values"]))
                    try:
                        again = guard.form()
                    except ValueError:
                        again = None
                    guard.forget(secrets, again is None)
                    text = browser.look()
                    for value in secrets:
                        text = text.replace(value, "(hidden)") if len(value) > 3 else text
                    return self.reply(200, {"ok": True, "text": text, "signin": again})
            self.reply(404, {"error": "path"})
        except (KeyError, ValueError, TypeError) as e:
            self.reply(400, {"error": str(e)})
        except (subprocess.SubprocessError, OSError) as e:
            self.reply(500, {"error": type(e).__name__})

    def do_GET(self): self.handle_one("GET")
    def do_PUT(self): self.handle_one("PUT")
    def do_POST(self): self.handle_one("POST")


print("ready", flush=True)
ThreadingHTTPServer(("0.0.0.0", 7000), Handler).serve_forever()
