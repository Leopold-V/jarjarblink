export type Lang = 'en' | 'fr';

const HEADERS = { 'X-Buddy': '1', 'Content-Type': 'application/json' };

/** Speaks sentences one after another, with a voice made on this computer. */
export class Mouth {
  muted = false;
  /** How fast he speaks, 1 is normal */
  pace = 1;
  private loudness = 1;
  private out: GainNode | null = null;
  set volume(v: number) { this.loudness = v; this.level(); }
  private low = false;
  /** He lowers his voice while you talk over him. */
  duck(on: boolean) { if (on !== this.low) { this.low = on; this.level(); } }
  private held = false;
  /** He falls silent in the middle of a word, and can go on from there. */
  hold(on: boolean) {
    if (on === this.held || (on && !this.playing)) return;
    this.held = on;
    void (on ? this.ctx?.suspend() : this.ctx?.resume());
  }
  private level() { if (this.out) this.out.gain.setTargetAtTime(2.1 * this.loudness * (this.low ? .25 : 1), this.ctx!.currentTime, .05); }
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

  /** ready: what he waits for before this sentence, such as being next to what it is about */
  say(text: string, lang: Lang, onStart: () => void, ready: () => Promise<unknown> = async () => {}): Promise<void> {
    const run = this.run;
    // Each sentence is prepared while the one before is still playing.
    const sound = this.muted || this.kind[lang] !== 'own' ? Promise.resolve(null) : this.make(text, lang).catch(() => null);
    return (this.queue = this.queue.then(async () => {
      const audio = await sound;
      if (run !== this.run) return;
      await ready();
      if (run !== this.run) return;
      onStart();
      if (audio && !this.muted) return this.play(audio);
      if (!this.muted && this.kind[lang] === 'system') return this.system(text, lang);
      return this.silently(text);
    }));
  }

  stop() {
    this.duck(false);
    this.hold(false);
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
    const input = new GainNode(ctx), mix = new GainNode(ctx), comp = new DynamicsCompressorNode(ctx, { threshold: -22, ratio: 3, attack: .004, release: .16 }), out = (this.out = new GainNode(ctx, { gain: 2.1 * this.loudness })), warm = new BiquadFilterNode(ctx, { type: 'lowshelf', frequency: 210, gain: 2.5 });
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
    const r = await fetch('/api/speak', { method: 'POST', headers: HEADERS, body: JSON.stringify({ text, language: lang, pace: this.pace }), signal: this.cancel.signal });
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
      // In case the end is never reported. The time he is held does not count.
      let left = audio.duration * 1100 + 1500;
      const guard = setInterval(() => { if (!this.held && (left -= 250) <= 0) { clearInterval(guard); done(); } }, 250);
      s.onended = () => { clearInterval(guard); done(); };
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
      u.rate = this.pace;
      u.volume = Math.min(1, this.loudness);
      u.onboundary = () => this.onWord();
      // Some voices never report the end, so don't wait forever.
      const guard = setTimeout(done, text.length * 165 + 5000);
      u.onend = u.onerror = () => { clearTimeout(guard); done(); };
      speechSynthesis.speak(u);
    });
  }
}

/**
 * Hears you. The sound goes to the part of the app that runs on this computer, which turns it into text.
 * It works in every browser and in the desktop app, and nothing is sent to an online service.
 */
export class Ears {
  on = false;
  private paused = false;
  private ready = false;
  private early: Float32Array<ArrayBuffer>[] = [];
  private socket: WebSocket | null = null;
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  onTalking: (talking: boolean) => void = () => {};
  onSentence: (text: string) => void = () => {};
  onLevel: (level: number) => void = () => {};
  onProblem: (code: 'denied' | 'failed') => void = () => {};
  onReady: () => void = () => {};
  /** Reports the download, which happens only once. */
  onProgress: (percent: number) => void = () => {};

  async start() {
    this.on = true;
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    } catch { this.stop(); this.onProblem('denied'); return; }
    // The browser converts the microphone to the 16,000 samples per second he understands.
    const ctx = (this.ctx = new AudioContext({ sampleRate: 16000 }));
    await ctx.audioWorklet.addModule('/microphone.js');
    if (!this.on || !this.stream) { this.stop(); return; }
    const tap = new AudioWorkletNode(ctx, 'microphone');
    ctx.createMediaStreamSource(this.stream).connect(tap);
    tap.port.onmessage = (e: MessageEvent<Float32Array<ArrayBuffer>>) => {
      let sum = 0;
      for (const v of e.data) sum += v * v;
      if (!this.paused) this.onLevel(Math.min(1, Math.sqrt(sum / e.data.length) * 9));
      if (this.paused) return;
      if (this.ready && this.socket?.readyState === WebSocket.OPEN) { this.socket.send(e.data); return; }
      // What you say while he is getting ready is kept: 47 blocks are about three seconds.
      this.early.push(e.data);
      if (this.early.length > 47) this.early.shift();
    };
    while (this.on) {
      const s = await fetch('/api/hearing', { headers: HEADERS }).then((r) => r.json()).catch(() => ({ state: 'failed' })) as { state: string; progress?: number };
      if (s.state === 'failed') { this.stop(); this.onProblem('failed'); return; }
      if (s.state === 'ready') break;
      this.onProgress(s.progress ?? 0);
      await new Promise((r) => setTimeout(r, 700));
    }
    if (!this.on) return;
    this.connect();
  }
  private connect() {
    const ws = (this.socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/listen`));
    ws.onmessage = (e) => {
      if (this.socket !== ws) return;
      const m = JSON.parse(String(e.data)) as { ready?: boolean; talking?: boolean; text?: string };
      if (m.ready) {
        this.ready = true;
        for (const part of this.early.splice(0)) ws.send(part);
        this.onReady();
      }
      if (m.talking !== undefined) this.onTalking(m.talking);
      // Something said just before he started to speak still counts, his own voice does not.
      if (m.text && !this.paused) this.onSentence(m.text);
    };
    ws.onclose = () => { if (this.socket === ws) this.ready = false; if (this.on && this.socket === ws) setTimeout(() => { if (this.on && this.socket === ws) this.connect(); }, 1000); };
  }
  stop() {
    this.on = this.ready = false;
    this.early = [];
    const ws = this.socket;
    this.socket = null;
    ws?.close();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
  }
  /** Off: he hears nothing while he thinks or talks. On: he hears you, and `judge` keeps his own voice out. */
  cut = true;
  pause() { if (this.cut) return; this.paused = true; this.early = []; if (this.socket?.readyState === WebSocket.OPEN) this.socket.send('reset'); }
  resume() { this.paused = false; }
}
