"""Runs inside Buddy's computer. Takes pictures of the screen, moves the mouse, types, and holds the shared folder.
Every request needs the token that was made when this computer started."""
import hmac, json, os, re, subprocess, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

TOKEN = os.environ.pop("BUDDY_TOKEN")
SHARED = Path.home() / "Shared"
WIDTH, HEIGHT = 1280, 800
LIMIT = 50_000_000
APPS = {
    "browser": [os.environ.get("BUDDY_BROWSER", "firefox-esr")],
    "files": ["pcmanfm", str(SHARED)],
    "editor": ["mousepad"],
    "sheet": ["gnumeric"],
    "terminal": ["xterm", "-fa", "DejaVu Sans Mono", "-fs", "11", "-geometry", "120x36"],
}
KEYS = re.compile(r"^[A-Za-z0-9_]+(\+[A-Za-z0-9_]+){0,3}$")


def x(*args):
    subprocess.run(["xdotool", *map(str, args)], check=True, timeout=20)


def point(a):
    """Positions are thousandths of the screen, so they don't depend on its size."""
    return (round(max(0, min(1000, float(a["x"]))) * (WIDTH - 1) / 1000), round(max(0, min(1000, float(a["y"]))) * (HEIGHT - 1) / 1000))


def shared(name):
    clean = Path(name).name
    if not clean or clean.startswith("."):
        raise ValueError("bad name")
    return SHARED / clean


def act(a):
    kind = a["action"]
    if kind in ("click", "double_click", "right_click"):
        x("mousemove", "--sync", *point(a))
        x("click", "--repeat", 2 if kind == "double_click" else 1, "--delay", 90, 3 if kind == "right_click" else 1)
    elif kind == "move":
        x("mousemove", "--sync", *point(a))
    elif kind == "drag":
        x("mousemove", "--sync", *point(a), "mousedown", 1)
        x("mousemove", "--sync", *point({"x": a["to_x"], "y": a["to_y"]}))
        x("mouseup", 1)
    elif kind == "scroll":
        if "x" in a and "y" in a:
            x("mousemove", "--sync", *point(a))
        x("click", "--repeat", max(1, min(20, int(a.get("amount", 5)))), "--delay", 20, 4 if a.get("direction") == "up" else 5)
    elif kind == "type":
        x("type", "--delay", 12, "--", str(a["text"])[:4000])
    elif kind == "key":
        keys = str(a["keys"])
        if not KEYS.match(keys):
            raise ValueError("bad keys")
        x("key", "--", keys)
    elif kind == "open":
        command = list(APPS[a["app"]])
        if a.get("file"):
            file = shared(a["file"])
            if file.is_symlink() or not file.is_file():
                raise ValueError("no such file in the Shared folder")
            command.append(file.as_uri() if a["app"] == "browser" else str(file))
        elif a["app"] == "browser" and a.get("url"):
            url = urlparse(str(a["url"]))
            if url.scheme not in ("http", "https"):
                raise ValueError("bad address")
            command.append(url.geturl())
        subprocess.Popen(command, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        time.sleep(1.5)
    elif kind == "save":
        file = shared(a["file"])
        # The mark at the start makes every program read accents and signs correctly in a web page.
        file.write_text(str(a["text"])[:200_000], encoding="utf-8-sig" if file.suffix.lower() in (".html", ".htm") else "utf-8")
    elif kind == "pdf":
        file = shared(a["file"])
        if file.suffix.lower() not in (".html", ".htm") or file.is_symlink() or not file.is_file():
            raise ValueError("give an HTML file from the Shared folder")
        made = subprocess.run(["weasyprint", "--quiet", str(file), str(file.with_suffix(".pdf"))], capture_output=True, timeout=90)
        if made.returncode:
            raise ValueError("the PDF could not be made: " + made.stderr.decode("utf-8", "replace")[-200:])
    elif kind == "read":
        file = shared(a["file"])
        if file.is_symlink() or not file.is_file():
            raise ValueError("no such file")
        if file.suffix.lower() == ".pdf":
            text = subprocess.run(["pdftotext", "-layout", "-l", "30", str(file), "-"], check=True, capture_output=True, timeout=30).stdout
            return text.decode("utf-8", "replace")[:12000] or "(no text in this PDF: open it in the browser to see it)"
        data = file.read_bytes()[:20_000]
        if b"\0" in data:
            raise ValueError("not a text file: open it in a program instead")
        return data.decode("utf-8", "replace")[:6000]
    else:
        raise ValueError("unknown action")
    return None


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
                picture = subprocess.run(["maim", "--format=jpg", "--quality=7"], check=True, capture_output=True, timeout=10).stdout
                return self.reply(200, picture, "image/jpeg")
            if method == "GET" and path == "/files":
                files = [p for p in SHARED.iterdir() if p.is_file() and not p.is_symlink() and not p.name.startswith(".")]
                return self.reply(200, [{"name": p.name, "size": p.stat().st_size, "at": p.stat().st_mtime} for p in sorted(files, key=lambda p: -p.stat().st_mtime)[:200]])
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
                return self.reply(200, {"ok": True, "text": act(json.loads(self.rfile.read(size)))})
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
