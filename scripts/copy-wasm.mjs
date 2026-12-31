// Serves MediaPipe's runtime from our own site, so camera frames are handled by local code.
import { cpSync } from 'node:fs';
cpSync('node_modules/@mediapipe/tasks-vision/wasm', 'public/mediapipe', { recursive: true });
