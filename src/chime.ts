import { LINE, SPARK, WAKE } from './face.ts';

/**
 * The sound of his awakening, made on the spot and timed with what you see: a spark, a line that stretches,
 * a warm chord while he winds up, and one glass note for each eye.
 */
const note = (n: number) => 440 * 2 ** ((n - 69) / 12);
export const CHIME = WAKE / 1000 + 3.4;

export function chime(ctx: BaseAudioContext, at: number) {
  const out = new GainNode(ctx, { gain: 1.7 }), dry = new GainNode(ctx, { gain: .75 }), wet = new GainNode(ctx, { gain: .5 });
  const length = Math.round(ctx.sampleRate * 2.6), room = new AudioBuffer({ length, numberOfChannels: 2, sampleRate: ctx.sampleRate });
  for (let c = 0; c < 2; c++) {
    const d = room.getChannelData(c);
    let last = 0;
    // An echo that gets darker as it fades
    for (let i = 0; i < length; i++) { const t = i / length; last += (Math.random() * 2 - 1 - last) * (.55 - .45 * t); d[i] = last * (1 - t) ** 3.2; }
  }
  dry.connect(out);
  dry.connect(new ConvolverNode(ctx, { buffer: room })).connect(wet).connect(out);
  out.connect(new DynamicsCompressorNode(ctx, { threshold: -14, ratio: 4 })).connect(ctx.destination);

  const tone = (f: number, start: number, attack: number, hold: number, fade: number, level: number, pan = 0, type: OscillatorType = 'sine') => {
    const o = new OscillatorNode(ctx, { frequency: f, type }), g = new GainNode(ctx, { gain: 0 }), t = at + start;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + attack);
    g.gain.setTargetAtTime(0, t + attack + hold, fade / 4);
    o.connect(g).connect(new StereoPannerNode(ctx, { pan })).connect(dry);
    o.start(t);
    o.stop(t + attack + hold + fade * 1.8);
    return o;
  };
  /** Struck glass: a pure note, with higher ones that die sooner */
  const glass = (n: number, start: number, level: number, pan: number) => {
    for (const [k, l, fade] of [[1, 1, 1.5], [2.004, .22, .8], [3.01, .1, .4], [5.42, .05, .16]] as const) tone(note(n) * k, start, .004, 0, fade, level * l, pan);
  };
  const spark = SPARK / 1000, line = LINE / 1000, wake = WAKE / 1000;

  glass(90, .02, .1, 0);

  // The line stretches: a breath of air and a tone, both rising
  const hiss = new AudioBuffer({ length: ctx.sampleRate, sampleRate: ctx.sampleRate }), h = hiss.getChannelData(0);
  for (let i = 0; i < h.length; i++) h[i] = Math.random() * 2 - 1;
  const air = new AudioBufferSourceNode(ctx, { buffer: hiss, loop: true }), band = new BiquadFilterNode(ctx, { type: 'bandpass', Q: 3.5, frequency: 500 }), breath = new GainNode(ctx, { gain: 0 });
  band.frequency.setValueAtTime(500, at + spark * .5);
  band.frequency.exponentialRampToValueAtTime(4200, at + line + .1);
  breath.gain.setValueAtTime(0, at + spark * .5);
  breath.gain.linearRampToValueAtTime(.11, at + line - .08);
  breath.gain.setTargetAtTime(0, at + line, .13);
  air.connect(band).connect(breath).connect(dry);
  air.start(at);
  air.stop(at + line + 1);
  for (const side of [-1, 1]) {
    const o = tone(note(50), spark, line - spark, .05, .5, .09, side * .5, 'triangle');
    o.detune.value = side * 7;
    o.frequency.setValueAtTime(note(50), at + spark);
    o.frequency.exponentialRampToValueAtTime(note(62), at + line);
  }

  // He winds up: D, A, D, F sharp, E, one after the other
  [38, 45, 50, 54, 64].forEach((n, i) => {
    for (const side of [-1, 1]) tone(note(n), line + i * .09, .32, .45, 2.2, [.12, .1, .085, .065, .035][i]!, side * (.15 + i * .13), i < 2 ? 'triangle' : 'sine').detune.value = side * 5;
  });

  // His eyes open
  glass(78, wake + .02, .13, -.35);
  glass(81, wake + .17, .15, .35);
}

/** Plays it, unless the browser wants a click before any sound. */
export function playChime() {
  const ctx = new AudioContext();
  if (ctx.state === 'suspended') void ctx.resume();
  const from = performance.now();
  const start = () => {
    if (ctx.state === 'running') { chime(ctx, ctx.currentTime + .03); setTimeout(() => void ctx.close(), CHIME * 1000 + 500); }
    else if (performance.now() - from < 250) setTimeout(start, 15);
    else void ctx.close();
  };
  start();
}
