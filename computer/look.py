"""How his desktop looks: wallpaper, icons, bar and windows. Runs once, while his computer is being built."""
import math, pathlib, random, struct, sys, zlib

OUT = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "/opt/buddy/look")
GROUND, INK, SOFT, LINE = "#0c0e17", "#eef0f8", "#9ba3bd", "#262b3f"
# The colours of his thread, from one end to the other
THREAD = [(123, 231, 255), (179, 155, 255), (255, 178, 122)]


def colour(u):
    a, b, k = (THREAD[0], THREAD[1], u * 2) if u < .5 else (THREAD[1], THREAD[2], u * 2 - 1)
    return [p + (q - p) * k for p, q in zip(a, b)]


def wallpaper(width=1280, height=800):
    """His thread, lying loosely across a dark room. Light is added up point by point, then written as a PNG."""
    small = 4
    w, h = width // small, height // small
    glow, core = [[0.0] * (w * 3) for _ in range(h)], [[0.0] * (width * 3) for _ in range(height)]

    def at(u):
        return (-.06 + 1.12 * u) * width, height * (.6 + .15 * math.sin(u * 5.2 + .5) * (1 - .35 * u) - .1 * u + .03 * math.sin(u * 13))

    def add(grid, gw, gh, x, y, radius, strength, c):
        for j in range(max(0, int(y - radius)), min(gh, int(y + radius) + 2)):
            row = grid[j]
            for i in range(max(0, int(x - radius)), min(gw, int(x + radius) + 2)):
                d = ((i - x) ** 2 + (j - y) ** 2) / (radius * radius)
                if d < 1:
                    v = strength * (1 - d) ** 3
                    for n in range(3):
                        row[i * 3 + n] += v * c[n]
    for k in range(260):
        u = k / 259
        x, y = at(u)
        fade = .35 + .65 * math.sin(u * math.pi)
        add(glow, w, h, x / small, y / small, 54, .0042 * fade, colour(u))
        add(glow, w, h, x / small, y / small, 12, .011 * fade, colour(u))
    for k in range(5200):
        u = k / 5199
        x, y = at(u)
        add(core, width, height, x, y, 2.1, .2 * (.25 + .75 * math.sin(u * math.pi)), colour(u))
    random.seed(7)
    raw = bytearray()
    for j in range(height):
        raw.append(0)
        v = min(h - 1.001, max(0, j / small - .5))
        a, b, f = glow[int(v)], glow[min(h - 1, int(v) + 1)], v - int(v)
        for i in range(width):
            t = min(w - 1.001, max(0, i / small - .5))
            p, q, g = int(t) * 3, min(w - 1, int(t) + 1) * 3, t - int(t)
            # A little noise, or the dark tones would show as stripes
            noise = random.random() - .5
            for n, base in enumerate((12, 14, 23)):
                soft = (a[p + n] * (1 - g) + a[q + n] * g) * (1 - f) + (b[p + n] * (1 - g) + b[q + n] * g) * f
                raw.append(max(0, min(255, int(base + soft + core[j][i * 3 + n] + noise + .5))))
    part = lambda kind, data: struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    return b"\x89PNG\r\n\x1a\n" + part(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)) + part(b"IDAT", zlib.compress(bytes(raw), 9)) + part(b"IEND", b"")


# One pen for all of them. Each has one stroke in a colour of his thread, so they can be told apart at a glance.
ICONS = {
    "browser": ("Browser", "/opt/buddy/browser", '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/>', '<path d="M12 3c5.4 5.2 5.4 12.800 0 18c-5.400-5.200-5.400-12.800 0-18"/>', "#7be7ff"),
    "folder": ("Shared folder", "pcmanfm /home/buddy/Shared", '<path d="M3 18.500v-13h6l2.200 2.700H21v10.300z"/>', '<path d="M3 12h18"/>', "#ffb27a"),
    "document": ("Document", "soffice --norestore --nologo --writer", '<path d="M5.500 3h8.700l4.300 4.300V21h-13z"/>', '<path d="M9 11.500h6M9 15.500h6"/>', "#8fb4ff"),
    "sheet": ("Spreadsheet", "soffice --norestore --nologo --calc", '<rect x="3.500" y="4" width="17" height="16" rx="1.500"/>', '<path d="M3.500 9.500h17M3.500 14.800h17M10 9.500V20"/>', "#7fe3b0"),
    "slides": ("Slides", "soffice --norestore --nologo --impress", '<rect x="3" y="4" width="18" height="12" rx="1.500"/>', '<path d="M12 16v4.500M8 20.500h8"/>', "#ffb27a"),
    "editor": ("Text editor", "mousepad", '<path d="M4 20l1.200-4.800L16.400 4l3.600 3.600L8.800 18.800z"/>', '<path d="M13 20h7"/>', "#b39bff"),
}

BAR = f"""# The bar at the bottom: his programs, what is open, and the time
rounded = 0
border_width = 0
background_color = {GROUND} 100
rounded = 9
border_width = 0
background_color = #1a1e2e 100
panel_items = LTC
panel_size = 100% 44
panel_position = bottom center horizontal
panel_background_id = 1
panel_padding = 10 4 10
panel_dock = 0
panel_layer = top
wm_menu = 0
launcher_padding = 2 0 10
launcher_background_id = 0
launcher_icon_size = 24
launcher_tooltip = 1
startup_notifications = 0
LAUNCHERS
taskbar_mode = single_desktop
taskbar_name = 0
taskbar_padding = 8 4 4
task_text = 1
task_icon = 0
task_maximum_size = 230 34
task_padding = 12 2 6
task_background_id = 0
task_active_background_id = 2
task_font = sans 9.5
task_font_color = {SOFT} 100
task_active_font_color = {INK} 100
mouse_left = toggle_iconify
mouse_middle = close
time1_format = %H:%M
time1_font = sans 10.5
clock_font_color = {SOFT} 100
clock_padding = 8 0
tooltip_show_timeout = 0.3
tooltip_padding = 10 6
tooltip_background_id = 2
tooltip_font = sans 9.5
tooltip_font_color = {INK} 100
"""

WINDOWS = f"""# The frame of small windows, such as a question from a program. Large windows have none.
border.width: 1
padding.width: 10
padding.height: 7
window.client.padding.width: 0
window.handle.width: 0
window.active.border.color: {LINE}
window.inactive.border.color: {LINE}
window.active.title.bg: flat solid
window.active.title.bg.color: #131623
window.inactive.title.bg: flat solid
window.inactive.title.bg.color: {GROUND}
window.active.label.bg: parentrelative
window.inactive.label.bg: parentrelative
window.active.label.text.color: {INK}
window.inactive.label.text.color: {SOFT}
window.label.text.justify: left
window.active.button.*.bg: parentrelative
window.inactive.button.*.bg: parentrelative
window.active.button.*.image.color: {SOFT}
window.active.button.hover.image.color: {INK}
window.inactive.button.*.image.color: #5b627b
menu.border.width: 1
menu.border.color: {LINE}
menu.items.bg: flat solid
menu.items.bg.color: #131623
menu.items.text.color: {INK}
menu.items.active.bg: flat solid
menu.items.active.bg.color: {LINE}
menu.items.active.text.color: #ffffff
menu.separator.color: {LINE}
menu.separator.padding.width: 8
menu.separator.padding.height: 5
osd.bg: flat solid
osd.bg.color: #131623
osd.label.bg: parentrelative
osd.label.text.color: {INK}
"""

if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "wallpaper.png").write_bytes(wallpaper())
    for key, (name, command, body, accent, tone) in ICONS.items():
        (OUT / f"{key}.svg").write_text(f'<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 24 24" fill="none" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><g stroke="#d5daea">{body}</g><g stroke="{tone}">{accent}</g></svg>')
        (OUT / f"{key}.desktop").write_text(f"[Desktop Entry]\nType=Application\nName={name}\nExec={command}\nIcon={OUT}/{key}.svg\n")
    (OUT / "bar").write_text(BAR.replace("LAUNCHERS", "\n".join(f"launcher_item_app = {OUT}/{k}.desktop" for k in ICONS)))
    theme = pathlib.Path(sys.argv[2] if len(sys.argv) > 2 else "/usr/share/themes/Night") / "openbox-3"
    theme.mkdir(parents=True, exist_ok=True)
    (theme / "themerc").write_text(WINDOWS)
