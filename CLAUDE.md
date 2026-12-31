# jarjarblink

His name is Jarjarblink (`HIS_NAME` in `.env`). Never show "Buddy", his old name, to the user. It stays only inside the code (`window.buddyApp`, `/opt/buddy`, `BUDDY_TOKEN`...), where changing it would cost users their settings or a new installation of his computer.

AI colleague with a face, for the Nebius AI Builder Hackathon (deadline March 11, 2027). He works beside the user and never takes over their work.

- `server/`: Node runs the TypeScript directly, so use erasable syntax only (no enums, no parameter properties) and `.ts` in imports.
- `server/prompt.ts` holds his personality and is shared by every provider. The reply format (`[mood]`, `[look:camera]`, `[job: ...]`, `[tell: ...]`, `[stop]`, `[remember likes: ...]`, `[forget: 2]`, `[next: ...]`, `[remind in 20: ...]`, `[unremind: 1]`) is parsed in `src/reply.ts`: change both together.
- `src/main.ts` runs the conversation. `current` is the turn in progress: check it after every `await`.
- Production must call Nebius Token Factory directly. Claude is for local testing only and must never get tools on the real computer.
- `server/voice.ts` makes his voice with sherpa-onnx. Stay on 1.13.x: 2.x can no longer read these voices by itself.
- `server/listen.ts` is his hearing, on this computer (Parakeet + Silero VAD). `src/voice.ts` (`Ears`) sends it the microphone and keeps the first seconds while it opens.
- Talking over him: he keeps listening while he thinks and talks. `src/cut.ts` (`judge`) decides whether heard words are yours, a nod or his own echo. He lowers his voice at once (`duck`), falls silent if you go on (`hold`), and stops only once your words are understood. `server/listen.ts` adds the 0.3 s before each word, or short words get lost.
- `desktop/` is the Electron app (`npm run app`). It starts the server as a helper process and shows the same page in one window with two sizes. Keep the page's sandbox on, and check the sender of every message in `desktop/main.ts`. In the small view he never moves when words or buttons appear: they unfold on the free side (`up`), and `zones` tells the window where clicks are his. `HIM` and `SIDE` must match `--him` and `--side` in `style.css`. The page uses it only through `window.buddyApp`, so it must keep working in a browser.
- In `src/main.ts`, a gesture gets a movement at once, then one short remark written by the AI. No canned phrases, and `Manners` keeps him from chattering. He greets once.
- Hand commands: `Grab` in `src/presence.ts` turns a fist into a grip: it lets go only when the hand clearly opens, never because the fist is not recognised (moving hands are blurred), and every picture is only a small piece of evidence. `test/hands.ts` simulates fast moves and throws with a bad camera: use it before changing any of those numbers, `Hush` is a finger on the lips (`src/eyes.ts`). `body` in `src/main.ts` carries him, by mouse or by hand, and `Face.carry` shows the pull and `Face.catch_` whether he has your hand (ring) or is losing it (orange). `desktop/motion.ts` moves him on its own clock, because the page pauses while it analyses the camera. All of it runs on this computer.
- Live vision: `src/watch.ts` decides when to look (on this computer, free), `server/glance.ts` asks the AI how to react. It is always the user who turns it on.
- "Show me": `[show: x, y: what]` in a reply. `src/show.ts` (`Guide`) asks `server/find.ts` for the exact place in a close-up, because his first idea is only rough. `desktop/main.ts` flies him next to it (`desktop/point.ts`) and draws his thread in a second, see-through window (`public/pointer.html`) that never takes a click. Only when a whole screen is shared. He never points at a place he has not found, takes his thread back when the place changes, and never clicks or types on the user's computer.
- His computer: `computer/` is the container, `server/computer.ts` starts it, `server/job.ts` is the loop (picture, one action, picture), `src/desk.ts` shows it. Actions go only to that container, never to the user's machine. Positions are thousandths of the screen.
- Memory: `server/memory.ts` keeps one readable file, `memory/Memory.md` (never commit it). `src/memory.ts` shows it in the settings and decides when he goes through a conversation (`learn`). He writes down only what the user said, no secrets, no profiles of other people, and never again what he was made to forget. Notes go to the chat, never straight to a job: his container reads websites.
- Jobs: `begin` in `src/main.ts` starts one, switching his computer on if needed, or adds to the one he is doing (`Job.tell`). A failed thought is tried again (`AGAIN` in `server/job.ts`). What he says about a failure exists in both languages.
- Promises: he may only promise what the app really does. A job asked for during another waits in `line` (`src/main.ts`), reminders are kept by `src/reminders.ts` in the page's storage and said once. Cards wait behind each other in `later`, so no news replaces another.
- His browser: `computer/browse.py` drives the visible Firefox through Marionette. He gets the page as text with a number for everything he can use, which is much faster than pictures. Pictures stay for other programs and for judging how something looks. It refuses to fill in passwords.
- Firefox settings go in `computer/user.js`, which is copied into his profile at each start. Elsewhere Firefox overrides them.
- `computer/openbox.xml`: never bind a plain click to the `Frame` context, or no program receives clicks (a test checks it).
- Finding facts: `page` and `weather` run in his container (`computer/control.py`), which refuses private addresses. `search` (`server/search.ts`, Tavily) runs in the server, so the key never enters the container.
- `src/chime.ts` makes all his sounds with one instrument (no audio files). `wake` is timed with `SPARK`, `LINE` and `WAKE` in `src/face.ts`. Sounds answer something you did or tell news about a job: none for what he does by himself, such as a look or a gesture.
- `src/face.ts` decides how he moves, `src/thread.ts` holds the figures of his thread, `src/glass.ts` draws on the graphics card.
- Settings: `src/settings.ts` holds the sliders and what they mean in numbers, `server/tune.ts` what he is told. The middle (2) must stay exactly his normal self: a test checks it. No setting may remove the rule that he asks before sending, buying, signing up or deleting.
- Word, Excel and PowerPoint files are not read in the page: he opens them on his own computer (`OFFICE` in `src/main.ts`), which starts by itself for that. `make` in `computer/control.py` never replaces a file he did not make.
- News from a job (`tell` in `src/main.ts`) stays on its card until the user has seen it, because he may be muted or hidden.
- `desktop/files.ts` brings files from his computer to the user's. Treat them as downloads: only plain documents open by themselves, nothing is ever replaced.
- He has no frame, screen or body: only his eyes and one single thread of light, floating. Only he looks like glass. Keep the interface around him flat and quiet.
- His design is original: don't make him look like a known film robot, and don't imitate an actor's voice.
- Don't add emotion detection from the camera.
- Don't commit `.env`.
- `npm run try` measures speed and pointing with a real AI (`scripts/try-ai.ts`). Run it after changing `server/prompt.ts`, `server/find.ts` or the model.
- Run `npm run check` before committing.
