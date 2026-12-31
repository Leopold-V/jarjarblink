import { LINE, SPARK, WAKE } from './face.ts';

/** All his sounds are made on the spot with one instrument: struck glass, breath and warm tones in the same echo. */
const note = (n: number) => 440 * 2 ** ((n - 69) / 12);
export const CHIME = WAKE / 1000 + 3.4;
type Instrument = ReturnType<typeof instrument>;

export function instrument(ctx: BaseAudioContext, to: AudioNode = ctx.destination) {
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
  out.connect(new DynamicsCompressorNode(ctx, { threshold: -14, ratio: 4 })).connect(to);

  const tone = (f: number, start: number, attack: number, hold: number, fade: number, level: number, pan = 0, type: OscillatorType = 'sine') => {
    const o = new OscillatorNode(ctx, { frequency: f, type }), g = new GainNode(ctx, { gain: 0 }), t = start;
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
  const hiss = new AudioBuffer({ length: ctx.sampleRate, sampleRate: ctx.sampleRate }), h = hiss.getChannelData(0);
  for (let i = 0; i < h.length; i++) h[i] = Math.random() * 2 - 1;
  /** A breath of air that rises or falls */
  const air = (start: number, time: number, from: number, to: number, level: number) => {
    const s = new AudioBufferSourceNode(ctx, { buffer: hiss, loop: true }), band = new BiquadFilterNode(ctx, { type: 'bandpass', Q: 3.5, frequency: from }), breath = new GainNode(ctx, { gain: 0 });
    band.frequency.setValueAtTime(from, start);
    band.frequency.exponentialRampToValueAtTime(to, start + time);
    breath.gain.setValueAtTime(0, start);
    breath.gain.linearRampToValueAtTime(level, start + time * .85);
    breath.gain.setTargetAtTime(0, start + time * .9, .1);
    s.connect(band).connect(breath).connect(dry);
    s.start(start);
    s.stop(start + time + .9);
  };
  /** A tone that slides from one note to another */
  const slide = (from: number, to: number, start: number, time: number, level: number, pan = 0, type: OscillatorType = 'sine', fade = .5) => {
    const o = tone(note(from), start, time * .8, .05, fade, level, pan, type);
    o.frequency.setValueAtTime(note(from), start);
    o.frequency.exponentialRampToValueAtTime(note(to), start + time);
    return o;
  };
  const warm = (n: number, start: number, level: number, attack = .32, fade = 2.2) => {
    for (const side of [-1, 1]) tone(note(n), start, attack, .45 * attack / .32, fade, level, side * .3, n < 48 ? 'triangle' : 'sine').detune.value = side * 5;
  };
  return { tone, glass, air, slide, warm };
}

/** What each sound is made of. t is when it starts. */
export const SOUNDS = {
  /** A spark, a line that stretches, a warm chord while he winds up, and one glass note for each eye. */
  wake: ({ glass, air, slide, warm }: Instrument, t: number) => {
    const spark = t + SPARK / 1000, line = t + LINE / 1000, wake = t + WAKE / 1000;
    glass(90, t + .02, .1, 0);
    air(spark - .2, line - spark + .25, 500, 4200, .11);
    for (const side of [-1, 1]) slide(50, 62, spark, line - spark, .09, side * .5, 'triangle').detune.value = side * 7;
    [38, 45, 50, 54, 64].forEach((n, i) => warm(n, line + i * .09, [.12, .1, .085, .065, .035][i]!));
    glass(78, wake + .02, .13, -.35);
    glass(81, wake + .17, .15, .35);
  },
  /** He starts to listen or to see: two notes up. When he stops: two notes down. */
  on: ({ glass }: Instrument, t: number) => { glass(78, t, .09, -.25); glass(85, t + .1, .1, .25); },
  off: ({ glass }: Instrument, t: number) => { glass(81, t, .07, .25); glass(74, t + .1, .08, -.25); },
  /** The view grows or shrinks */
  grow: ({ air, slide, glass }: Instrument, t: number) => { air(t, .32, 600, 3600, .07); slide(57, 69, t, .3, .07); glass(81, t + .28, .05, .2); },
  shrink: ({ air, slide, glass }: Instrument, t: number) => { air(t, .3, 3400, 600, .06); slide(69, 57, t, .28, .07); glass(74, t + .26, .05, -.2); },
  /** You call him, or send him away */
  call: ({ glass }: Instrument, t: number) => { glass(74, t, .08, -.3); glass(81, t + .07, .09, .1); glass(86, t + .14, .07, .3); },
  leave: ({ glass, slide }: Instrument, t: number) => { slide(66, 50, t, .4, .07); glass(81, t, .07, .2); glass(74, t + .11, .06, 0); glass(69, t + .22, .05, -.2); },
  /** A file lands on the table, like a drop in water */
  drop: ({ slide, glass }: Instrument, t: number) => { slide(88, 69, t, .05, .1, 0, 'sine', .15); slide(74, 86, t + .07, .06, .09, 0, 'sine', .3); glass(81, t + .16, .06, .2); },
  /** You touch him */
  touch: ({ slide }: Instrument, t: number) => { slide(79 + Math.random() * 5, 91, t, .045, .09, Math.random() * .6 - .3, 'sine', .25); },
  /** You take hold of him, let go, or he meets the edge of the screen */
  lift: ({ slide }: Instrument, t: number) => { slide(62, 76, t, .12, .07, -.1, 'sine', .25); },
  /** Your hand in the air has a firm hold of him */
  lock: ({ glass, tone, warm }: Instrument, t: number) => { tone(note(98), t, .001, .004, .05, .1); tone(note(103), t + .055, .001, .006, .06, .13); glass(86, t + .06, .08, 0); warm(50, t + .05, .1, .012, .35); },
  land: ({ slide, warm }: Instrument, t: number) => { slide(74, 60, t, .1, .07, .1, 'sine', .3); warm(45, t + .06, .08, .02, .5); },
  /** Thrown across the screen */
  throw: ({ air, slide }: Instrument, t: number) => { air(t, .38, 900, 3800, .13); slide(66, 83, t, .22, .06, -.3, 'sine', .3); slide(83, 71, t + .22, .4, .045, .3, 'sine', .4); },
  bump: ({ warm, glass }: Instrument, t: number) => { warm(43, t, .11, .01, .35); glass(83, t, .035, Math.random() - .5); },
  /** Shaken too much */
  dizzy: ({ slide }: Instrument, t: number) => { for (let i = 0; i < 6; i++) slide(76 - i * 2, 70 - i * 2, t + i * .13, .11, .05, Math.sin(i * 1.4) * .6, 'sine', .3); },
  /** Four seconds of his own little tune, for the horns */
  dance: ({ warm, glass, air }: Instrument, t: number) => {
    const beat = .26, bass = [38, 0, 38, 45, 41, 0, 43, 45], tune = [74, 77, 0, 81, 79, 0, 77, 74, 72, 74, 0, 77, 81, 84, 0, 86];
    for (let i = 0; i < 16; i++) {
      if (bass[i % 8]) warm(bass[i % 8]!, t + i * beat, .12, .012, .4);
      if (tune[i]) glass(tune[i]!, t + i * beat, .085, i % 2 ? .3 : -.3);
      if (i % 2) air(t + i * beat, .05, 5200, 7000, .035);
    }
  },
  sent: ({ glass }: Instrument, t: number) => { glass(86, t, .06, .15); },
  /** A job on his computer: he starts, has a question, is done, or it did not work out */
  start: ({ warm, glass }: Instrument, t: number) => { warm(50, t, .08, .08, 1); warm(57, t + .1, .07, .08, 1); glass(74, t + .2, .07, .2); },
  ask: ({ glass, warm }: Instrument, t: number) => { warm(57, t, .05, .1, 1); glass(76, t, .09, -.2); glass(83, t + .16, .1, .2); },
  done: ({ glass, warm }: Instrument, t: number) => { warm(50, t, .08, .1, 1.6); warm(57, t, .06, .1, 1.6); [74, 78, 81, 86].forEach((n, i) => glass(n, t + i * .085, .085, i * .2 - .3)); },
  trouble: ({ warm }: Instrument, t: number) => { warm(56, t, .1, .05, .7); warm(53, t + .17, .1, .06, 1.1); },
} satisfies Record<string, (i: Instrument, t: number) => void>;
export type Sound = keyof typeof SOUNDS;

export class Sounds {
  muted = false;
  /** 1 is normal, 0 is silent */
  volume = 1;
  private level: GainNode | null = null;
  private ctx: AudioContext | null = null;
  private made: Instrument | null = null;
  private idle = 0;
  private last: { name: Sound | null; at: number } = { name: null, at: 0 };

  /** Stays silent if the browser still wants a click before any sound. */
  play(name: Sound, evenMuted = false) {
    const now = performance.now();
    if (this.volume === 0 || (this.muted && !evenMuted) || (this.last.name === name && now - this.last.at < 150)) return;
    this.last = { name, at: now };
    const ctx = (this.ctx ??= new AudioContext()), made = (this.made ??= instrument(ctx, (this.level ??= new GainNode(ctx))));
    if (this.level!.gain.value !== this.volume) this.level!.gain.value = this.volume;
    this.level!.connect(ctx.destination);
    clearTimeout(this.idle);
    if (ctx.state !== 'running') void ctx.resume().catch(() => {});
    const start = () => {
      if (ctx.state === 'running') SOUNDS[name](made, ctx.currentTime + .02);
      else if (performance.now() - now < 250) setTimeout(start, 15);
    };
    start();
    // Between sounds the audio rests, so it uses nothing.
    this.idle = window.setTimeout(() => void ctx.suspend(), CHIME * 1000 + 500);
  }
}
