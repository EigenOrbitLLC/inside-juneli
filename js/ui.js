// Small helpers for the page: elements, colours, pictures made of numbers, line charts, equations, WAV files.
export const $ = (id) => document.getElementById(id);
export const el = (tag, props = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) { if (k === 'style') e.style.cssText = v; else if (k in e && k !== 'list') e[k] = v; else e.setAttribute(k, v); } e.append(...kids.flat().filter((k) => k != null)); return e; };
export const svg = (tag, props = {}, ...kids) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(props)) e.setAttribute(k, v); e.append(...kids.flat()); return e; };
export const fmt = (n) => Math.round(n).toLocaleString('en-US');

// ---------------------------------------------------------------- colours
const ramp = (stops) => { const t = new Uint8Array(256 * 3); for (let i = 0; i < 256; i++) { const p = i / 255 * (stops.length - 1), j = Math.min(stops.length - 2, p | 0), f = p - j; for (let c = 0; c < 3; c++) t[i * 3 + c] = stops[j][c] + (stops[j + 1][c] - stops[j][c]) * f; } return t; };
export const INK = '#edf6ff', SOFT = '#a5b6dc', LINE = '#1c2f63', BLUE = '#4c8dff', ROSE = '#ff4d6d';
export const MOON = ramp([[8, 21, 65], [26, 58, 134], [84, 140, 232], [200, 222, 255], [255, 255, 255]]);               // little to much
export const SIGNED_NIGHT = ramp([[186, 212, 255], [52, 112, 236], [15, 30, 78], [226, 48, 84], [255, 196, 206]]);      // below zero, zero, above zero

// A picture of a table: one pixel per number, stretched by the browser. low is at the bottom when `up`.
export function picture(canvas, data, rows, cols, { lo, hi, colours = MOON, up = false, byColumn = false, height } = {}) {
  if (lo === undefined) { lo = Infinity; hi = -Infinity; for (const v of data) { if (v < lo) lo = v; if (v > hi) hi = v; } }
  canvas.width = cols; canvas.height = rows; if (height) canvas.style.height = height + 'px';
  const g = canvas.getContext('2d'), im = g.createImageData(cols, rows), px = im.data, k = 255 / (hi - lo || 1);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const v = data[byColumn ? c * rows + r : r * cols + c], q = Math.max(0, Math.min(255, (v - lo) * k)) | 0, o = ((up ? rows - 1 - r : r) * cols + c) * 4;
    px[o] = colours[q * 3]; px[o + 1] = colours[q * 3 + 1]; px[o + 2] = colours[q * 3 + 2]; px[o + 3] = 255;
  }
  g.putImageData(im, 0, 0);
}
// frames x width (as the network stores it) -> time to the right
export const overTime = (canvas, data, width, opt = {}) => picture(canvas, data, width, data.length / width, { byColumn: true, up: true, height: 160, ...opt });

export function sharp(canvas) { const r = canvas.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1); const w = Math.max(1, Math.round(r.width * d)), h = Math.max(1, Math.round(r.height * d)); if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; } const g = canvas.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); return [g, r.width, r.height]; }

// ---------------------------------------------------------------- a line chart with a reading line
export function lines(node, { x, series, log = false, squash = false, yMax, yMin = 0, xLabel = '', unit = '', marks = false, tip }) {
  const W = node.clientWidth || 500, H = +node.getAttribute('height'), L = 44, R = 96, T = 12, B = 34, sx = (v) => squash ? Math.sqrt(v) : log ? Math.log10(v) : v;
  const x0 = sx(x[0]), x1 = sx(x.at(-1)), top = yMax ?? Math.max(...series.flatMap((s) => [...s.y])) * 1.05, X = (v) => L + (sx(v) - x0) / (x1 - x0 || 1) * (W - L - R), Y = (v) => H - B - (v - yMin) / (top - yMin) * (H - B - T);
  node.replaceChildren(); node.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const step = nice((top - yMin) / 4); for (let v = Math.ceil(yMin / step) * step; v <= top; v += step) node.append(svg('line', { x1: L, x2: W - R, y1: Y(v), y2: Y(v), stroke: LINE }), svg('text', { x: L - 8, y: Y(v) + 4, 'text-anchor': 'end', 'font-size': 13, fill: SOFT }, +v.toFixed(2)));
  const ticks = squash ? [0, 1000, 10000, 30000, 60000, 110000].filter((v) => v <= x.at(-1)) : x.length <= 11 ? x : [x[0], x.at(-1)];
  let lastX = -99; ticks.forEach((v) => { if (X(v) - lastX < 52 || (xLabel && v !== ticks.at(-1) && X(ticks.at(-1)) - X(v) < 60)) return; lastX = X(v); node.append(svg('text', { x: X(v), y: H - 12, 'text-anchor': 'middle', 'font-size': 13, fill: SOFT }, tip?.x ? tip.x(v) : fmt(v))); });
  if (xLabel) node.append(svg('text', { x: W - R + 30, y: H - 12, 'font-size': 13, fill: SOFT }, xLabel));
  const ends = [];
  series.forEach((s) => {
    node.append(svg('path', { d: x.map((v, i) => `${i ? 'L' : 'M'}${X(v).toFixed(1)} ${Y(s.y[i]).toFixed(1)}`).join(''), fill: 'none', stroke: s.colour, 'stroke-width': 2, 'stroke-linejoin': 'round' }));
    if (marks) x.forEach((v, i) => node.append(svg('circle', { cx: X(v), cy: Y(s.y[i]), r: 4, fill: s.colour, stroke: '#041130', 'stroke-width': 2 })));
    let y = Y(s.y.at(-1)) + 4; while (ends.some((e) => Math.abs(e - y) < 16)) y -= 16; ends.push(y);
    node.append(svg('text', { x: W - R + 10, y, 'font-size': 13, fill: INK }, s.name));
  });
  const line = svg('line', { y1: T, y2: H - B, stroke: INK, 'stroke-width': 1, visibility: 'hidden' }); node.append(line);
  node.onpointermove = (e) => { const r = node.getBoundingClientRect(), px = (e.clientX - r.left) * W / r.width; let b = 0; x.forEach((v, i) => { if (Math.abs(X(v) - px) < Math.abs(X(x[b]) - px)) b = i; }); line.setAttribute('x1', X(x[b])); line.setAttribute('x2', X(x[b])); line.setAttribute('visibility', 'visible');
    tipAt(e, [tip?.x ? tip.x(x[b]) : `${fmt(x[b])} ${xLabel}`, ...series.map((s) => `${s.name}: ${(+s.y[b]).toFixed(s.digits ?? 2)}${unit}`)].join('\n')); };
  node.onpointerleave = () => { line.setAttribute('visibility', 'hidden'); tipAt(); };
}
const nice = (v) => { const p = 10 ** Math.floor(Math.log10(v)), m = v / p; return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p; };
export function tipAt(e, text) { const t = $('tip'); if (!e || !text) { t.hidden = true; return; } t.hidden = false; t.style.whiteSpace = 'pre-line'; t.textContent = text; const w = t.offsetWidth, h = t.offsetHeight; t.style.left = Math.min(innerWidth - w - 8, e.clientX + 14) + 'px'; t.style.top = (e.clientY + h + 24 > innerHeight ? e.clientY - h - 12 : e.clientY + 16) + 'px'; }

// A row of buttons of which one is pressed
export function pick(node, options, chosen, act) { node.replaceChildren(...options.map(([v, name]) => el('button', { type: 'button', ariaPressed: String(v === chosen), onclick: (e) => { for (const b of node.children) b.ariaPressed = String(b === e.currentTarget); act(v); } }, String(name)))); }
export function pressed(node, act) { for (const b of node.children) b.onclick = () => { for (const q of node.children) q.ariaPressed = String(q === b); act(b.dataset.v); }; }

// ---------------------------------------------------------------- equations: a small part of TeX -> MathML, which every browser draws itself
const NAMES = { mu: 'μ', sigma: 'σ', theta: 'θ', ell: 'ℓ', pi: 'π', alpha: 'α', beta: 'β', gamma: 'γ', cdot: '·', sum: '∑', '|': '‖', times: '×', quad: '\u2003', ',': '\u2009' };
export function equation(tex) {
  const M = (tag, ...kids) => { const e = document.createElementNS('http://www.w3.org/1998/Math/MathML', tag); e.append(...kids); return e; };
  const t = tex.match(/\\[a-zA-Z]+|\\.|[0-9]+(?:\.[0-9]+)?|\S/g); let i = 0;
  const group = () => { if (t[i] === '{') { i++; const r = M('mrow', ...until('}')); i++; return r; } return atom(); };
  const name = () => { i++; let s = ''; while (t[i] !== '}') s += t[i++]; i++; return s; };
  function atom() {
    const c = t[i++];
    if (c === '\\frac') { const a = group(), b = group(); return M('mfrac', a, b); }
    if (c === '\\sqrt') return M('msqrt', group());
    if (c === '\\op') { const e = M('mi', name()); e.setAttribute('mathvariant', 'normal'); return e; }
    if (c === '{') { i--; return group(); }
    if (c === '(' || c === '[') { const inside = until(c === '(' ? ')' : ']'); const edge = (q) => { const e = M('mo', q); e.setAttribute('lspace', '0'); e.setAttribute('rspace', '0'); return e; }; return M('mrow', edge(c), ...inside, edge(t[i++])); }
    if (c[0] === '\\') { const s = NAMES[c.slice(1)] ?? c.slice(1); const e = M(/[·∑‖×\u2003\u2009]/.test(s) ? 'mo' : 'mi', s); if (s === '‖') e.setAttribute('stretchy', 'false'); return e; }
    if (/[0-9]/.test(c)) return M('mn', c); if (/[a-zA-Z]/.test(c)) return M('mi', c);
    return M('mo', c === '-' ? '−' : c);
  }
  function until(end) {
    const out = [];
    while (i < t.length && t[i] !== end) {
      const base = atom(); let down, up; while (t[i] === '_' || t[i] === '^') { const w = t[i++]; if (w === '_') down = group(); else up = group(); }
      const big = base.textContent === '∑'; out.push(down && up ? M(big ? 'munderover' : 'msubsup', base, down, up) : down ? M(big ? 'munder' : 'msub', base, down) : up ? M('msup', base, up) : base);
    }
    return out;
  }
  const m = M('math', M('mrow', ...until())); m.setAttribute('displaystyle', 'true'); m.setAttribute('aria-label', tex); return m;
}

// ---------------------------------------------------------------- files
export function wav(x, rate = 24000) {
  const b = new DataView(new ArrayBuffer(44 + x.length * 2)), s = (o, t) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
  s(0, 'RIFF'); b.setUint32(4, 36 + x.length * 2, true); s(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, rate, true); b.setUint32(28, rate * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); s(36, 'data'); b.setUint32(40, x.length * 2, true);
  for (let i = 0; i < x.length; i++) b.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x[i])) * 32767, true);
  return new Blob([b], { type: 'audio/wav' });
}
export function save(name, blob) { const a = el('a', { href: URL.createObjectURL(blob), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
