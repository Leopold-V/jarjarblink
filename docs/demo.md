# The hosted demo for the hackathon

One shared machine, one visitor at a time, and everything erased between two
visitors. This is only for judges and testers trying Jarjarblink from a link.
In normal use each person has their own machine and nothing is ever reset:
demo mode is off unless it is explicitly turned on, and with it off the server
behaves exactly as before (localhost only, the key in the terminal link, no
demo text, no reset).

What a visit is:

- The first visitor to open the link gets the machine, after it has been
  erased. Everybody else sees a page saying the demo is busy, which opens by
  itself when it is their turn. A second visitor cannot reach the first one's
  session, also not by calling the API directly: every request needs the
  current visitor's cookie, which only that visitor's browser has.
- Everything is erased when the visitor leaves (with a 60-second grace, so a
  reload or a brief loss of connection keeps the visit), or after 10 minutes
  without activity. Two minutes before that, a warning appears with a button
  to stay; staying restarts the 10 minutes.
- Activity is what the visitor does: talking, typing, answering, giving a
  job, using his screen. Polling by the page never keeps a visit alive. A job
  that is really working while the visitor watches counts as activity; a job
  waiting for the visitor does not.
- There is **no maximum length for a visit** unless the owner sets one
  (`DEMO_MAX_MINUTES`, off by default). That question is still open; do not
  turn it on without his decision.
- The page tells testers, in English and French, before they start and again
  in the warning, that this is a shared demo for the hackathon, that
  everything is erased when they leave or after 10 minutes without activity,
  and that in normal use Jarjarblink has a machine of his own for them and
  keeps everything.
- There is no GitHub connector in the demo: visitors cannot act through the
  project's GitHub account, and the settings do not offer it.
- Inference calls Nebius Token Factory directly (`server/nebius.ts`).
  `AI_PROVIDER` stays `nebius`; demo mode refuses to start with another
  provider. The Nebius key stays on the server: it is never sent to the page,
  an API answer, a log, either container or the agent's terminal.

What the reset erases, in this order: new requests are refused, jobs are
stopped, connections are closed, both containers (`buddy-computer`,
`jarjarblink-terminal`) and any workshop container are removed, both volumes
(`buddy-home`: files including Shared, browser sessions and signed-in
accounts; `jarjarblink-terminal`: what the terminal installed and made) are
removed and proved gone, his notes (`memory/Memory.md`) and guides
(`memory/guides`) are deleted, the repository copy beside them is deleted,
and the result is checked before the next visitor is let in. The page also
clears what a previous visitor left in that browser (reminders, settings,
language) when a new visit starts there. The reset also runs when the server
starts in demo mode, in case it stopped during a visit. If any of it fails,
the demo stays closed, the log says why, and it tries again; nobody is let
into a machine that was not proved clean.

## Running it on a Nebius machine

This code does not provision the machine. Somebody still has to create it,
size it, pay for it and check that Docker runs on it; none of that was tried
while writing this. The dates (submission 11 March 2027, demo free and
available until judging ends 9 April 2027) and the rule about Token Factory
come from the owner's request and must be checked against the official
hackathon rules before submitting.

What the machine needs:

- Linux with Docker running (the demo refuses visitors while Docker cannot
  erase the volumes, so a machine without Docker serves only the "getting
  ready" page).
- Node 22 or newer, git, and enough disk for the images (his computer is
  about 3 GB installed), the voice and hearing models, and one visitor's
  files. Enough memory and CPU for the server, his computer (limited to
  3 GB / 2 CPUs), his terminal (2 GB / 2 CPUs) and the local voice and
  hearing models at the same time. The exact size and its cost are not
  verified.
- A public name (for example `demo.example.com`) pointing at the machine,
  and HTTPS in front of the server. The server itself speaks plain HTTP on
  the machine; a reverse proxy ends TLS. Voice and the view of his screen
  use WebSockets, which become `wss://` automatically on an HTTPS page.

Build and start:

```sh
git clone <this repository> jarjarblink
cd jarjarblink
npm ci
npm run build
```

Put the settings in `.env` (never commit it, and do not put the key in the
cloud's user-data or metadata, where a container might read it back):

```ini
AI_PROVIDER=nebius
NEBIUS_API_KEY=<the Token Factory key, on this server only>
DEMO_MODE=1
DEMO_HOST=demo.example.com
PORT=5173
BUDDY_MEMORY=/var/lib/jarjarblink/memory/Memory.md
```

`BUDDY_MEMORY` keeps his notes, guides and repository copy in one folder the
service user can write and the reset can delete from. Then:

```sh
node server/index.ts
```

The server listens on `127.0.0.1:5173` by default (`DEMO_BIND` changes that;
only do it behind a proxy or load balancer that is the real way in). It
accepts only `DEMO_HOST` (and localhost, for trials on the machine itself)
as host, and only `https://DEMO_HOST` as WebSocket origin
(`DEMO_ORIGIN=https://demo.example.com:8443` overrides the origin if the
public address has a port). `COMPUTER_HOST` must stay unset: his computer
has to be on this same machine so it can be erased, and demo mode refuses to
start otherwise. The desktop app cannot run the demo.

A reverse proxy with Caddy is two lines, WebSockets included:

```
demo.example.com {
    reverse_proxy 127.0.0.1:5173
}
```

With nginx, the location needs the usual WebSocket upgrade headers
(`proxy_http_version 1.1`, `Upgrade`, `Connection`) and the public `Host`
passed through unchanged.

Keep it running with a service manager, for example systemd:

```ini
[Unit]
Description=Jarjarblink hosted demo
After=network.target docker.service

[Service]
WorkingDirectory=/opt/jarjarblink
EnvironmentFile=/opt/jarjarblink/.env
ExecStart=/usr/bin/node server/index.ts
Restart=on-failure
User=jarjarblink

[Install]
WantedBy=multi-user.target
```

The service user needs to use Docker (the `docker` group or rootless
Docker). Whoever can use Docker on that machine can read everything on it,
so treat that account as the machine's owner.

Before sharing the link, warm it up once yourself: open the demo, switch
his computer on and give him a small job that uses the terminal. The first
start builds his computer and terminal images and downloads the voice and
hearing models, which takes minutes; a judge should not be the one waiting
for that. The reset removes containers and volumes, never the images or
models, so later visitors start fast.

### Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `DEMO_MODE` | off | Only `1` turns the demo on. Anything else is off. |
| `DEMO_HOST` | `localhost` | The public host name. Required for a hosted demo. |
| `DEMO_BIND` | `127.0.0.1` | Where the server listens. Keep it local behind the proxy. |
| `DEMO_ORIGIN` | `https://DEMO_HOST` | The page origin allowed to open WebSockets, if it differs. |
| `DEMO_IDLE_MINUTES` | `10` | Minutes without activity before the reset. |
| `DEMO_WARN_MINUTES` | `8` | Minutes without activity before the warning. |
| `DEMO_GRACE_SECONDS` | `60` | Grace after the page disconnects, for a reload. |
| `DEMO_MAX_MINUTES` | `0` (off) | Maximum visit length. **Not decided by the owner; leave off.** |
| `DEMO_RETRY_SECONDS` | `30` | First wait before retrying a failed reset (it grows). |

### Firewall and what the containers may reach

Only the proxy's port (443, and 80 if it redirects) should be reachable from
the internet, plus SSH for the owner, restricted as usual. The server port,
his computer's screen and control ports (published on `127.0.0.1` only) and
the Docker socket must not be reachable from outside.

Inside the machine, two containers run code a visitor can influence:

- His terminal is fenced (`terminal/fence.sh`, run before the first command;
  no command runs if the fence fails): private networks, the host, the home
  network and the cloud metadata address `169.254.169.254` are unreachable
  from it, it has no published port, no Docker socket and no key.
- His computer's browser has Firefox policies blocking `file://`, localhost,
  `*.internal`, the metadata address and a few known gateway addresses, and
  the agent's own page reading refuses private addresses. That is **not** a
  full fence: the computer container sits on Docker's default bridge, and a
  visitor who takes control of his screen could try other private addresses
  (the rest of `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`) or the host
  through the bridge gateway. The server listening only on `127.0.0.1` is
  not reachable that way, but other services on the machine or its private
  network might be.

So on the hosted machine, block container traffic to private and metadata
addresses at the host firewall (for example in Docker's `DOCKER-USER`
chain), and then verify by hand, from the terminal and from his browser
with control taken: the metadata address, the host's private address and
the server port, the bridge gateway, and `host.docker.internal` must all
fail, while ordinary websites work. Also check `env` in the terminal and in
his computer: no Nebius key, no door key. None of this could be verified
where this code was written (no Docker, no Nebius machine); it is part of
provisioning, and the demo should not be shared before it is done.

### Trying the whole visit by hand

Once on the hosted machine, with two different browsers:

1. Browser A opens the link: the demo text is visible before any use, in
   the browser's language. Talk to him, give him a job, make a file, sign
   in somewhere harmless in his browser, leave a note, a guide and a
   reminder.
2. Browser B opens the link: the busy page, and no way into A's session.
3. A reloads: the same visit, everything still there. A closes the tab:
   after the grace, B's page opens by itself onto a clean machine: no
   conversation, file, note, guide, reminder, sign-in or job from A.
4. B does nothing: the warning appears at 8 minutes, staying restarts the
   10 minutes, and doing nothing after that erases the visit.
5. Voice (microphone) and the view of his screen work over HTTPS.
6. Restart the server during a visit: the next visitor still gets a clean
   machine.
