# jarjarblink

An AI colleague with a face, who works beside you and not instead of you. You see him, talk to him, hand him files, and he answers with an expression and a voice.

Built for the Nebius AI Builder Hackathon. Work in progress.

## Run it

You need [Node.js](https://nodejs.org) 22.18 or newer, and Chrome.

```
git clone https://github.com/Leopold-V/jarjarblink
cd jarjarblink
npm install
```

Copy `.env.example` to `.env` (Windows: `copy .env.example .env`), add your Nebius Token Factory key, then:

```
npm run dev
```

Open http://localhost:5173.

## What works today

- **Two eyes and one thread of light**, with no body or frame. The eyes are drops of glass that flow into eight moods. The thread shows what he is doing: it winds around him at ease, becomes a ring when he listens, a voice wave when he speaks, an endless loop when he thinks, a lens when he looks, a check or a question mark. It reaches for your hand, ripples when you click or drop a file, and rests when he sleeps.
- **His own voice**, calm and unhurried, with a light robotic shimmer. He speaks English, also when you talk to him in French, and French if you choose it. It is made on your computer. The first use of each language downloads about 65 MB.
- **Talking**: type, or turn on the microphone and just speak, in English or French. He starts answering before the full reply is ready.
- **Interrupting**: press Escape, click his face, or raise a hand to the camera.
- **Files**: drop or paste pictures, CSV, text and code.
- **Reflexes**: with the camera on, he follows your face and hands, tilts his head and leans in when you do, and reacts to nods, head shakes, waves, thumbs, a fist, a victory sign and pointing. A nod or a thumb answers his question. Gestures also get a short spoken remark that fits the conversation.
- **Live vision** (off until you turn it on): when something changes in front of the camera or on your shared screen, the AI takes a look and decides by itself whether to speak, move, draw a sign, or let you work. It remembers what it noticed. Without it, he asks before looking at something you hold up.
- **Looking**: he asks for one picture from your camera or shared screen when he needs it. Every such picture appears in the list.
- **His own computer**: a separate Linux desktop with a browser, a spreadsheet, a text editor and a shared folder. Ask him for something and he works there while you watch live. He asks when a decision is yours, you can take the mouse and give it back, and his results land in the shared folder.
- **Simple view**: only him on the screen. Move the mouse for the controls, or just start typing.
- **Floating**: a small window keeps him above your other apps.

## How Nebius is used

Every answer comes from **Nemotron 3.5 Super VL**, called directly on the **Nebius Token Factory** API in `server/nebius.ts`. It reads the conversation, files and pictures, chooses his mood and drawings, and decides when he needs to look. With live vision, every look is a separate vision call (`server/glance.ts`): the model compares two moments and answers with what it sees and how to react.

`AI_PROVIDER=claude` swaps in the Claude Agent SDK for local development with the developer's own Claude plan. It has no tools, and the server refuses to start with it outside `npm run dev`.

## Privacy

- Face and hand tracking runs in your browser. It doesn't score expressions or guess emotions.
- A picture leaves your computer only when he looks, or when you drop one. He looks when you ask, when you say yes to his question, or by himself while live vision is on. Those looks are small pictures, sent only when something changes and at most every 5 seconds. The panel counts them and shows what he noticed. A gesture sends the AI a short description in words, not a picture.
- The conversation and files on the table go to the AI provider with each message. Nothing is saved on disk.
- Speech recognition uses Chrome's built-in service, which sends audio to Google.
- His voice is made on your computer. What he says is not sent anywhere for that.
- The server only accepts connections from your own computer.

## His computer

It runs in Docker on your machine, so you need Docker Desktop for this part only. The first start builds it, which takes a few minutes and about 2 GB.

It is a container without special rights, with limited memory and processor, no access to your files except those you share, and ports that only your machine can reach. It does have internet access. Firefox keeps its own protections on, and saves no passwords. He is told to ask before sending, buying, signing up or deleting anything, and never to type passwords: take control for that. That is an instruction to the AI, not a technical lock, so watch what he does on sites where you are signed in.

The same container can run on another computer, such as a Nebius virtual machine. Open an SSH tunnel to its ports 5900 and 7000, then set `COMPUTER_HOST` and `COMPUTER_TOKEN` in `.env`. Don't open these ports to the internet.

## Next

1. His computer on Nebius AI Cloud, so nobody needs Docker.
2. A demo that judges can open online.
3. PDF and Word files on the table.

## Development

`npm run check` runs type checks, tests and a build.

## Credits

The voices come from the [Piper](https://github.com/rhasspy/piper) project (`en_US-norman-medium`, `fr_FR-tom-medium`) and run with [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx). They are downloaded, not included here, and have their own licenses: the French voice was trained on data under AGPLv3. Tracking uses [MediaPipe](https://ai.google.dev/edge/mediapipe).

MIT license
