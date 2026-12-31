#!/bin/sh
# Starts the desktop, then the small service that moves the mouse and takes pictures.
set -eu
: "${BUDDY_TOKEN:?missing}"
export DISPLAY=:1 HOME=/home/buddy LANG=C.UTF-8
rm -rf /tmp/.X1-lock /tmp/.X11-unix/X1
mkdir -p "$HOME/.vnc" "$HOME/Shared"
# The VNC protocol only uses 8 characters of the password.
printf '%.8s\n' "$BUDDY_TOKEN" | tigervncpasswd -f > "$HOME/.vnc/passwd"
chmod 600 "$HOME/.vnc/passwd"
Xtigervnc :1 -geometry 1280x800 -depth 24 -rfbport 5900 -localhost=0 -SecurityTypes VncAuth -PasswordFile "$HOME/.vnc/passwd" -AlwaysShared -desktop Buddy >/tmp/x.log 2>&1 &
for i in $(seq 50); do xdotool getdisplaygeometry >/dev/null 2>&1 && break; sleep .2; done
xsetroot -solid '#16181e'
office="$HOME/.config/libreoffice/4/user"
mkdir -p "$office"
[ -f "$office/registrymodifications.xcu" ] || cp /opt/buddy/office.xcu "$office/registrymodifications.xcu"
eval "$(dbus-launch --sh-syntax)"
openbox --config-file /opt/buddy/openbox.xml >/tmp/wm.log 2>&1 &
tint2 -c /opt/buddy/taskbar.tint2rc >/tmp/panel.log 2>&1 &
exec python3 /opt/buddy/control.py
