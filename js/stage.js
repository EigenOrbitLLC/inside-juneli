// The stage: every neuron of the three networks as a small light, on plates that stand one behind the other.
// All numbers of a sentence go to the graphics chip once. After that a new moment costs almost nothing: the page only
// says which moment it is, and the chip looks the numbers up. Without WebGL 2 a plain canvas draws a simpler picture.
import { SIGNED_NIGHT, el } from './ui.js';

const SHARED = `#version 300 es
precision highp float; precision highp int; uniform sampler2D D; uniform vec2 S; uniform ivec4 P; uniform vec3 G; uniform float F;   // P: numbers per line, rows of signs, rows of frames, first line of the frames
float at(int n, int kind, int row) { return texelFetch(D, ivec2(n % P.x, kind == 0 ? n / P.x * P.y + row : P.w + n / P.x * P.z + row), 0).r * 2.0079 - 1.0079; }
float value(int n, int kind) { return kind == 0 ? mix(at(n, 0, int(G.x)), at(n, 0, int(G.y)), G.z) : mix(at(n, 1, int(F)), at(n, 1, min(int(F) + 1, P.z - 1)), fract(F)); }
vec4 place(vec2 p) { return vec4(p.x / S.x * 2. - 1., 1. - p.y / S.y * 2., 0, 1); }
const vec2 A = vec2(.62, -.3);                                                     // where "one to the right" on a plate leads on the screen
`, LIGHT = `const vec3 ZERO = vec3(.066, .125, .30), COLD = vec3(.23, .50, 1.), WARM = vec3(.94, .20, .36);
vec3 light(float v) { float m = abs(v); vec3 c = mix(ZERO, v < 0. ? COLD : WARM, smoothstep(0., .72, m)); return mix(c, vec3(1), smoothstep(.62, 1., m) * .72); }
`;
const CELLS = [SHARED + `layout(location=0) in vec4 a; layout(location=1) in vec3 b; uniform int H; out vec2 q; flat out float v; flat out vec2 size; flat out int plate;
void main() { vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1); bool isPlate = b.x < 0.; size = a.zw; plate = isPlate ? (gl_InstanceID == H ? 2 : 1) : 0;
  float more = isPlate ? 0. : b.z * .95; q = c * (size + 2. * more) - more; v = isPlate ? 0. : value(int(b.x), int(b.y)); gl_Position = place(a.xy + q.x * A + vec2(0, q.y)); }`,
`#version 300 es
precision highp float; in vec2 q; flat in float v; flat in vec2 size; flat in int plate; uniform float gap; out vec4 o;
` + LIGHT + `float box(vec2 p, vec2 h, float r) { vec2 d = abs(p) - h + r; return length(max(d, 0.)) + min(max(d.x, d.y), 0.) - r; }
void main() { float d = box(q - size / 2., size / 2. - (plate > 0 ? 0. : gap * size.x), plate > 0 ? 3. : size.x * .22), e = fwidth(d);
  if (plate > 0) { float edge = 1. - smoothstep(0., e * 1.2, abs(d + e)); float k = (1. - smoothstep(-e, 0., d)) * .055 + edge * (plate == 2 ? .75 : .12); o = vec4(vec3(.62, .76, 1.) * k, k); return; }
  float inside = 1. - smoothstep(-e, 0., d), m = abs(v), halo = exp(-max(d, 0.) * 3.4 / size.x) * smoothstep(.5, 1., m) * .55 * (1. - inside);
  o = vec4(light(v) * inside + (v < 0. ? vec3(.23, .5, 1.) : vec3(1., .22, .4)) * halo, inside); }`];
const WIRES = [SHARED + `layout(location=0) in vec4 a; layout(location=1) in vec2 b; out float x; flat out float v;
void main() { x = float(gl_VertexID & 1); v = value(int(b.x), int(b.y)); vec2 p = mix(a.xy, vec2(a.z, a.y), x) + vec2(0, (float(gl_VertexID >> 1) - .5) * a.w); gl_Position = abs(v) < .5 ? vec4(2, 2, 2, 1) : place(p); }`,
`#version 300 es
precision highp float; in float x; flat in float v; uniform float T; uniform float moving; out vec4 o;
void main() { float m = smoothstep(.5, 1., abs(v)), wave = fract(x - T), k = m * (.30 + moving * .75 * exp(-wave * wave * 60.)); vec3 c = v < 0. ? vec3(.45, .68, 1.) : vec3(1., .42, .56); o = vec4(c * k, 0.); }`];

export class Stage {
  constructor(canvas, labels) {
    this.canvas = canvas; this.labels = labels; this.hover = -1; this.rows = null;
    const g = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'low-power' }); if (g) try { this.start(g); } catch (e) { console.warn('The stage uses the plain canvas.', e); this.g = null; }
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.g = null; }); canvas.addEventListener('webglcontextrestored', () => { this.start(canvas.getContext('webgl2')); if (this.rows) this.load(this.rows); });
    this.plain = g ? null : canvas.getContext('2d');
  }
  start(g) {
    const make = ([vs, fs]) => { const p = g.createProgram(); for (const [t, s] of [[g.VERTEX_SHADER, vs], [g.FRAGMENT_SHADER, fs]]) { const q = g.createShader(t); g.shaderSource(q, s); g.compileShader(q); g.attachShader(p, q); } g.linkProgram(p); if (!g.getProgramParameter(p, g.LINK_STATUS)) throw new Error(g.getShaderInfoLog(g.getAttachedShaders(p)[0]) + g.getShaderInfoLog(g.getAttachedShaders(p)[1]) + g.getProgramInfoLog(p)); const u = {}; for (let i = 0; i < g.getProgramParameter(p, g.ACTIVE_UNIFORMS); i++) { const n = g.getActiveUniform(p, i).name; u[n] = g.getUniformLocation(p, n); } return { p, u }; };
    this.cells = make(CELLS); this.wires = make(WIRES); this.wide = Math.min(4096, g.getParameter(g.MAX_TEXTURE_SIZE)); this.tex = g.createTexture(); g.bindTexture(g.TEXTURE_2D, this.tex);
    for (const k of [g.TEXTURE_MIN_FILTER, g.TEXTURE_MAG_FILTER]) g.texParameteri(g.TEXTURE_2D, k, g.NEAREST); g.pixelStorei(g.UNPACK_ALIGNMENT, 1);
    this.lists = [[this.cells, 7], [this.wires, 6]].map(([, n]) => { const vao = g.createVertexArray(), b = g.createBuffer(); g.bindVertexArray(vao); g.bindBuffer(g.ARRAY_BUFFER, b); [[0, 4, 0], [1, n - 4, 16]].forEach(([i, k, o]) => { g.enableVertexAttribArray(i); g.vertexAttribPointer(i, k, g.FLOAT, false, n * 4, o); g.vertexAttribDivisor(i, 1); }); return { vao, b, n, count: 0 }; });
    g.enable(g.BLEND); g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA); this.g = g;
  }
  // rows: one list per network, of { id, name, title, kind: 0 for a row per sign, 1 for a row per frame, data, width }
  load(rows, change = true) {
    this.rows = rows; const all = rows.flat(), start = [0, 0], T = [1, 1];
    for (const b of all) {                                                         // where a number stands: from the neuron's average, in units of the plate's spread
      const { data, width: w } = b, n = data.length / w; b.from = start[b.kind]; start[b.kind] += w; T[b.kind] = n; b.mean = new Float32Array(w); let s = 0;
      if (change) { for (let i = 0; i < data.length; i += w) for (let j = 0; j < w; j++) b.mean[j] += data[i + j]; for (let j = 0; j < w; j++) b.mean[j] /= n; }
      for (let i = 0; i < data.length; i += w) for (let j = 0; j < w; j++) { const v = data[i + j] - b.mean[j]; s += v * v; } b.scale = 1 / (2.6 * Math.sqrt(s / data.length) || 1);
      b.cols = w > 400 ? 31 : w < 100 ? 4 : 16; b.lines = Math.ceil(w / b.cols);
    }
    this.T = T; const g = this.g; if (g) {
      const W = this.wide, high = [0, 1].map((k) => Math.ceil(start[k] / W) * T[k]), px = new Uint8Array(W * (high[0] + high[1])); this.P = [W, T[0], T[1], high[0]];
      for (const b of all) for (let t = 0, n = T[b.kind], base = b.kind ? high[0] : 0; t < n; t++) for (let j = 0, o = t * b.width; j < b.width; j++) { const c = b.from + j, v = (b.data[o + j] - b.mean[j]) * b.scale; px[(base + (c / W | 0) * n + t) * W + c % W] = 128 + (v < -1 ? -1 : v > 1 ? 1 : v) * 127; }
      g.bindTexture(g.TEXTURE_2D, this.tex); g.texImage2D(g.TEXTURE_2D, 0, g.R8, W, high[0] + high[1], 0, g.RED, g.UNSIGNED_BYTE, px);
    }
    this.layout();
  }
  layout() {
    const W = this.W = this.canvas.parentElement.clientWidth, side = 6, small = W < 700, dpr = this.dpr = Math.min(2, devicePixelRatio || 1), lines = this.rows.flatMap((row) => { const n = small ? Math.ceil(row.length / 9) : 1, k = Math.ceil(row.length / n); return Array.from({ length: n }, (_, i) => row.slice(i * k, i * k + k)); });
    let y = 0; const names = [], cells = [], wires = [], plates = lines.flat(), fine = (b) => (b.cols === 31 ? 0.77 : 1);
    for (const line of lines) {
      const room = line.reduce((a, b) => a + b.cols * 0.62 * fine(b), 0), u = Math.min(5.6, W * 0.66 / room), gap = Math.min(110, (W - 2 * side - room * u) / Math.max(1, line.length - 1)), rise = Math.max(...line.map((b) => b.cols * 0.3 * fine(b))) * u, high = Math.max(...line.map((b) => b.lines * fine(b))) * u; let x = side;
      if (line[0].title) { names.push(el('b', { style: `top:${y}px` }, line[0].title, small ? null : el('span', {}, line[0].about))); y += 24; }
      for (const b of line) { b.u = u * fine(b); b.x = x; b.w = b.cols * 0.62 * b.u; b.h = b.lines * b.u; b.y = y + rise + (high - b.h) / 2; b.rise = b.cols * 0.3 * b.u; x += b.w + gap; if (!small) names.push(el('span', { style: (b === line.at(-1) ? 'right:0' : `left:${b.x}px;max-width:${b.w + gap - 4}px`) + `;top:${y + rise + high + 3}px` }, b.w + gap < 62 ? b.name.replace('Block ', '').replace('Look ', 'L') : b.name)); }
      line.forEach((b, i) => { const a = line[i - 1]; if (a && a.width === b.width && b.id !== 'angle') for (let j = 0; j < b.width; j++) { const c = j % b.cols + 0.5, r = (j / b.cols | 0) + 0.5; wires.push(a.x + c * 0.62 * a.u, a.y - c * 0.3 * a.u + r * a.u, b.x + c * 0.62 * b.u, 1.15, b.from + j, b.kind); } });
      y += rise + high + (small ? 16 : 31);
    }
    for (const b of plates) cells.push(b.x - 3, b.y + 0.3 * 3 - 4, b.w / 0.62 + 9.7, b.h + 8, -1, 0, 0);
    for (const b of plates) for (let j = 0; j < b.width; j++) { const c = j % b.cols, r = j / b.cols | 0; cells.push(b.x + c * 0.62 * b.u, b.y - c * 0.3 * b.u + r * b.u, b.u, b.u, b.from + j, b.kind, b.u); }
    this.plates = plates; this.labels.replaceChildren(...names); this.H = Math.ceil(y); this.canvas.style.height = this.H + 'px'; this.canvas.width = Math.round(W * dpr); this.canvas.height = Math.round(this.H * dpr);
    const g = this.g; if (g) [cells, wires].forEach((d, i) => { const l = this.lists[i]; g.bindBuffer(g.ARRAY_BUFFER, l.b); g.bufferData(g.ARRAY_BUFFER, new Float32Array(d), g.STATIC_DRAW); l.count = d.length / l.n; }); this.last = null;
  }
  // signs: [the one before, this one, how far between them]; frame may lie between two frames; time moves the lights on the wires
  draw(signs, frame, time = 0, moving = 0) {
    if (!this.rows) return; const last = this.last = { signs, frame, time, moving }, g = this.g; if (!g) return this.drawPlain(last);
    g.viewport(0, 0, this.canvas.width, this.canvas.height); g.clearColor(4 / 255, 17 / 255, 48 / 255, 1); g.clear(g.COLOR_BUFFER_BIT);
    for (const i of [1, 0]) { const { p, u } = i ? this.wires : this.cells, l = this.lists[i]; g.useProgram(p); g.uniform2f(u.S, this.W, this.H); g.uniform4iv(u.P, this.P); g.uniform3fv(u.G, signs); g.uniform1f(u.F, Math.min(frame, this.T[1] - 1)); if (i) { g.uniform1f(u.T, time); g.uniform1f(u.moving, moving); } else { g.uniform1i(u.H, this.hover); g.uniform1f(u.gap, this.plates[0].u * this.dpr > 5 ? 0.09 : 0.04); } g.bindVertexArray(l.vao); g.drawArraysInstanced(g.TRIANGLE_STRIP, 0, 4, l.count); }
  }
  drawPlain({ signs, frame }) {
    const g = this.plain; if (!g) return; const d = this.dpr; g.setTransform(d, 0, 0, d, 0, 0); g.fillStyle = '#041130'; g.fillRect(0, 0, this.W, this.H); g.imageSmoothingEnabled = false; const pic = this.pic ??= document.createElement('canvas');
    for (const b of this.plates) { const o = Math.min(this.T[b.kind] - 1, b.kind ? Math.floor(frame) : signs[1]) * b.width, im = new ImageData(b.cols, b.lines); for (let j = 0; j < b.width; j++) { const v = (b.data[o + j] - b.mean[j]) * b.scale, q = (Math.max(0, Math.min(255, 128 + v * 127)) | 0) * 3; im.data[j * 4] = SIGNED_NIGHT[q]; im.data[j * 4 + 1] = SIGNED_NIGHT[q + 1]; im.data[j * 4 + 2] = SIGNED_NIGHT[q + 2]; im.data[j * 4 + 3] = 255; } pic.width = b.cols; pic.height = b.lines; pic.getContext('2d').putImageData(im, 0, 0); g.setTransform(d * b.u * 0.62, -d * b.u * 0.3, 0, d * b.u, d * b.x, d * b.y); g.drawImage(pic, 0, 0); }
  }
  again() { if (this.last) this.draw(this.last.signs, this.last.frame, this.last.time, this.last.moving); }
  // Which neuron is under the pointer?
  hit(e) {
    const r = this.canvas.getBoundingClientRect(), X = e.clientX - r.left, Y = e.clientY - r.top; if (!this.plates) return null;
    for (let k = this.plates.length - 1; k >= 0; k--) { const b = this.plates[k], c = (X - b.x) / (0.62 * b.u), l = (Y - b.y) / b.u + c * 0.3; if (c >= -0.7 && c < b.cols + 0.7 && l >= -0.7 && l < b.lines + 0.7) { const i = Math.max(0, Math.min(b.lines - 1, l | 0)) * b.cols + Math.max(0, Math.min(b.cols - 1, c | 0)); return { b, k, i: i < b.width ? i : -1 }; } }
    return null;
  }
}
