# Jarjarblink

An AI colleague with a face, who works beside you and not instead of you. You see him, talk to him, hand him files, and he answers with an expression and a voice.

![Jarjarblink, two eyes of light and one glowing thread. He listens to a question, thinks, answers with his voice, and smiles.](docs/images/hello.webp)

Built for the Nebius AI Builder Hackathon. Work in progress.

[Meet him](#meet-him) · [Run it](#run-it) · [Everything he can do](#everything-he-can-do) · [How Nebius is used](#how-nebius-is-used) · [Privacy](#privacy)

## Meet him

**He has no body, only two eyes and one thread of light.** He floats in the corner of your screen, above your other windows. His eyes show his mood.

![His eight moods: calm, happy, curious, thinking, surprised, worried, focused and sleepy. Each has its own eyes and colour.](docs/images/moods.webp)

**The thread shows what he is doing**, so you know without reading anything.

![Six shapes of his thread: a ring when he listens, an endless loop when he thinks, a voice wave when he speaks, a lens when he looks, a question mark and a check.](docs/images/thread.webp)

**You just talk to him.** By voice or in writing, in English or French. He remembers your projects and where you stopped.

![The full view: he says that he will compare three shops, and the conversation is next to him.](docs/images/room.webp)

**He shows you things on your own screen.** Ask "why is this total wrong?" and his thread runs to the exact place. You make the change: he never clicks or types on your computer.

![A budget in a spreadsheet. His thread circles the total for March, and he says that it leaves out the insurance.](docs/images/shows.webp)

**He has his own computer, like a colleague at the desk next to you.** Give him a job and watch him work, or go on with yours. His thread reaches to what he is using, and what he finishes lands on the shelf between you.

![The view of his computer: he compares shoes in an online shop, and has already handed over a price and a file.](docs/images/his-computer.webp)

**What matters stays yours.** Before he sends, buys or deletes something in his browser, he asks. When a website needs a password, you type it on a card that neither he nor the AI can see.

![Two cards: one asks whether he may send an email, with its text, the other is for signing in to a website.](docs/images/asks.webp)

<sub>The pictures come from the app itself, with invented people, shops and numbers. His words in them are written by hand, and the spreadsheet is a drawing.</sub>

## Run it

You need [Node.js](https://nodejs.org) 22.18 or newer.

```
git clone https://github.com/Leopold-V/jarjarblink
cd jarjarblink
npm install
```

Copy `.env.example` to `.env` (Windows: `copy .env.example .env`), add your Nebius Token Factory key, then start the desktop app:

```
npm run app
```

He wakes up in the corner of your screen, above your other windows, with nothing around him. Drag him where you like. Point at him to see his buttons: they and his words appear on the side where there is room, and clicks next to him go to whatever is behind. The arrows open the full view. **Ctrl+Shift+Space** calls him from anywhere. Closing the window hides him: quit from his icon near the clock.

To use him as a web page instead, run `npm run dev` and open the link from the terminal in Chrome or Edge. The link is new each time he starts.

## Everything he can do

<details>
<summary>Open the full list</summary>

- **Two eyes and one thread of light**, with no body or frame. The eyes are drops of glass that flow into eight moods. The thread shows what he is doing: it winds around him at ease, becomes a ring when he listens, a voice wave when he speaks, an endless loop when he thinks, a lens when he looks, a check or a question mark. It reaches for your hand, ripples when you click or drop a file, and rests when he sleeps.
- **His own voice**, calm and unhurried, with a light robotic shimmer. He speaks English, also when you talk to him in French, and French if you choose it. It is made on your computer. The first use of each language downloads about 65 MB.
- **Talking**: type, or turn on the microphone and just speak, in English or French. The first use downloads about 490 MB. He starts answering before the full reply is ready.
- **Small sounds**, all made of the same glass and air: when he wakes up, starts or stops listening, gets a file, or finishes a job. "Mute him" silences them too.
- **Interrupting**: just talk. He lowers his voice, falls silent and listens, and a "hmm" doesn't stop him. While he is still thinking, you can add to what you said. Or press Escape, click his face, or raise a hand to the camera.
- **Files, both ways**: drop pictures, PDFs, CSV, text and code right on him, or paste them. PDFs are read on your computer. Word, Excel and PowerPoint files he opens on his own, which starts by itself for that. When he finishes something, he hands it to you: click the file to open it from your Downloads, or drag it where you want it.
- **News you can't miss**: when he has a question or is done, a card stays next to him until you have seen it, even when he is muted. If he is muted or hidden, you also get a notification.
- **Memory**: he remembers your projects, how you like things done and what you did lately, and picks up what was left unfinished. It is one text file on your computer that you can read and change, in the settings or by hand. Say "remember that" or "forget that", or switch it off.
- **Reminders**: "remind me in 20 minutes" or "tomorrow at nine". He tells you when it is time, or as soon as he is open again. They are listed next to the conversation.
- **Settings**: sliders for how much he speaks up by himself, how closely he watches you and your screen, his humour, the length of his answers, how much he decides alone, and his sound.
- **Reflexes**: with the camera on, he follows your face and hands, tilts his head and leans in when you do, and reacts to nods, head shakes, waves, thumbs, a fist and a victory sign. Hands that type, scratch, hold a pen or help you talk are not for him. Smile at him and he smiles back; look up to think and he keeps still. A nod or a thumb answers his question. Gestures also get a short spoken remark that fits the conversation.
- **He has weight**: drag him and his thread trails behind, let go and he wobbles, throw him and he flies on and bounces off the edge of the screen. Shake him at your own risk.
- **Hand commands**, with the camera on: close your fist to grab him in the air and carry him across your desktop, and open it to let go or throw him. His thread snaps into a bright ring when he has a firm hold of your hand, and turns orange when he is losing it. A raised hand stops him while he speaks, thumbs answer his questions, and the horns are a surprise.
- **Live vision** (off until you turn it on): when something changes in front of the camera or on your shared screen, the AI takes a look and decides by itself whether to speak, move, draw a sign, or let you work. It remembers what it noticed. Moving your hands is no reason to look. If you smile at your shared screen, one look may carry both pictures, when both are on. Without it, he asks before looking at something you hold up.
- **Looking**: he asks for one picture from your camera or shared screen when he needs it. Every such picture appears in the list.
- **Guides you can keep** (desktop app): when he has shown you something step by step, he asks once whether to remember it. Say yes, or ask him to "remember how to do this", and later "show me how to do that again". He follows what is on your screen now, so it still works when something has moved. The settings list his guides: start, rename or delete them, save one as a file for a colleague, or open one you were given, after reading its steps. They are text files in `memory/guides`, with the steps only: names, amounts and what you typed are left out by the AI, so look through a guide before you pass it on.
- **You point, he explains** (desktop app): share your whole screen, put your mouse on something and ask "what's this?" or "why is this red?". He looks at what is under your mouse, circles it so you see that he means the same thing, and explains it. Where your mouse was is kept for 20 seconds, on your computer only. When he looks, he gets a picture of your screen and a close-up of that place.
- **"Show me"** (desktop app): share your whole screen and ask "why is this total wrong?" or "where do I click?". He shows by himself whenever your question is about your screen, and with live vision also when he notices a mistake. He flies next to the exact place, puts his thread around it and explains. You make the change: he never clicks or types on your computer. The model first finds the place in the whole picture, then checks it in a close-up, so he can point at a single cell. Your computer then fits the line to what is really drawn there, such as the uneven right side of a paragraph.
- **Step by step** (desktop app): "help me fill in this form". He shows one step, waits until you have done it, looks again and shows the next. If you end up somewhere else, he shows the way back. You never have to tell him you are done. Your computer notices the change; only then does a picture go to the AI. Say "stop" or press Escape to end.
- **His own computer**: a separate Linux desktop with a browser, an office suite (LibreOffice), a text editor and a shared folder. He can make PDF, Word and Excel files there. In his browser he works from the text and buttons of the page instead of pictures, so he moves quickly, and you still see everything he does. For facts he reads web pages directly, which is much quicker than looking at a browser, and with a [Tavily](https://tavily.com) key in `.env` he also searches the web directly. Ask him for something: it switches on by itself and he works there while you watch live. Add to the job while he is doing it, just by telling him. Ask for something else meanwhile, and he does it next. He asks when a decision is yours, you can take the mouse and give it back, and his results land in the shared folder. He can look at his own screen when you ask about it.
- **A terminal of his own**: for anything a command does better, such as working through data or changing many files. It runs apart from his desktop, without your accounts and without a way to your computer or your home network, so he uses it freely.
- **Your project on GitHub** (desktop app): give him an account of his own there, and he can read the code, change it in a closed workshop, run the tests and propose a pull request, or open an issue for an idea. You see all of it first, nothing is sent without your yes, and only you can merge. Afterwards he keeps an eye on his pull requests and tells you when somebody reviews or comments, when the checks fail, and when one is merged or closed.
- **Simple view**: only him on the screen. Move the mouse for the controls, or just start typing.
- **Desktop app**: he floats above your other apps without a window around him. In a browser, a small window does the same.

</details>

## How Nebius is used

Every answer comes from **Nemotron 3.5 Super VL**, called directly on the **Nebius Token Factory** API in `server/nebius.ts`. It reads the conversation, files and pictures, chooses his mood and drawings, and decides when he needs to look. When he guides step by step, it compares each new picture with the last step and decides whether to go on, to help you back, or to keep quiet. "Show me" uses its vision twice: once to understand the screen, once to find the exact place in a close-up (`server/find.ts`). With live vision, every look is a separate vision call (`server/glance.ts`): the model compares two moments and answers with what it sees and how to react.

`AI_PROVIDER=claude` swaps in the Claude Agent SDK for local development with the developer's own Claude plan. It has no tools, and the server refuses to start with it outside `npm run dev` and `npm run app`, which both run from the source code.

## Privacy

- Face and hand tracking runs in your browser. He reacts to what can be seen, such as a smile or looking away. That is worked out on your computer and forgotten at once. He never guesses how you feel. With live vision on, a look may come with a plain sentence such as "they smiled just after your last words".
- A picture leaves your computer only when he looks, or when you drop one. He looks when you ask, when you say yes to his question, or by himself while live vision is on. Those looks are small pictures, sent only when something changes and at most every 5 seconds. The panel counts them and shows what he noticed. A gesture sends the AI a short description in words, not a picture.
- The conversation, files on the table and his notes go to the AI provider with each message. After a conversation, he sends it once more to bring his notes up to date. Only those notes are saved, in `memory/Memory.md` on your computer: no passwords or account numbers, and no profiles of the people you mention. Reminders are saved too, in the app on your computer. Conversations themselves are not saved.
- What you say is turned into text on your computer, and the sound is thrown away. Only the text goes to the AI provider.
- His voice is made on your computer. What he says is not sent anywhere for that.
- In the desktop app, sharing your screen always starts with your choice of a screen or window.
- The server only accepts connections from your own computer.

## His computer

It runs in Docker on your machine, so you need Docker Desktop for this part only. The first start builds it, which takes a few minutes and about 3 GB.

**Your accounts.** When a website needs you to sign in, a card appears next to him. What you type there goes straight into the page: the AI never gets it, and it is not saved. He stays signed in on his own computer afterwards, like in any browser, until you press "Sign out everywhere" in the settings. That deletes his browser's cookies, history and site data, and keeps his files. Before he sends, publishes, buys, books, signs up for, accepts or deletes something in his browser, a card shows what it is about, and nothing happens until you press yes. This is checked on his computer by the program, not by the AI. It recognises buttons by their name, in English and French and the usual words in five other languages, so it can miss a button with an unusual name or none at all.

It is a container without special rights, with limited memory and processor, no access to your files except those you share, and ports that only your machine can reach. It does have internet access. Firefox keeps its own protections on, and saves no passwords. Still, keep an eye on what he does on sites where you are signed in.

The same container can run on another computer, such as a Nebius virtual machine. Open an SSH tunnel to its ports 5900 and 7000, then set `COMPUTER_HOST` and `COMPUTER_TOKEN` in `.env`. Don't open these ports to the internet.

## Next

1. His computer on Nebius AI Cloud, so nobody needs Docker.
2. A demo that judges can open online.
3. An installer, so nobody needs Node.js.

## Development

`npm run try` checks whether the AI is fast and exact enough: how long until he speaks, whether he follows his reply format, and how many pixels off he points on a test screen. Add `-- nebius` or `-- claude` to choose. It makes 15 short requests.

`npm run check` runs type checks, tests and a build.

## Credits

The voices come from the [Piper](https://github.com/rhasspy/piper) project (`en_US-norman-medium`, `fr_FR-tom-medium`) and run with [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx). They are downloaded, not included here, and have their own licenses: the French voice was trained on data under AGPLv3. Weather data by [Open-Meteo](https://open-meteo.com) (CC BY 4.0, free service for non-commercial use). Speech recognition uses NVIDIA's [Parakeet TDT 0.6b v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3) (CC BY 4.0) and [Silero VAD](https://github.com/snakers4/silero-vad) (MIT). Tracking uses [MediaPipe](https://ai.google.dev/edge/mediapipe).

MIT license
