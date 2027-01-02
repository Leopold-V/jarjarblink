"""Runs one command of his, inside his terminal. First come the files it needs, then it answers with what the command said and the files it made.
The program outside believes nothing of this: whatever runs here could have changed it."""
import json, os, signal, stat, subprocess, sys, tempfile, time
from pathlib import Path

SHARED = Path.home() / "Shared"
MOST, ALL, FILES, TALK = 50_000_000, 100_000_000, 20, 50_000_000
take, give = sys.stdin.buffer, sys.stdout.buffer


def seen():
    """The ordinary files in Shared, and how each one looks now"""
    out = {}
    for f in os.scandir(SHARED):
        try:
            s = f.stat(follow_symlinks=False)
        except OSError:
            continue
        if stat.S_ISREG(s.st_mode) and not f.name.startswith("."):
            out[f.name] = (s.st_mtime_ns, s.st_size, s.st_ino)
    return out


def words(log):
    size = log.seek(0, 2)
    log.seek(0)
    if size <= 14_000:
        return log.read().decode("utf-8", "replace")
    start = log.read(4000)
    log.seek(size - 9000)
    return start.decode("utf-8", "replace") + f"\n(... {size - 13_000} letters left out ...)\n" + log.read().decode("utf-8", "replace")


def main():
    asked = json.loads(take.readline())
    SHARED.mkdir(exist_ok=True)
    for f in asked["files"]:
        data, to = take.read(f["size"]), SHARED / f["name"]
        # Written anew, so a link he left there leads nowhere.
        part = SHARED / f".{os.getpid()}.part"
        part.write_bytes(data)
        os.replace(part, to)
    before, end, ended = seen(), time.monotonic() + asked["seconds"], None
    with tempfile.TemporaryFile() as log:
        p = subprocess.Popen(["bash", "-c", asked["command"]], cwd=SHARED, stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
        while p.poll() is None:
            ended = "time" if time.monotonic() > end else "talk" if os.fstat(log.fileno()).st_size > TALK else None
            if ended:
                os.killpg(p.pid, signal.SIGKILL)
                p.wait()
                break
            time.sleep(.03)
        text = words(log)
    made, left, size = [], [], 0
    for name, now in sorted(seen().items()):
        if before.get(name) == now:
            continue
        try:
            with open(os.open(SHARED / name, os.O_RDONLY | os.O_NOFOLLOW), "rb") as f:
                data = f.read(MOST + 1)
        except OSError:
            continue
        if len(data) > MOST or size + len(data) > ALL or len(made) >= FILES:
            left.append(name)
            continue
        size += len(data)
        made.append((name, data))
    give.write(json.dumps({"code": p.returncode, "ended": ended, "text": text, "files": [{"name": n, "size": len(d)} for n, d in made], "left": left[:50]}).encode() + b"\n")
    for _, data in made:
        give.write(data)
    give.flush()


main()
