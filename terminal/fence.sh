#!/bin/sh
# Leaves his terminal the internet, and closes the way to your PC, your network at home and his desktop.
# It runs once, from outside, before his first command. He has no right to change it. After it come the addresses of your PC itself.
set -eu
near="0.0.0.0/8 10.0.0.0/8 100.64.0.0/10 169.254.0.0/16 172.16.0.0/12 192.0.0.0/24 192.168.0.0/16 198.18.0.0/15 224.0.0.0/3"
gate=$(ip -4 route show default | awk '{ print $3; exit }')
[ -n "$gate" ]
ip -4 route show | awk '$1 != "default" && $1 != "unreachable" { print $1 }' | while read -r net; do ip -4 route del "$net"; done
for net in $near; do ip -4 route add unreachable "$net"; done
# The gate is your PC too: everything goes through it, nothing to it. Some networks have addresses of their own.
for own in "$gate" "$@"; do ip -4 route replace unreachable "$own/32"; done
if [ -e /proc/net/if_inet6 ]; then
  for card in $(ls /sys/class/net); do [ "$card" = lo ] || ip -6 addr flush dev "$card"; done
  ip -6 route flush table main 2>/dev/null || true
  ip -6 route add unreachable default metric 1 2>/dev/null || true
  # Nothing but himself may be left.
  if ip -6 -o addr show | grep -v ' ::1/' | grep -q inet6; then echo 'IPv6 is still open' >&2; exit 1; fi
fi
# Believed only once it is seen
for to in "$gate" "$@" 10.0.0.1 172.17.0.1 172.17.0.2 192.168.1.1 192.168.65.254 169.254.169.254; do
  if ip -4 route get "$to" >/dev/null 2>&1; then echo "$to can still be reached" >&2; exit 1; fi
done
ip -4 route get 1.1.1.1 >/dev/null
echo fenced
