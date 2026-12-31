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

- **A face** with eight moods. His mouth moves with his words.
- **Talking**: type, or turn on the microphone and just speak, in English or French. He starts answering before the full reply is ready.
- **Interrupting**: press Escape, click his face, or raise a hand to the camera.
- **Files**: drop or paste pictures, CSV, text and code.
- **Reflexes**: with the camera on, he follows your face, greets you, answers a wave, and understands a raised hand or a thumb. A small view shows what he sees.
- **Looking**: he asks for one picture from your camera or shared screen when he needs it. Every picture he takes appears in the list.
- **Floating**: a small window keeps him above your other apps.

## How Nebius is used

Every answer comes from **Nemotron 3.5 Super VL**, called directly on the **Nebius Token Factory** API in `server/nebius.ts`. It reads the conversation, files and pictures, chooses his mood, and decides when he needs to look.

`AI_PROVIDER=claude` swaps in the Claude Agent SDK for local development with the developer's own Claude plan. It has no tools, and the server refuses to start with it outside `npm run dev`.

## Privacy

- Face and hand tracking runs in your browser. It doesn't score expressions or guess emotions.
- A picture leaves your computer only when he looks, or when you drop one.
- The conversation and files on the table go to the AI provider with each message. Nothing is saved on disk.
- Speech recognition uses Chrome's built-in service, which sends audio to Google.
- The server only accepts connections from your own computer.

## Next

1. His own computer: a Linux desktop you can watch live and take over, running in Nebius AI Cloud, or in Docker for development.
2. A shared folder between you and him.
3. Side jobs he does while you work, then pops up with a question.

## Development

`npm run check` runs type checks, tests and a build.

MIT license
