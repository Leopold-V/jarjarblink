import type { FaceLandmarker, GestureRecognizer } from '@mediapipe/tasks-vision';
import { toJpeg } from './files.ts';

const MODELS = 'https://storage.googleapis.com/mediapipe-models';
export type Sight = { face: { x: number; y: number; facing: boolean } | null; sign: string };

async function open(stream: MediaStream): Promise<HTMLVideoElement> {
  const v = document.createElement('video');
  v.muted = v.playsInline = true;
  v.srcObject = stream;
  await v.play();
  return v;
}
const still = (v: HTMLVideoElement | null, max: number) => (v?.videoWidth ? toJpeg(v, v.videoWidth, v.videoHeight, max) : null);

/** His reflexes: finds your face and hand signs inside this browser. No picture leaves it. */
export class Camera {
  on = false;
  private video: HTMLVideoElement | null = null;
  private view: Window = window;
  private timer = 0;
  private tick: (() => void) | null = null;
  private faces: FaceLandmarker | null = null;
  private hands: GestureRecognizer | null = null;

  /** Resolves with false when the picture works but tracking could not load. */
  async start(onSight: (s: Sight) => void): Promise<boolean> {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' } });
    this.video = await open(stream);
    this.on = true;
    try {
      if (!this.faces || !this.hands) {
        const { FilesetResolver, FaceLandmarker, GestureRecognizer } = await import('@mediapipe/tasks-vision');
        const files = await FilesetResolver.forVisionTasks('/mediapipe');
        // Expression scores stay off on purpose: he follows your face, he doesn't judge it.
        this.faces = await FaceLandmarker.createFromOptions(files, {
          baseOptions: { modelAssetPath: `${MODELS}/face_landmarker/face_landmarker/float16/1/face_landmarker.task` },
          runningMode: 'VIDEO', numFaces: 1, outputFaceBlendshapes: false,
        });
        this.hands = await GestureRecognizer.createFromOptions(files, {
          baseOptions: { modelAssetPath: `${MODELS}/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task` },
          runningMode: 'VIDEO', numHands: 1,
        });
      }
    } catch (e) {
      console.warn('Tracking could not load', e);
      return false;
    }
    if (!this.on) return true;
    this.tick = () => {
      if (!this.video?.videoWidth) return;
      const now = performance.now();
      const p = this.faces!.detectForVideo(this.video, now).faceLandmarks[0];
      const g = this.hands!.recognizeForVideo(this.video, now).gestures[0]?.[0];
      let face: Sight['face'] = null;
      if (p) {
        const nose = p[1]!, left = p[234]!, right = p[454]!;
        // Nose near the middle of the cheeks means you are turned towards the screen.
        const turn = (nose.x - left.x) / (right.x - left.x || 1);
        face = { x: -(nose.x * 2 - 1), y: nose.y * 2 - 1, facing: turn > 0.3 && turn < 0.7 };
      }
      onSight({ face, sign: g && g.score > 0.6 && g.categoryName !== 'None' ? g.categoryName : '' });
    };
    this.moveTo(this.view);
    return true;
  }

  /** Runs the tracking from the window you can see, because hidden tabs are slowed down. */
  moveTo(view: Window) {
    this.view.clearInterval(this.timer);
    this.view = view;
    if (this.on && this.tick) this.timer = view.setInterval(this.tick, 120);
  }

  stop() {
    this.on = false;
    this.view.clearInterval(this.timer);
    this.tick = null;
    (this.video?.srcObject as MediaStream | null)?.getTracks().forEach((t) => t.stop());
    this.video = null;
  }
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
  snapshot() { return still(this.video, 1568); }
}
