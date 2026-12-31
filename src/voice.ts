export type Lang = 'en' | 'fr';
const LOCALE = { en: 'en-US', fr: 'fr-FR' } as const;

/** Speaks sentences one after another with the voices of this computer. */
export class Mouth {
  muted = false;
  speaking = false;
  onWord: () => void = () => {};
  private queue: Promise<void> = Promise.resolve();
  private run = 0;

  say(text: string, lang: Lang, onStart: () => void): Promise<void> {
    const run = this.run;
    return (this.queue = this.queue.then(() => {
      if (run !== this.run) return;
      onStart();
      this.speaking = true;
      return this.one(text, lang).finally(() => {
        if (run === this.run) this.speaking = false;
      });
    }));
  }

  stop() {
    this.run++;
    this.speaking = false;
    this.queue = Promise.resolve();
    self.speechSynthesis?.cancel();
  }

  private one(text: string, lang: Lang): Promise<void> {
    const run = this.run;
    const silent = Math.min(9000, 500 + text.length * 55);
    return new Promise((done) => {
      const voices = self.speechSynthesis?.getVoices().filter((v) => v.lang.replace('_', '-').startsWith(lang)) ?? [];
      if (this.muted || !voices.length) {
        const words = setInterval(() => (run === this.run ? this.onWord() : finish()), 260);
        const finish = () => { clearInterval(words); clearTimeout(end); done(); };
        const end = setTimeout(finish, silent);
        return;
      }
      const u = new SpeechSynthesisUtterance(text);
      u.lang = LOCALE[lang];
      u.voice = voices.find((v) => /natural|google/i.test(v.name)) ?? voices[0]!;
      u.rate = 1.05;
      u.onboundary = () => this.onWord();
      // Some voices never report the end, so don't wait forever.
      const guard = setTimeout(() => done(), silent * 3 + 4000);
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
