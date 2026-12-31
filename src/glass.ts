/** Draws him: light moving inside a slab of glass. Everything is computed on the graphics card. */
export type EyeShape = { x: number; y: number; w: number; h: number; arch: number; tilt: number; round: number };
export type Scene = {
  eyes: [EyeShape, EyeShape];
  top: number[]; bottom: number[];
  merge: number; power: number;
  fog: number; clear: number;
  hand: { x: number; y: number; glow: number };
  ripples: { x: number; y: number; age: number }[];
  lean: { x: number; y: number };
  voice: number[];
};
export const MAX_RIPPLES = 5, VOICE = 8;

const VERTEX = `attribute vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }`;
const FRAGMENT = `precision highp float;
uniform vec2 R; uniform float T, merge, power, fog, clearR;
uniform vec4 A0, A1; uniform vec3 B0, B1, C1, C2, hand; uniform vec2 lean;
uniform vec3 rip[${MAX_RIPPLES}]; uniform float voice[${VOICE}];

float box(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
float smin(float a, float b, float k){ float h = max(k - abs(a - b), 0.) / k; return min(a, b) - h * h * k * .25; }
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float mist(vec2 p){ return noise(p * 3.) * .5 + noise(p * 7. + 4.) * .3 + noise(p * 19.) * .2; }

// One eye: a rounded bar that can bend into an arch, lean, or close to a line.
float eye(vec2 p, vec4 a, vec3 b){
  p -= a.xy; float c = cos(b.y), s = sin(b.y); p = mat2(c, -s, s, c) * p;
  float t = p.x / a.z; p.y += b.x * (t * t - .45);
  float slope = 2. * b.x * t / a.z;
  return box(p, a.zw, min(a.z, a.w) * b.z) / sqrt(1. + slope * slope * .6);
}
float thread(vec2 p){
  float x = clamp(abs(p.x) / .34, 0., 1.), i = x * ${VOICE - 1}., v = 0., total = 0.;
  for (int k = 0; k < ${VOICE}; k++){ float w = max(0., 1. - abs(i - float(k))); v += voice[k] * w; total += voice[k]; }
  if (total < .01) return 9.;
  float y = -.335 + sin(p.x * 34. + T * 7.) * v * .06 + sin(p.x * 61. - T * 11.) * v * .03;
  float side = max(abs(p.x) - .33, 0.);
  return length(vec2(side, max(abs(p.y - y) - .005 - v * .006, 0.) * .6)) - .001 + step(.0001, side) * .004;
}
// x: the shape itself, y: the glow around it, z: depth inside
vec3 shine(vec2 p, float soft){
  float d = min(smin(eye(p, A0, B0), eye(p, A1, B1), .015 + merge * .4), thread(p));
  return vec3(smoothstep(soft, -soft, d), exp(-max(d, 0.) * 11.) * .5 + exp(-max(d, 0.) * 3.2) * .16, smoothstep(0., -.09, d));
}
vec3 tint(vec2 p){ return mix(C2, C1, smoothstep(-.2, .24, p.y + sin(p.x * 4. + T * .5) * .05)); }

void main(){
  float s = min(R.x / 2.24, R.y / 1.46), px = 1. / s;
  vec2 p = (gl_FragCoord.xy - vec2(.5, .53) * R) / s;
  vec2 size = vec2(1., .58); float r = .17, sd = box(p, size, r);
  vec2 e = vec2(.004, 0.);
  vec2 n = normalize(vec2(box(p + e.xy, size, r) - box(p - e.xy, size, r), box(p + e.yx, size, r) - box(p - e.yx, size, r)) + 1e-5);

  // The thick edge and the ripples bend what is seen through the glass.
  float edge = smoothstep(-.12, 0., sd);
  vec2 bend = -n * edge * edge * .2; float crest = 0.;
  for (int i = 0; i < ${MAX_RIPPLES}; i++){
    float age = rip[i].z; if (age > 2.2) continue;
    vec2 v = p - rip[i].xy; float l = length(v) + 1e-4, front = l - age * .95;
    float w = sin(front * 42.) * exp(-front * front * 70.) * exp(-age * 1.9);
    bend += v / l * w * .055; crest += w;
  }
  vec2 hv = p - hand.xy; float near = exp(-dot(hv, hv) * 26.) * hand.z;
  bend -= hv * near * .35;

  vec2 q = p + bend;
  // Glass splits light slightly where it bends it.
  vec3 a = shine(q + bend * .14, px * 1.6), b = shine(q, px * 1.6), c = shine(q - bend * .14, px * 1.6);
  vec3 shape = vec3(a.x, b.x, c.x), glow = vec3(a.y, b.y, c.y), hue = tint(q);

  vec3 col = mix(vec3(.022, .024, .032), vec3(.05, .055, .072), smoothstep(-.6, .6, p.y));
  col += hue * glow * power;
  col = mix(col, mix(hue, vec3(1.), .18 + b.z * .5), shape * power);
  // Soft room light sliding over the surface
  float band = p.x * .75 + p.y + lean.x * .35 - lean.y * .2;
  col += vec3(.75, .85, 1.) * (smoothstep(.34, .42, band) * smoothstep(.72, .6, band) * .035 + smoothstep(.78, .82, band) * smoothstep(.96, .9, band) * .025);
  col += vec3(1.) * max(crest, 0.) * .1;
  col += hue * near * .55 + vec3(1.) * smoothstep(.03, .0, abs(length(hv) - .13)) * hand.z * .1;

  float f = fog * smoothstep(clearR - .22, clearR + .06, length(p) + mist(p * 2.) * .22);
  if (f > .003){
    float m = mist(p * 1.6 + T * .012); vec3 blurred = shine(p + (m - .5) * .05, .13);
    vec3 cloud = vec3(.13, .145, .175) * (.7 + m * .7) + hue * (blurred.x * .4 + blurred.y * .7) * power + (hash(floor(gl_FragCoord.xy / 1.5)) - .5) * .014;
    col = mix(col, cloud, f * .9);
  }
  float lit = .5 + .5 * dot(n, normalize(vec2(-.5 - lean.x * .5, 1.)));
  col += (vec3(.8, .9, 1.) * (.12 + .75 * lit * lit) + hue * glow * 2.4) * exp(-abs(sd + .008) * 190.) * .8;
  col += (vec3(.7, .8, 1.) * .1 * lit + hue * .1 * power) * exp(-abs(sd + .055) * 90.);

  float inside = smoothstep(px, -px, sd);
  // His light falls on what is around him.
  vec2 m2 = vec2(p.x, -1.19 - p.y);
  vec3 spill = hue * power * (exp(-max(sd, 0.) * 7.) * .1 + (p.y < -.58 ? shine(m2, .09).y * .42 * exp((p.y + .58) * 9.) : 0.)) * (1. - fog * .6);
  // Fade before the border of the picture, so no frame shows.
  vec2 rim = min(gl_FragCoord.xy, R - gl_FragCoord.xy) * px;
  spill *= smoothstep(0., .2, rim.x) * smoothstep(0., .14, rim.y);
  vec3 outc = mix(spill, col, inside);
  gl_FragColor = vec4(outc, max(inside, max(outc.r, max(outc.g, outc.b))));
}`;

export class Glass {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGLRenderingContext | null;
  private at: Record<string, WebGLUniformLocation | null> = {};

  constructor() {
    this.canvas = document.createElement('canvas');
    this.gl = this.canvas.getContext('webgl', { premultipliedAlpha: true, antialias: false });
    this.canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
    this.canvas.addEventListener('webglcontextrestored', () => this.setup());
    this.setup();
  }
  private setup() {
    const gl = this.gl;
    if (!gl) return;
    const program = gl.createProgram()!;
    for (const [type, code] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, code);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s));
      gl.attachShader(program, s);
    }
    gl.linkProgram(program);
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.bindAttribLocation(program, 0, 'a');
    gl.vertexAttribPointer(gl.getAttribLocation(program, 'a'), 2, gl.FLOAT, false, 0, 0);
    for (const n of ['R', 'T', 'merge', 'power', 'fog', 'clearR', 'A0', 'A1', 'B0', 'B1', 'C1', 'C2', 'hand', 'lean', 'rip', 'voice']) this.at[n] = gl.getUniformLocation(program, n);
  }

  draw(s: Scene, seconds: number, ratio: number) {
    const gl = this.gl, c = this.canvas, u = this.at;
    if (!gl || gl.isContextLost()) return;
    // More pixels than this are not visible in soft light, and cost a lot on a laptop.
    const scale = Math.min(ratio, 1.5, 1400 / (c.clientWidth || 1));
    const w = Math.max(1, Math.round(c.clientWidth * scale)), h = Math.max(1, Math.round(c.clientHeight * scale));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    gl.viewport(0, 0, w, h);
    gl.uniform2f(u.R!, w, h);
    gl.uniform1f(u.T!, seconds % 1000);
    gl.uniform1f(u.merge!, s.merge);
    gl.uniform1f(u.power!, s.power);
    gl.uniform1f(u.fog!, s.fog);
    gl.uniform1f(u.clearR!, s.clear);
    s.eyes.forEach((e, i) => {
      gl.uniform4f(u[`A${i}`]!, e.x, e.y, Math.max(.008, e.w), Math.max(.007, e.h));
      gl.uniform3f(u[`B${i}`]!, e.arch, e.tilt, e.round);
    });
    gl.uniform3fv(u.C1!, s.top);
    gl.uniform3fv(u.C2!, s.bottom);
    gl.uniform3f(u.hand!, s.hand.x, s.hand.y, s.hand.glow);
    gl.uniform2f(u.lean!, s.lean.x, s.lean.y);
    const rip = new Float32Array(MAX_RIPPLES * 3).fill(9);
    s.ripples.slice(-MAX_RIPPLES).forEach((r, i) => rip.set([r.x, r.y, r.age], i * 3));
    gl.uniform3fv(u.rip!, rip);
    gl.uniform1fv(u.voice!, s.voice);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
