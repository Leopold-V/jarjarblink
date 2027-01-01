import type { FaceLandmarker, GestureRecognizer } from '@mediapipe/tasks-vision';
import { toJpeg } from './files.ts';

const MODELS = 'https://storage.googleapis.com/mediapipe-models';
/** Faces and hands are checked in turn, so each sight carries only one of them. */
export type Sight =
  | { kind: 'face'; face: { x: number; y: number; facing: boolean; turn: number; pitch: number; tilt: number; size: number;
      /** The whole face: its middle, and half its width and height */ box?: { x: number; y: number; w: number; h: number };
      /** What mouth and eyes do, from 0 to 1. up and side: where the eyes turn, from -1 to 1. Used for a moment, then forgotten. */ looks?: { smile: number; jaw: number; up: number; side: number } } | null }
  | { kind: 'hand'; hand: { x: number; y: number; size: number } | null; sign: string; /** Fingers stretched out, without the thumb */ fingers: number;
      /** How certain the sign is, from 0 to 1 */ score?: number; /** The knuckles are above the wrist */ up?: boolean }
  | { kind: 'motion'; x: number; y: number };
export type Tracking = { face: boolean; hands: boolean };

async function open(stream: MediaStream): Promise<HTMLVideoElement> {
  const v = document.createElement('video');
  v.muted = v.playsInline = true;
  v.srcObject = stream;
  await v.play();
  return v;
}
const still = (v: HTMLVideoElement | null, max: number) => (v?.videoWidth ? toJpeg(v, v.videoWidth, v.videoHeight, max) : null);

/** A finger is stretched when its tip is further from the wrist than its middle joint, whichever way the hand is turned. */
function stretched(p: { x: number; y: number }[]) {
  const far = (i: number) => Math.hypot(p[i]!.x - p[0]!.x, (p[i]!.y - p[0]!.y) * .75);
  return [8, 12, 16, 20].filter((tip) => far(tip) > far(tip - 2) * 1.12).length;
}

/** His reflexes: finds your face and hand signs inside this browser. No picture leaves it. */
export class Camera {
  on = false;
  /** While your hand carries him, only the hand matters: it is followed twice as often. */
  follow = false;
  private video: HTMLVideoElement | null = null;
  private view: Window = window;
  private timer = 0;
  private tick: (() => void) | null = null;
  private faces: FaceLandmarker | null = null;
  private hands: GestureRecognizer | null = null;

  /** Resolves with what he can follow. Pictures still work when tracking could not load. */
  async start(onSight: (s: Sight) => void): Promise<Tracking> {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, frameRate: { ideal: 60 }, facingMode: 'user' } });
    this.video = await open(stream);
    this.on = true;
    await this.load();
    if (!this.on) return { face: false, hands: false };
    let handsNext = false, ran = 0, frame = -1, count = 0;
    this.found = false;
    this.since = performance.now();
    this.tick = () => {
      // Every new picture counts while he is carried. Otherwise 30 a second are plenty, and leave the computer in peace.
      const wait = this.follow ? 0 : 30;
      if (!this.video?.videoWidth || this.video.currentTime === frame || performance.now() - ran < wait) return;
      ran = performance.now();
      frame = this.video.currentTime;
      if (!this.follow && ++count % 3 === 0) { const m = this.motion(this.video); if (m) onSight(m); }
      this.checkCard();
      handsNext = this.follow && this.hands ? true : this.faces ? !handsNext && !!this.hands : true;
      if (this.busy || (!this.faces && !this.hands)) return;
      const now = performance.now();
      if (handsNext) {
        const r = this.hands!.recognizeForVideo(this.video, now), g = r.gestures[0]?.[0], points = r.landmarks[0], palm = points?.[9];
        if (palm) this.found = true;
        // The middle of the palm moves less than any single point when the hand closes or turns.
        const middle = points && [0, 5, 9, 13, 17].map((i) => points[i]!).reduce((a, p) => ({ x: a.x + p.x / 5, y: a.y + p.y / 5 }), { x: 0, y: 0 });
        const xs = points?.map((p) => p.x) ?? [], ys = points?.map((p) => p.y) ?? [];
        const wrist = points?.[0];
        onSight({ kind: 'hand', score: g?.score ?? 0, up: !!wrist && !!palm && (wrist.y - palm.y) * .75 > Math.abs(wrist.x - palm.x) * .6, fingers: points ? stretched(points) : 0, hand: middle ? { x: -(middle.x * 2 - 1), y: middle.y * 2 - 1, size: Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) } : null, sign: g && g.score > 0.5 && g.categoryName !== 'None' ? g.categoryName : '' });
      } else {
        const r = this.faces!.detectForVideo(this.video, now), p = r.faceLandmarks[0];
        if (!p) return onSight({ kind: 'face', face: null });
        this.found = true;
        const nose = p[1]!, left = p[234]!, right = p[454]!, top = p[10]!, chin = p[152]!;
        // Nose near the middle of the cheeks means you are turned towards the screen.
        const turn = (nose.x - left.x) / (right.x - left.x || 1);
        const shape = new Map(r.faceBlendshapes[0]?.categories.map((c) => [c.categoryName, c.score])), both = (a: string, b = a) => ((shape.get(`${a}Left`) ?? 0) + (shape.get(`${b}Right`) ?? 0)) / 2;
        // Cheeks are left out: this model always gives 0 for them, even in a broad smile.
        const looks = shape.size ? { smile: both('mouthSmile'), jaw: shape.get('jawOpen') ?? 0, up: both('eyeLookUp') - both('eyeLookDown'), side: both('eyeLookOut', 'eyeLookIn') - both('eyeLookIn', 'eyeLookOut') } : undefined;
        onSight({ kind: 'face', face: { looks, box: { x: -(left.x + right.x - 1), y: top.y + chin.y - 1, w: Math.abs(right.x - left.x), h: Math.abs(chin.y - top.y) }, x: -(nose.x * 2 - 1), y: nose.y * 2 - 1, facing: turn > 0.3 && turn < 0.7, turn,
          pitch: (nose.y - top.y) / (chin.y - top.y || 1), tilt: -Math.atan2((right.y - left.y) * .75, right.x - left.x) * 57.3, size: Math.abs(right.x - left.x) } });
      }
    };
    this.moveTo(this.view);
    return { face: !!this.faces, hands: !!this.hands };
  }

  private card: 'GPU' | 'CPU' = 'GPU';
  private found = false;
  private since = 0;
  private busy = false;

  /** Some graphics drivers run the tracking but find nothing. After a while, try the slower, safer way. */
  private checkCard() {
    if (this.card === 'CPU' || this.found || this.busy || performance.now() - this.since < 9000) return;
    console.warn('Nothing found with the graphics card: switching tracking to the processor');
    this.card = 'CPU';
    this.faces?.close(); this.hands?.close();
    this.faces = this.hands = null;
    void this.load();
  }

  private async load() {
    if ((this.faces && this.hands) || this.busy) return;
    this.busy = true;
    try {
      const { FilesetResolver, FaceLandmarker, GestureRecognizer } = await import('@mediapipe/tasks-vision');
      const files = await FilesetResolver.forVisionTasks('/mediapipe');
      const attempt = async <T>(what: string, make: (delegate: 'GPU' | 'CPU') => Promise<T>): Promise<T | null> => {
        if (this.card === 'GPU') try { return await make('GPU'); } catch { /* try the processor */ }
        try { return await make('CPU'); } catch (e) { console.warn(`${what} tracking could not load`, e); return null; }
      };
      // How mouth and eyes move is used on this computer to notice a smile or a look aside (src/person.ts). It is never kept or sent.
      this.faces ??= await attempt('Face', (delegate) => FaceLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: `${MODELS}/face_landmarker/face_landmarker/float16/1/face_landmarker.task`, delegate },
        runningMode: 'VIDEO', numFaces: 1, outputFaceBlendshapes: true,
      }));
      this.hands ??= await attempt('Hand', (delegate) => GestureRecognizer.createFromOptions(files, {
        baseOptions: { modelAssetPath: `${MODELS}/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task`, delegate },
        runningMode: 'VIDEO', numHands: 1, minHandDetectionConfidence: .35, minHandPresenceConfidence: .35, minTrackingConfidence: .3,
      }));
      // The first picture takes seconds while the graphics card prepares. Better now than once he looks awake.
      const blank = Object.assign(document.createElement('canvas'), { width: 64, height: 48 });
      blank.getContext('2d')!.fillRect(0, 0, 64, 48);
      this.faces?.detectForVideo(blank, performance.now());
      await new Promise((r) => setTimeout(r, 30));
      this.hands?.recognizeForVideo(blank, performance.now());
    } catch (e) {
      console.warn('Tracking could not load', e);
    }
    this.busy = false;
  }

  private small = Object.assign(document.createElement('canvas'), { width: 32, height: 24 });
  private before: Uint8Array | null = null;
  /** Finds where something moves, even if it is neither a face nor a hand. */
  private motion(v: HTMLVideoElement): Sight | null {
    const g = this.small.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(v, 0, 0, 32, 24);
    const d = g.getImageData(0, 0, 32, 24).data, now = new Uint8Array(768);
    let x = 0, y = 0, n = 0;
    for (let i = 0; i < 768; i++) {
      now[i] = (d[i * 4]! + d[i * 4 + 1]! * 2 + d[i * 4 + 2]!) >> 2;
      if (this.before && Math.abs(now[i]! - this.before[i]!) > 26) { x += i % 32; y += Math.floor(i / 32); n++; }
    }
    this.before = now;
    // Everything changing at once is the light or the camera itself, not a movement.
    return n > 22 && n < 420 ? { kind: 'motion', x: -(x / n / 16 - 1), y: y / n / 12 - 1 } : null;
  }

  /** Runs the tracking from the window you can see, because hidden tabs are slowed down. */
  moveTo(view: Window) {
    this.view.clearInterval(this.timer);
    this.view = view;
    if (this.on && this.tick) this.timer = view.setInterval(this.tick, 8);
  }

  stop() {
    this.on = false;
    this.view.clearInterval(this.timer);
    this.tick = null;
    (this.video?.srcObject as MediaStream | null)?.getTracks().forEach((t) => t.stop());
    this.video = null;
  }
  get picture() { return this.video; }
  /** A smaller picture for his own quick looks */
  glimpse() { return still(this.video, 512); }
  get stream() { return this.video?.srcObject as MediaStream | null; }
  snapshot() { return still(this.video, 768); }
}

export class SharedScreen {
  private video: HTMLVideoElement | null = null;
  get on() { return !!this.video; }
  async start(onEnd: () => void) {
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
    this.video = await open(stream);
    stream.getVideoTracks()[0]?.addEventListener('ended', () => { this.stop(); onEnd(); });
  }
  stop() {
    (this.video?.srcObject as MediaStream | null)?.getTracks().forEach((t) => t.stop());
    this.video = null;
  }
  get picture() { return this.video; }
  glimpse() { return still(this.video, 1280); }
  snapshot() { return still(this.video, 1568); }
  /** The picture as it is now, to compare with later. It stays on this computer. */
  copy(): HTMLCanvasElement | null {
    const v = this.video;
    if (!v?.videoWidth) return null;
    const c = document.createElement('canvas');
    c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext('2d')!.drawImage(v, 0, 0);
    return c;
  }
  /** One part of the screen in full detail. x and y (0 to 1) are its middle, `part` how much of the screen it covers. */
  closeUp(from: HTMLCanvasElement, x: number, y: number, part: number, mark?: (g: CanvasRenderingContext2D, x: number, y: number) => void) {
    const at = (c: number) => Math.max(0, Math.min(1 - part, c - part / 2)), left = at(x), top = at(y), w = part * from.width, h = part * from.height;
    // Small letters are easier to read when enlarged.
    const scale = Math.min(2, 1120 / Math.max(w, h)), c = document.createElement('canvas');
    c.width = Math.round(w * scale); c.height = Math.round(h * scale);
    const g = c.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(from, left * from.width, top * from.height, w, h, 0, 0, c.width, c.height);
    mark?.(g, (x - left) / part * c.width, (y - top) / part * c.height);
    return { picture: c.toDataURL('image/jpeg', .9), x: left, y: top, width: part, height: part };
  }
}
