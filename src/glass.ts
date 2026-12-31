/** Draws him on the graphics card: two drops of glass full of light, and his thread. Nothing around them. */
export type EyeShape = { x: number; y: number; w: number; h: number; arch: number; tilt: number; round: number };
export type Scene = {
  eyes: [EyeShape, EyeShape];
  top: number[]; bottom: number[];
  merge: number; power: number;
  /** 0: clear, 1: mist */
  mist: number;
  hand: { x: number; y: number; glow: number };
  ripples: { x: number; y: number; age: number }[];
  lean: { x: number; y: number };
  /** x, y, width, brightness, red, green, blue for each point */
  thread: Float32Array;
};
export const MAX_RIPPLES = 5, STRIDE = 7;
/** Half of the width and height that always fit on screen */
export const HALF = { x: .72, y: .56 };

const VERTEX = `attribute vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }`;
const FRAGMENT = `precision highp float;
uniform vec2 R; uniform float T, merge, power, misty;
uniform vec4 A0, A1; uniform vec3 B0, B1, C1, C2, hand; uniform vec2 lean; uniform vec3 rip[${MAX_RIPPLES}];

float box(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
float smin(float a, float b, float k){ float h = max(k - abs(a - b), 0.) / k; return min(a, b) - h * h * k * .25; }
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
// One eye: a rounded bar that can bend into an arch, lean, or close to a line.
float eye(vec2 p, vec4 a, vec3 b){
  p -= a.xy; float c = cos(b.y), s = sin(b.y); p = mat2(c, -s, s, c) * p;
  float t = clamp(p.x / a.z, -1.15, 1.15); p.y += b.x * (t * t - .45);
  float slope = 2. * b.x * t / a.z;
  return box(p, a.zw, min(a.z, a.w) * b.z) / sqrt(1. + slope * slope * .6);
}
float body(vec2 p){ return smin(eye(p, A0, B0), eye(p, A1, B1), .012 + merge * .25); }

void main(){
  float s = min(R.x / ${(HALF.x * 2).toFixed(2)}, R.y / ${(HALF.y * 2).toFixed(2)}), px = 1. / s;
  vec2 p = (gl_FragCoord.xy - .5 * R) / s, bend = vec2(0.); float crest = 0.;
  for (int i = 0; i < ${MAX_RIPPLES}; i++){
    float age = rip[i].z; if (age > 2.2) continue;
    vec2 v = p - rip[i].xy; float l = length(v) + 1e-4, front = l - age * .8;
    float w = sin(front * 48.) * exp(-front * front * 90.) * exp(-age * 2.);
    bend += v / l * w * .035; crest += w;
  }
  vec2 hv = p - hand.xy; float near = exp(-dot(hv, hv) * 34.) * hand.z;
  vec2 q = p + bend, e = vec2(.004, 0.);
  float d = body(q), dr = body(q + bend * .16), db = body(q - bend * .16), soft = px * 1.4 + misty * .05;
  vec3 shape = smoothstep(soft, -soft, vec3(dr, d, db)), hue = mix(C2, C1, smoothstep(-.1, .13, q.y));
  float glow = exp(-max(d, 0.) * 16.) * .42 + exp(-max(d, 0.) * 5.) * .12;

  // Each eye is a drop of glass: light gathers at its lower edge, and the room shines on its shoulder.
  vec2 n = normalize(vec2(body(q + e.xy) - body(q - e.xy), body(q + e.yx) - body(q - e.yx)) + 1e-5);
  float edge = smoothstep(-.032, -.002, d), up = dot(n, normalize(vec2(-.45 - lean.x * .5, 1. - lean.y * .3)));
  vec3 inside = mix(hue, vec3(1.), .3 + smoothstep(0., -.05, d) * .45);
  inside = mix(inside, hue * .7, edge * .5) + (vec3(1.) * pow(max(up, 0.), 4.) * .5 + hue * pow(max(-up, 0.), 2.) * .5) * edge;

  vec3 col = mix(hue * glow, inside, shape * (1. - misty * .55)) * power;
  col *= mix(1., .45 + noise(p * 7. + T * .1) * .9, misty);
  col += hue * (max(crest, 0.) * .1 + near * .32);
  vec2 border = min(gl_FragCoord.xy, R - gl_FragCoord.xy) * px;
  col *= smoothstep(0., .12, border.x) * smoothstep(0., .1, border.y);
  gl_FragColor = vec4(col, max(col.r, max(col.g, col.b)));
}`;

const LINE_VERTEX = `attribute vec2 at; attribute float side, bright; attribute vec3 color; uniform vec2 scale;
varying float vSide, vBright; varying vec3 vColor;
void main(){ vSide = side; vBright = bright; vColor = color; gl_Position = vec4(at * scale, 0., 1.); }`;
// Like a lit glass tube: a pale core and coloured walls
const LINE_FRAGMENT = `precision highp float; varying float vSide, vBright; varying vec3 vColor;
void main(){
  float x = abs(vSide);
  vec3 c = mix(vColor, vec3(1.), smoothstep(.55, 0., x) * .5) * smoothstep(1., .7, x) * vBright;
  gl_FragColor = vec4(c, max(c.r, max(c.g, c.b)));
}`;
// Its glow is a row of soft round lights, which stay smooth in the tightest curves
const GLOW_VERTEX = `attribute vec2 at, corner; attribute vec4 light; uniform vec2 scale; varying vec2 vCorner; varying vec4 vLight;
void main(){ vCorner = corner; vLight = light; gl_Position = vec4(at * scale, 0., 1.); }`;
const GLOW_FRAGMENT = `precision highp float; varying vec2 vCorner; varying vec4 vLight; uniform vec2 R; uniform float px;
void main(){
  float r = dot(vCorner, vCorner); if (r > 1.) discard;
  vec3 c = vLight.rgb * vLight.a * (exp(-r * 18.) * .3 + exp(-r * 3.5) * .075) * (1. - r);
  vec2 border = min(gl_FragCoord.xy, R - gl_FragCoord.xy) * px;
  c *= smoothstep(0., .1, border.x) * smoothstep(0., .08, border.y);
  gl_FragColor = vec4(c, max(c.r, max(c.g, c.b)));
}`;
type Part = { program: WebGLProgram; buffer: WebGLBuffer; at: Record<string, WebGLUniformLocation | null>; in: number[] };

export class Glass {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGLRenderingContext | null;
  private eyes: { program: WebGLProgram; quad: WebGLBuffer; at: Record<string, WebGLUniformLocation | null> } | null = null;
  private line: Part | null = null;
  private glow: Part | null = null;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.gl = this.canvas.getContext('webgl', { premultipliedAlpha: true, antialias: true });
    this.canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
    this.canvas.addEventListener('webglcontextrestored', () => this.setup());
    this.setup();
  }
  private build(vertex: string, fragment: string) {
    const gl = this.gl!, program = gl.createProgram()!;
    for (const [type, code] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, code);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s));
      gl.attachShader(program, s);
    }
    gl.linkProgram(program);
    return program;
  }
  private setup() {
    const gl = this.gl;
    if (!gl) return;
    const find = (p: WebGLProgram, names: string[]) => Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(p, n)]));
    const program = this.build(VERTEX, FRAGMENT), quad = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    this.eyes = { program, quad, at: find(program, ['R', 'T', 'merge', 'power', 'misty', 'A0', 'A1', 'B0', 'B1', 'C1', 'C2', 'hand', 'lean', 'rip']) };
    const part = (vertex: string, fragment: string, uniforms: string[], inputs: string[]): Part => {
      const made = this.build(vertex, fragment);
      return { program: made, buffer: gl.createBuffer()!, at: find(made, uniforms), in: inputs.map((n) => gl.getAttribLocation(made, n)) };
    };
    this.line = part(LINE_VERTEX, LINE_FRAGMENT, ['scale'], ['at', 'side', 'bright', 'color']);
    this.glow = part(GLOW_VERTEX, GLOW_FRAGMENT, ['scale', 'R', 'px'], ['at', 'corner', 'light']);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
  }

  /** Turns the thread into a band of triangles. */
  private band(t: Float32Array) {
    const n = t.length / STRIDE, out = new Float32Array(n * 2 * 7);
    let nx = 0, ny = 1;
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 2) * STRIDE, b = Math.min(n - 1, i + 2) * STRIDE, o = i * STRIDE;
      const dx = t[b]! - t[a]!, dy = t[b + 1]! - t[a + 1]!, l = Math.hypot(dx, dy);
      if (l > 1e-4) { nx = -dy / l; ny = dx / l; }
      for (const side of [-1, 1]) {
        const w = t[o + 2]! * side;
        out.set([t[o]! + nx * w, t[o + 1]! + ny * w, side, t[o + 3]!, t[o + 4]!, t[o + 5]!, t[o + 6]!], (i * 2 + (side + 1) / 2) * 7);
      }
    }
    return out;
  }
  private lights(t: Float32Array) {
    const n = t.length / STRIDE, out = new Float32Array(n * 6 * 8);
    for (let i = 0; i < n; i++) {
      const o = i * STRIDE, a = Math.max(0, i - 1) * STRIDE, b = Math.min(n - 1, i + 1) * STRIDE, r = t[o + 2]! * 15;
      // Crowded points share their light, so the glow is even along the whole line.
      const share = Math.min(1, Math.hypot(t[b]! - t[a]!, t[b + 1]! - t[a + 1]!) / 2 / r * 3.2);
      [[-1, -1], [1, -1], [-1, 1], [-1, 1], [1, -1], [1, 1]].forEach(([x, y], k) =>
        out.set([t[o]! + x! * r, t[o + 1]! + y! * r, x!, y!, t[o + 4]!, t[o + 5]!, t[o + 6]!, t[o + 3]! * share], (i * 6 + k) * 8));
    }
    return out;
  }
  private paint(part: Part, data: Float32Array, layout: number[], mode: number) {
    const gl = this.gl!, size = layout.reduce((a, b) => a + b, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, part.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    let offset = 0;
    layout.forEach((count, i) => { gl.enableVertexAttribArray(part.in[i]!); gl.vertexAttribPointer(part.in[i]!, count, gl.FLOAT, false, size * 4, offset * 4); offset += count; });
    gl.drawArrays(mode, 0, data.length / size);
    for (const i of part.in) gl.disableVertexAttribArray(i);
  }

  draw(s: Scene, seconds: number, ratio: number) {
    const gl = this.gl, c = this.canvas, e = this.eyes, l = this.line, g = this.glow;
    if (!gl || !e || !l || !g || gl.isContextLost()) return;
    const scale = Math.min(Math.max(ratio, 1), 2, 1600 / (c.clientWidth || 1));
    const w = Math.max(1, Math.round(c.clientWidth * scale)), h = Math.max(1, Math.round(c.clientHeight * scale));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const size = Math.min(w / (HALF.x * 2), h / (HALF.y * 2));
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.useProgram(g.program);
    gl.uniform2f(g.at.scale!, 2 * size / w, 2 * size / h);
    gl.uniform2f(g.at.R!, w, h);
    gl.uniform1f(g.at.px!, 1 / size);
    this.paint(g, this.lights(s.thread), [2, 2, 4], gl.TRIANGLES);
    gl.useProgram(l.program);
    gl.uniform2f(l.at.scale!, 2 * size / w, 2 * size / h);
    this.paint(l, this.band(s.thread), [2, 1, 1, 3], gl.TRIANGLE_STRIP);

    const u = e.at;
    gl.useProgram(e.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, e.quad);
    const a = gl.getAttribLocation(e.program, 'a');
    gl.enableVertexAttribArray(a);
    gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    gl.uniform2f(u.R!, w, h);
    gl.uniform1f(u.T!, seconds % 1000);
    gl.uniform1f(u.merge!, s.merge);
    gl.uniform1f(u.power!, s.power);
    gl.uniform1f(u.misty!, s.mist);
    s.eyes.forEach((v, i) => {
      gl.uniform4f(u[`A${i}`]!, v.x, v.y, Math.max(.004, v.w), Math.max(.005, v.h));
      gl.uniform3f(u[`B${i}`]!, v.arch, v.tilt, v.round);
    });
    gl.uniform3fv(u.C1!, s.top);
    gl.uniform3fv(u.C2!, s.bottom);
    gl.uniform3f(u.hand!, s.hand.x, s.hand.y, s.hand.glow);
    gl.uniform2f(u.lean!, s.lean.x, s.lean.y);
    const rip = new Float32Array(MAX_RIPPLES * 3).fill(9);
    s.ripples.slice(-MAX_RIPPLES).forEach((r, i) => rip.set([r.x, r.y, r.age], i * 3));
    gl.uniform3fv(u.rip!, rip);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disableVertexAttribArray(a);
  }
}
