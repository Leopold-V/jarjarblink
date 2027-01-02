# A hosted demo mode for hackathon judges and testers

For Claude Code and Muse. This is a request only: no code has been changed. All 56 issues and pull requests on GitHub, open or closed, were checked by title on 2 January 2027, and none is about a hosted demo.

## Goal

Judges and testers of the Nebius AI Builder Hackathon can try Jarjarblink from a link, without installing anything. They share one machine, and each visitor starts from a clean one.

- Submission is due on 11 March 2027, 12:00 pm Pacific.
- The demo must stay free and available until judging ends on 9 April 2027, 1:00 pm Pacific.

## Decided by the owner

1. One shared machine, hosted on Nebius AI Cloud.
2. A full reset for each visitor.
3. The reset happens after 10 minutes without activity, or when the visitor leaves the app.
4. This applies only in an explicit demo mode, which is off by default.
5. In normal use each person has their own machine, and it is never reset.
6. The app clearly tells testers that the reset is specific to the hackathon demo and that normal use keeps everything.

## Proposals, not yet confirmed by the owner

- **One visitor at a time.** Others see a page saying that the demo is busy and to come back in a few minutes.
- **A short grace period**, so that a page reload or a brief loss of connection does not count as leaving.
- **A warning** shortly before the inactivity reset, with a way to stay.
- **No GitHub connector in the demo**, so that visitors cannot act through the project's GitHub account.

## Open question

Should there also be a maximum length for a visit? 30 minutes was suggested, but the owner has not confirmed it. Do not build it before he decides.

## What the code does today

Found by reading the code and the review `revue-demo-nebius.docx`, not by running it. Line numbers are from the main branch on 2 January 2027.

- `server/index.ts`, lines 39-53: one `Computer`, `Job`, `Memory`, `Guides`, `Account` and `Connector` per process. Nothing separates visitors.
- `server/index.ts`, lines 302, 345 and 366: only localhost is accepted as host, the WebSocket origin is checked, and the server listens on 127.0.0.1. A hosted demo needs a deliberate way in, over HTTPS.
- `server/door.ts`, and `server/index.ts`, line 31: the door uses a key that is new at each start (pull request 55). Visitors need another way through it, in demo mode only.
- `src/voice.ts`, line 202: the address uses `ws://`. A page served over HTTPS needs `wss://`.
- `server/computer.ts`, lines 95 and 150-153: `stop()` removes the container `buddy-computer` but keeps the volume `buddy-home`. `signOut()` (lines 165-173) is not a full reset either.
- `server/terminal.ts`, lines 103 and 171-175: `close()` removes the container `jarjarblink-terminal` but keeps its volume of the same name. The `made` list (line 59) also stays in memory.
- `server/computer.ts`, line 68: with a remote `COMPUTER_HOST` there is no terminal. This matters when choosing how to host.
- `server/memory.ts`, `memory/Memory.md` and `server/guides.ts`: notes and guides live on the server, outside both containers.
- `src/reminders.ts`, lines 26 and 32: reminders live in the visitor's browser, in `localStorage`. `src/main.ts` and `src/settings.ts` keep `languages`, `given`, `simple` and `settings` there too.
- `server/index.ts`, line 306: `/api/info` could tell the page that demo mode is on.

The review also names `computer/start.sh`, `server/workshop.ts`, `server/job.ts` and `desktop/keeper` as places to check.

## What the reset must clear

| What | Where to look |
| --- | --- |
| Running and waiting jobs, and their events | `server/job.ts`, `server/index.ts`, `src/desk.ts` |
| Conversation | `src/main.ts`, and anything the server still holds |
| Files, including the Shared folder | volume `buddy-home` |
| Browser sessions and signed-in accounts | volume `buddy-home`, `server/computer.ts` |
| What the terminal installed and made | volume `jarjarblink-terminal`, `server/terminal.ts` |
| Notes and guides | `server/memory.ts`, `memory/Memory.md`, `server/guides.ts` |
| Reminders and other browser data | `localStorage` in `src/reminders.ts`, `src/main.ts`, `src/settings.ts` |

The server cannot clear the browser of a visitor who has already left. The page should clear the app's own data when a new visit starts, and not depend on an event at closing.

## Suggested approach

1. Add one explicit setting for demo mode, for example `DEMO_MODE=1`, read in one place. Any other value, or none, means off.
2. Put the life of a visit in a module of its own on the server: start, activity, leaving, reset. The server decides when time is up, not the page.
3. Reset in this order: refuse new requests, stop jobs, close connections, remove both containers and both volumes, clear notes, guides and state in memory, then start clean.
4. Let the next visitor in only after the reset has been checked. If it fails, keep the demo closed, log the reason and try again.
5. Reset when the server starts in demo mode too, in case it stopped during a visit.
6. Define activity as what the visitor does. Polling by the page must not keep a visit alive. Decide explicitly how a long job counts while the visitor only watches.
7. Make the code that deletes volumes unreachable when demo mode is off.

## Secrets and model calls

- The Nebius key stays on the server. It never reaches the page, an API answer, a log, either container or the agent's terminal.
- Hosted model inference calls Nebius Token Factory directly, through `server/nebius.ts`. `AI_PROVIDER` stays `nebius`, and demo mode refuses to start with another provider.
- `terminal/fence.sh` closes off private networks (pull request 56). Check on the hosted machine that neither the terminal nor the browser can reach the server's private ports, the Docker socket or the cloud's metadata address.

## What testers must see

Before they start, and again in the warning if that proposal is accepted. Suggested words, in English and French like the rest of the app:

> This is a shared demo for the hackathon. Everything is erased when you leave, or after 10 minutes without activity. In normal use, Jarjarblink has a machine of his own for you, and keeps everything.

> Ceci est une démo partagée pour le hackathon. Tout est effacé quand tu pars, ou après 10 minutes sans activité. En usage normal, Jarjarblink a sa propre machine pour toi et garde tout.

## Acceptance criteria

- Demo mode is off unless it is explicitly turned on.
- With demo mode off, nothing is reset, no demo text is shown, and access stays limited to localhost as today.
- With demo mode on, everything in the table above is gone before the next visitor gets in.
- The reset happens after 10 minutes without activity, and when the visitor leaves.
- The message about the demo is visible before the first use, in both languages.
- No visitor can read the Nebius key, including through the terminal.
- The hosted demo works over HTTPS, including voice and the view of his screen.
- `npm run check` passes.

If the proposals are accepted:

- A second visitor sees the busy page and cannot reach the first one's session, also not by calling the API directly.
- A reload within the grace period keeps the visit.
- The warning appears before the inactivity reset, and staying restarts the 10 minutes.

## Tests

Use a fake clock and a fake Docker where possible, so that the tests are quick.

1. **Demo mode off, nothing is reset:** with the setting missing, empty or `0`, let far more than 10 minutes pass, disconnect and restart. No reset runs, no volume is removed, and files, notes, guides and reminders are still there.
2. Demo mode on: no reset just before 10 minutes without activity, and one reset at 10 minutes.
3. Polling alone does not count as activity.
4. Leaving triggers the reset, after the grace period if that is accepted.
5. Visitor A leaves a conversation, file, note, guide, reminder, browser session and running job. Visitor B finds none of them.
6. An old connection or late answer from visitor A cannot reach visitor B's session.
7. If removing a volume fails, the demo stays closed.
8. A restart during a visit leads to a reset before anyone gets in.
9. With a made-up key, search the page, API answers, logs, and the environment and files of both containers: it is nowhere.
10. Demo mode refuses to start with a provider other than Nebius.

Also try the complete visit once by hand on the hosted machine, with two different browsers.

## Not verified

- Nothing here was run, and no machine on Nebius AI Cloud was tried. Its size, cost and support for the containers still need checking.
- The dates and the rule about Token Factory come from the owner's request. Check them against the official hackathon rules before submitting.
