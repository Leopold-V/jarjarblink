export type Lang = 'en' | 'fr';
const LOCALE = { en: 'en-US', fr: 'fr-FR' } as const;

const HEADERS = { 'X-Buddy': '1', 'Content-Type': 'application/json' };

/** Speaks sentences one after another, with a voice made on this computer. */
export class Mouth {
  muted = false;
  onWord: () => void = () => {};
  /** 'own' is his voice, 'system' a voice of this computer when his could not load. */
  private kind: Record<Lang, 'waiting' | 'own' | 'system'> = { en: 'waiting', fr: 'waiting' };
  private ctx: AudioContext | null = null;
  private input: AudioNode | null = null;
  private meter: AnalyserNode | null = null;
  private playing: AudioBufferSourceNode | null = null;
  private queue: Promise<void> = Promise.resolve();
  private run = 0;
  private cancel = new AbortController();

  /** Gets his voice ready. Reports the download, which happens only once per language. */
  async prepare(lang: Lang, onProgress: (percent: number | null) => void) {
    while (this.kind[lang] === 'waiting') {
      const s = await fetch(`/api/voice/${lang}`, { headers: HEADERS }).then((r) => r.json()).catch(() => ({ state: 'failed' })) as { state: string; progress?: number };
      if (s.state === 'ready') this.kind[lang] = 'own';
      else if (s.state === 'failed') this.kind[lang] = 'system';
      else { onProgress(s.progress ?? 0); await new Promise((r) => setTimeout(r, 700)); }
    }
    onProgress(null);
  }

  say(text: string, lang: Lang, onStart: () => void): Promise<void> {
    const run = this.run;
    // Each sentence is prepared while the one before is still playing.
    const sound = this.muted || this.kind[lang] !== 'own' ? Promise.resolve(null) : this.make(text, lang).catch(() => null);
    return (this.queue = this.queue.then(async () => {
      const audio = await sound;
      if (run !== this.run) return;
      onStart();
      if (audio && !this.muted) return this.play(audio);
      if (!this.muted && this.kind[lang] === 'system') return this.system(text, lang);
      return this.silently(text);
    }));
  }

  stop() {
    this.run++;
    this.cancel.abort();
    this.cancel = new AbortController();
    this.queue = Promise.resolve();
    this.hush();
  }
  /** Cuts the sound of the current sentence. */
  hush() {
    try { this.playing?.stop(); } catch { /* already ended */ }
    self.speechSynthesis?.cancel();
  }

  /** Loudness of his voice from low to high tones, or null when nothing is playing. */
  levels(): number[] | null {
    if (!this.meter || !this.playing) return null;
    const bins = new Uint8Array(this.meter.frequencyBinCount);
    this.meter.getByteFrequencyData(bins);
    return Array.from({ length: 11 }, (_, i) => Math.max(0, (Math.max(...bins.subarray(1 + i * 4, 5 + i * 4)) / 255 - .32) / .6));
  }

  private open() {
    if (this.ctx) return this.ctx;
    const ctx = (this.ctx = new AudioContext());
    // Two faint, slightly drifting copies of his voice and a short echo: calm, and not quite human.
    const input = new GainNode(ctx), mix = new GainNode(ctx), comp = new DynamicsCompressorNode(ctx, { threshold: -22, ratio: 3, attack: .004, release: .16 }), out = new GainNode(ctx, { gain: 2.1 }), warm = new BiquadFilterNode(ctx, { type: 'lowshelf', frequency: 210, gain: 2.5 });
    input.connect(new GainNode(ctx, { gain: .72 })).connect(mix);
    for (const [delay, gain, speed, depth] of [[.014, .24, .25, .0004], [.023, .17, .18, .00055]] as const) {
      const copy = new DelayNode(ctx, { delayTime: delay, maxDelayTime: .05 }), drift = new OscillatorNode(ctx, { frequency: speed });
      drift.connect(new GainNode(ctx, { gain: depth })).connect(copy.delayTime);
      drift.start();
      input.connect(copy).connect(new GainNode(ctx, { gain })).connect(mix);
    }
    for (const [delay, gain] of [[.06, .13], [.095, .075]] as const) mix.connect(new DelayNode(ctx, { delayTime: delay })).connect(new GainNode(ctx, { gain })).connect(comp);
    this.meter = new AnalyserNode(ctx, { fftSize: 512, smoothingTimeConstant: .45 });
    mix.connect(comp).connect(warm).connect(out).connect(ctx.destination);
    comp.connect(this.meter);
    this.input = input;
    return ctx;
  }
  private async make(text: string, lang: Lang) {
    const r = await fetch('/api/speak', { method: 'POST', headers: HEADERS, body: JSON.stringify({ text, language: lang }), signal: this.cancel.signal });
    if (!r.ok) throw new Error('no voice');
    return this.open().decodeAudioData(await r.arrayBuffer());
  }
  private async play(audio: AudioBuffer) {
    const ctx = this.open();
    if (ctx.state === 'suspended') await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 400))]);
    const s = new AudioBufferSourceNode(ctx, { buffer: audio });
    s.connect(this.input!);
    this.playing = s;
    await new Promise<void>((done) => {
      const guard = setTimeout(done, audio.duration * 1100 + 1500);
      s.onended = () => { clearTimeout(guard); done(); };
      s.start();
    });
    if (this.playing === s) this.playing = null;
  }
  private silently(text: string): Promise<void> {
    const run = this.run, end = performance.now() + Math.min(9000, 500 + text.length * 55);
    return new Promise((done) => {
      const t = setInterval(() => { if (run !== this.run || performance.now() > end) { clearInterval(t); done(); } else this.onWord(); }, 230);
    });
  }
  private system(text: string, lang: Lang): Promise<void> {
    const voices = self.speechSynthesis?.getVoices().filter((v) => v.lang.replace('_', '-').startsWith(lang)) ?? [];
    if (!voices.length) return this.silently(text);
    return new Promise((done) => {
      const u = new SpeechSynthesisUtterance(text);
      u.voice = voices.find((v) => /\b(guy|david|mark|ryan|george|paul|henri|daniel|thomas)\b|english male/i.test(v.name)) ?? voices[0]!;
      u.lang = u.voice.lang;
      u.pitch = .85;
      u.onboundary = () => this.onWord();
      // Some voices never report the end, so don't wait forever.
      const guard = setTimeout(done, text.length * 165 + 5000);
      u.onend = u.onerror = () => { clearTimeout(guard); done(); };
      speechSynthesis.speak(u);
    });
  }
}

type Recognition = EventTarget & {
  lang: string; interimResults: boolean; continuous: boolean;
  start(): void; stop(): void; abort(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};
const Recognizer = (self as unknown as Record<string, new () => Recognition>).SpeechRecognition ?? (self as unknown as Record<string, new () => Recognition>).webkitSpeechRecognition;

/** Keeps listening until turned off. Pauses while he talks, so he doesn't answer himself. */
export class Ears {
  static available = !!Recognizer;
  on = false;
  private paused = false;
  private rec: Recognition | null = null;
  private lang: Lang = 'en';
  private restarts = 0;
  onPartial: (text: string) => void = () => {};
  onSentence: (text: string) => void = () => {};
  onProblem: (code: 'denied' | 'offline' | 'failed') => void = () => {};

  start(lang: Lang) { this.lang = lang; this.on = true; this.restarts = 0; this.listen(); }
  stop() { this.on = false; this.rec?.abort(); this.rec = null; }
  pause() { this.paused = true; this.rec?.abort(); this.rec = null; }
  resume() { this.paused = false; this.listen(); }

  private listen() {
    if (!this.on || this.paused || this.rec || !Recognizer) return;
    const r = (this.rec = new Recognizer());
    r.lang = LOCALE[this.lang];
    r.interimResults = true;
    r.continuous = false;
    let heard = '', final = '';
    r.onresult = (e) => {
      heard = final = '';
      for (const x of Array.from(e.results)) { heard += x[0]!.transcript; if (x.isFinal) final += x[0]!.transcript; }
      this.restarts = 0;
      if (this.rec === r) this.onPartial(heard);
    };
    r.onerror = (e) => {
      if (this.rec !== r) return;
      const code = /not-allowed|service|audio-capture/.test(e.error) ? 'denied' : e.error === 'network' ? 'offline' : null;
      if (code) { this.on = false; this.onProblem(code); }
    };
    r.onend = () => {
      if (this.rec !== r) return;
      this.rec = null;
      const said = (final || heard).trim();
      if (said) this.onSentence(said);
      // Chrome stops after a silence: start again, but not in a tight loop if it keeps failing.
      if (this.on && !this.paused) setTimeout(() => this.listen(), Math.min(3000, 150 * ++this.restarts));
    };
    try { r.start(); } catch { this.rec = null; this.on = false; this.onProblem('failed'); }
  }
}

/** Measures how loud you are, so his eyes react to your voice. Nothing is recorded. */
export async function loudness(onLevel: (level: number) => void): Promise<() => void> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const ctx = new AudioContext();
  const an = ctx.createAnalyser();
  an.fftSize = 512;
  ctx.createMediaStreamSource(stream).connect(an);
  const data = new Float32Array(an.fftSize);
  const timer = setInterval(() => {
    an.getFloatTimeDomainData(data);
    let sum = 0;
    for (const v of data) sum += v * v;
    onLevel(Math.min(1, Math.sqrt(sum / data.length) * 9));
  }, 50);
  return () => { clearInterval(timer); stream.getTracks().forEach((t) => t.stop()); void ctx.close(); };
}
