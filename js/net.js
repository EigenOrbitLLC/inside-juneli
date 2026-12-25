// Our Nepali voice, written out in plain JavaScript. This is the code that runs when you press Speak on the page.
// It reads the three published files and does the same sums as onnxruntime (test/net.test.mjs compares the two).
//
// Tables of numbers are Float32Arrays, row by row. T is the number of rows: signs in the first network, frames
// (50 a second) in the other two. `see(name, table, width)` is how the page looks inside: every stage reports itself.

import { readOnnx, namedWeights, numbers } from './onnx.js';
import { Kernel } from './kernel.js';

const CONSONANTS = 'कखगघङचछजझञटठडढणतथदधनपफबभमयरलवशषसहळ', VIRAMA = '\u094d';
const SPELLING = [['ॐ', 'ओम्'], ['॥', '।'], ['ॅ', '्या'], ['ऑ', 'अ'], ['ॉ', 'ा'], ['ऽ', '']];

// ---------------------------------------------------------------- small sums used everywhere
const PHI = new Float32Array(16 * 512 + 2);                                       // the bell curve added up from -8 to 8
{ const pdf = (x) => Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI), d = 1 / 512; let sum = 0;
  for (let i = 0; i < PHI.length; i++) { const x = -8 + i * d; PHI[i] = sum; sum += d / 6 * (pdf(x) + 4 * pdf(x + d / 2) + pdf(x + d)); } }

export function gelu(x) {                                                          // x times "how likely is a bell-curve number below x"
  for (let i = 0; i < x.length; i++) {
    const v = x[i]; if (v <= -8) { x[i] = 0; continue; } if (v >= 8) continue;
    const p = (v + 8) * 512, j = p | 0; x[i] = v * (PHI[j] + (PHI[j + 1] - PHI[j]) * (p - j));
  }
  return x;
}
export function layerNorm(x, T, g, b) {                                            // every row: subtract its mean, divide by its spread
  const d = x.length / T, y = new Float32Array(x.length);
  for (let t = 0; t < T; t++) {
    const o = t * d; let m = 0, v = 0;
    for (let i = 0; i < d; i++) m += x[o + i]; m /= d;
    for (let i = 0; i < d; i++) v += (x[o + i] - m) ** 2;
    const s = 1 / Math.sqrt(v / d + 1e-5);
    for (let i = 0; i < d; i++) y[o + i] = (x[o + i] - m) * s * (g ? g[i] : 1) + (b ? b[i] : 0);
  }
  return y;
}
const plus = (a, b) => { const y = new Float32Array(a.length); for (let i = 0; i < y.length; i++) y[i] = a[i] + b[i]; return y; };

export function rng(seed) {                                                        // the same seed always gives the same noise
  let a = (seed * 2654435761 + 1013904223) >>> 0;
  const flat = () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  return () => Math.sqrt(-2 * Math.log(1 - flat())) * Math.cos(2 * Math.PI * flat());
}

// ---------------------------------------------------------------- the voice
export class Voice {
  constructor(files, info) {
    this.info = info; this.id = new Map(info.symbols.map((s, i) => [s, i]));
    this.kernel = new Kernel(); this.graphs = {}; this.raw = new Map(); this.m = new Map(); this.small = new Map(); this.off = new Set();
    for (const part of ['letters', 'step', 'wave']) {
      const g = readOnnx(files[part]); this.graphs[part] = g;
      for (const [name, t] of namedWeights(g)) this.raw.set(part + '/' + name, t);
    }
    for (const [key, t] of this.raw) this.prepare(key, t);
  }
  prepare(key, t) {
    const w = numbers(t), d = t.dims;
    if (d.length < 2 || key.endsWith('.dw.weight') || /\/(emb|spk|sty)\.weight$/.test(key)) { this.small.set(key, w); return; }
    const name = key.replace(/\.weight$/, '');
    if (d.length === 3) { const [N, C, k] = d; this.m.set(name, this.kernel.keep(C * k, N, w, (i) => i % C * k + (i / C | 0), C * k)); }            // convolution
    else if (t.name.startsWith('onnx::')) this.m.set(name, this.kernel.keep(d[0], d[1], w, (i) => i * d[1], 1));                                  // [in][out]
    else this.m.set(name, this.kernel.keep(d[1], d[0], w, (i) => i, d[1]));                                                                      // [out][in]
  }
  weights(key) { const t = this.raw.get(key); return { data: numbers(t), dims: t.dims, flipped: t.name.startsWith('onnx::') }; }

  // ------------------------------------------------------------ the four kinds of layer
  linear(x, T, name) {                                                             // y = W x + b
    const y = this.kernel.mul(x, T, this.m.get(name)), b = this.small.get(name + '.bias'), d = b.length;
    for (let t = 0; t < T; t++) for (let i = 0; i < d; i++) y[t * d + i] += b[i];
    return y;
  }
  conv(x, T, name, k) {                                                            // the same, but every row also sees its neighbours
    const C = x.length / T, wide = new Float32Array(T * C * k), half = k >> 1;
    for (let t = 0; t < T; t++) for (let j = 0; j < k; j++) { const q = t + j - half; if (q >= 0 && q < T) wide.set(x.subarray(q * C, q * C + C), (t * k + j) * C); }
    return this.linear(wide, T, name);
  }
  depthwise(x, T, name, gap) {                                                     // each channel looks along time on its own, 7 frames, `gap` apart
    const w = this.small.get(name + '.weight'), b = this.small.get(name + '.bias'), C = b.length, y = new Float32Array(T * C);
    for (let t = 0; t < T; t++) {
      for (let i = 0; i < C; i++) y[t * C + i] = b[i];
      for (let j = 0; j < 7; j++) { const q = t + (j - 3) * gap; if (q < 0 || q >= T) continue; for (let i = 0; i < C; i++) y[t * C + i] += w[i * 7 + j] * x[q * C + i]; }
    }
    return y;
  }
  attention(x, T, name, heads, see) {                                              // every row asks, every row answers
    const d = x.length / T, D = d / heads, qkv = this.linear(x, T, name + '.q'), mixed = new Float32Array(T * d), looks = new Float32Array(heads * T * T);
    for (let h = 0; h < heads; h++) {
      const cut = (part) => { const y = new Float32Array(T * D); for (let t = 0; t < T; t++) y.set(qkv.subarray(t * 3 * d + part * d + h * D, t * 3 * d + part * d + h * D + D), t * D); return y; };
      const Q = turn(cut(0), T, D), K = turn(cut(1), T, D), V = cut(2);
      const S = this.kernel.mul(Q, T, this.kernel.once(D, T, K, (k) => k, D));
      for (let t = 0; t < T; t++) {                                                // softmax: scores become shares that add up to 1
        const o = t * T; let top = -Infinity, sum = 0;
        for (let i = 0; i < T; i++) top = Math.max(top, S[o + i] /= Math.sqrt(D));
        for (let i = 0; i < T; i++) sum += S[o + i] = Math.exp(S[o + i] - top);
        for (let i = 0; i < T; i++) S[o + i] /= sum;
      }
      looks.set(S, h * T * T);
      if (this.off.has(name + '.h' + h)) continue;
      const O = this.kernel.mul(S, T, this.kernel.once(T, D, V, (k) => k * D, 1));
      for (let t = 0; t < T; t++) mixed.set(O.subarray(t * D, t * D + D), t * d + h * D);
    }
    see?.(name, looks, T); return this.linear(mixed, T, name + '.o');
  }

  // ------------------------------------------------------------ 0. text -> signs
  signs(textIn) {
    let t = textIn.normalize('NFD').replaceAll('\u093c', '').normalize('NFC').replace(/[\u200c\u200d\u093c]/g, '');
    for (const [a, b] of SPELLING) t = t.replaceAll(a, b);
    t = t.replace(/\s+/g, ' ').trim();
    const c = [...t], out = [' '];
    for (let i = 0; i < c.length; i++) {
      if (CONSONANTS.includes(c[i]) && c[i + 1] === VIRAMA) { out.push(c[i] + VIRAMA); i++; }
      else if (this.id.has(c[i])) out.push(c[i]);
      else if (!/[\p{L}\p{N}]/u.test(c[i]) && out.at(-1) !== ' ') out.push(' ');
    }
    if (!['।', '?', '!'].includes(out.at(-1))) out.push('।');
    return [...out, ' '];
  }
  who(speaker, style) {                                                            // 128 numbers for the person, 128 for the manner
    const c = new Float32Array(256), S = this.small;
    c.set(S.get('letters/spk.weight').subarray(speaker * 128, speaker * 128 + 128)); const s = speaker * 32 + style;
    c.set(S.get('letters/sty.weight').subarray(s * 128, s * 128 + 128), 128); return c;
  }

  // ------------------------------------------------------------ 1. letters.onnx: signs -> what each should sound like, and how long
  letters(ids, c, see, change) {
    const L = 'letters/', T = ids.length, d = 256, E = this.small.get(L + 'emb.weight'), who = this.linear(c, 1, L + 'ce');
    let h = new Float32Array(T * d);
    for (let t = 0; t < T; t++) for (let i = 0; i < d; i++) h[t * d + i] = E[ids[t] * d + i] * 1.6;          // look the sign up; 1.6 = 0.1 · √256
    change?.('emb', h, T); see?.('emb', h, d);
    for (let t = 0; t < T; t++) for (let i = 0; i < d; i++) h[t * d + i] += who[i];
    for (let i = 0; i < 2; i++) { if (!this.off.has('pre.' + i)) h = plus(h, gelu(this.conv(h, T, L + 'pre.' + i, 5))); see?.('pre.' + i, h, d); }
    for (let i = 0; i < 6; i++) { if (!this.off.has('enc.' + i)) h = this.encoderLayer(h, T, L + 'enc.' + i, see); see?.('enc.' + i, h, d); }
    h = layerNorm(h, T, this.small.get(L + 'en.weight'), this.small.get(L + 'en.bias')); see?.('h', h, d);
    const mu = this.linear(h, T, L + 'mu'); see?.('mu', mu, 80);
    let g = h;                                                                                               // the small network that guesses lengths
    for (let i = 0; i < 2; i++) { g = this.conv(g, T, `${L}dp.${i}`, 3); for (let j = 0; j < g.length; j++) if (g[j] < 0) g[j] = 0; g = layerNorm(g, T, this.small.get(`${L}dn.${i}.weight`), this.small.get(`${L}dn.${i}.bias`)); see?.('dp.' + i, g, 256); }
    const logLength = this.linear(g, T, L + 'do'); see?.('ld', logLength, 1);
    return { h, mu, logLength };
  }
  encoderLayer(x, T, name, see) {
    const S = this.small;
    x = plus(x, this.attention(layerNorm(x, T, S.get(name + '.a.weight'), S.get(name + '.a.bias')), T, name + '.at', 4, see));
    const wide = gelu(this.conv(layerNorm(x, T, S.get(name + '.b.weight'), S.get(name + '.b.bias')), T, name + '.c1', 3)); see?.(name + '.wide', wide, 512);
    return plus(x, this.conv(wide, T, name + '.c2', 3));
  }

  // ------------------------------------------------------------ 2. step.onnx: which way to move the picture, at time t
  step(y, t, mu, h, c, see, stopAfter = 99) {
    const L = 'step/', T = y.length / 80, wave = new Float32Array(256);
    for (let i = 0; i < 128; i++) { const a = t * 1000 * Math.exp(-i * Math.log(10000) / 127); wave[i] = Math.sin(a); wave[128 + i] = Math.cos(a); }
    const e0 = this.linear(wave, 1, L + 'te.0'); for (let i = 0; i < 256; i++) e0[i] *= 1 / (1 + Math.exp(-e0[i]));
    const e = plus(this.linear(e0, 1, L + 'te.2'), this.linear(c, 1, L + 'cd')); see?.('steer', e, 256);     // time + person + manner
    const all = new Float32Array(T * 416);
    for (let f = 0; f < T; f++) { all.set(y.subarray(f * 80, f * 80 + 80), f * 416); all.set(mu.subarray(f * 80, f * 80 + 80), f * 416 + 80); all.set(h.subarray(f * 256, f * 256 + 256), f * 416 + 160); }
    let x = this.linear(all, T, L + 'inp'); see?.('inp', x, 320);
    for (let i = 0; i < 12 && i < stopAfter; i++) {
      if (!this.off.has('dec.' + i)) x = this.convBlock(x, T, L + 'dec.' + i, e, [1, 2, 4][i % 3], see); see?.('dec.' + i, x, 320);
      if (i % 3 === 2) { const j = (i - 2) / 3; if (!this.off.has('da.' + j)) x = this.lookBlock(x, T, L + 'da.' + j, e, see); see?.('da.' + j, x, 320); }
    }
    const v = this.linear(layerNorm(x, T, this.small.get(L + 'on.weight'), this.small.get(L + 'on.bias')), T, L + 'out'); see?.('v', v, 80);
    return v;
  }
  steer(x, T, name, e) {                                                           // time and person stretch, shift and gate the block
    const d = x.length / T, k = this.linear(e, 1, name + '.ad'), y = layerNorm(x, T);
    for (let f = 0; f < T; f++) for (let i = 0; i < d; i++) y[f * d + i] = y[f * d + i] * (1 + k[i]) + k[d + i];
    return [y, k.subarray(2 * d)];
  }
  convBlock(x, T, name, e, gap, see) {
    const [z, gate] = this.steer(this.depthwise(x, T, name + '.dw', gap), T, name, e);
    const wide = gelu(this.linear(z, T, name + '.p1')); see?.(name + '.wide', wide, 960);
    const back = this.linear(wide, T, name + '.p2'), y = new Float32Array(x.length);
    for (let f = 0; f < T; f++) for (let i = 0; i < 320; i++) y[f * 320 + i] = x[f * 320 + i] + (1 + gate[i]) * back[f * 320 + i];
    return y;
  }
  lookBlock(x, T, name, e, see) {
    const [z, gate] = this.steer(x, T, name, e), a = this.attention(z, T, name + '.at', 5, see), y = new Float32Array(x.length);
    for (let f = 0; f < T; f++) for (let i = 0; i < 320; i++) y[f * 320 + i] = x[f * 320 + i] + gate[i] * a[f * 320 + i];
    return y;
  }

  // ------------------------------------------------------------ 3. wave.onnx: the picture -> strength and angle of 961 pitches, per frame
  wave(mel, see) {
    const L = 'wave/', S = this.small, T = mel.length / 80, z = new Float32Array(mel.length);
    for (let i = 0; i < z.length; i++) z[i] = (mel[i] + 5.5) / 2.5;
    let x = layerNorm(this.conv(z, T, L + 'i', 7), T, S.get(L + 'n0.weight'), S.get(L + 'n0.bias')); see?.('v.i', x, 384);
    for (let i = 0; i < 8; i++) {
      const n = L + 'b.' + i;
      if (!this.off.has('v.' + i)) {
        const wide = gelu(this.linear(layerNorm(this.depthwise(x, T, n + '.dw', 1), T, S.get(n + '.n.weight'), S.get(n + '.n.bias')), T, n + '.a')); see?.(n + '.wide', wide, 1152);
        const back = this.linear(wide, T, n + '.b'), g = S.get(n + '.g'), y = new Float32Array(x.length);
        for (let f = 0; f < T; f++) for (let j = 0; j < 384; j++) y[f * 384 + j] = x[f * 384 + j] + back[f * 384 + j] * g[j];
        x = y;
      }
      see?.('v.' + i, x, 384);
    }
    const o = this.linear(layerNorm(x, T, S.get(L + 'n1.weight'), S.get(L + 'n1.bias')), T, L + 'o'), size = new Float32Array(T * 961), angle = new Float32Array(T * 961);
    for (let f = 0; f < T; f++) for (let j = 0; j < 961; j++) { size[f * 961 + j] = Math.exp(Math.min(6, o[f * 1922 + j])); angle[f * 961 + j] = o[f * 1922 + 961 + j]; }
    see?.('size', size, 961); see?.('angle', angle, 961);
    return { size, angle };
  }

  // ------------------------------------------------------------ all of it
  // plan: { ids, c, seed, steps, temperature, speed, lengths, stopAfter, noise, change }
  speak(plan, see) {
    const { ids, c, seed = 0, steps = 4, temperature = 0.6, speed = 1, stopAfter } = plan, std = this.info.std, mean = this.info.mean;
    const { h, mu, logLength } = this.letters(ids, c, see, plan.change);
    const lengths = plan.lengths ?? Array.from(logLength, (v) => Math.max(1, even((Math.exp(v) - 1) / speed)));
    const H = stretch(h, lengths, 256), MU = stretch(mu, lengths, 80), T = MU.length / 80, bell = rng(seed);
    let y = plan.noise ?? Float32Array.from(MU, () => bell() * temperature);
    const path = [y], speeds = [];
    for (let k = 0; k < steps; k++) {                                              // walk from noise to speech in a few straight steps
      const v = this.step(y, k / steps, MU, H, c, see && ((n, a, w) => see(`s${k}/${n}`, a, w)), stopAfter), next = new Float32Array(y.length);
      for (let i = 0; i < y.length; i++) next[i] = y[i] + v[i] / steps;
      speeds.push(v); path.push(y = next);
    }
    const toMel = (z) => Float32Array.from(z, (q) => q * std + mean), mel = toMel(y), { size, angle } = this.wave(mel, see);
    return { lengths, h, mu, stretchedMu: MU, path, speeds, mel, size, angle, sound: this.sound(size, angle), toMel };
  }
  hear(mel) { const { size, angle } = this.wave(mel); return this.sound(size, angle); }

  // The inverse Fourier transform, 961 tones -> 1,920 samples, for all frames at once. A tone of strength s and angle p is
  // s·cos p of a cosine and -s·sin p of a sine. Cosines read the same backwards and sines change their sign, so half the samples do.
  frames(size, angle) {
    const n = 1920, T = size.length / 961, C = new Float32Array(T * 961), S = new Float32Array(T * 961), x = new Float32Array(T * n);
    this.tones ??= [(a) => Math.cos(a), (a) => Math.sin(a)].map((wave) => { const turn = Float32Array.from({ length: n }, (_, i) => wave(2 * Math.PI * i / n)), t = new Float32Array(961 * 961); for (let j = 0; j < 961; j++) for (let i = 0; i < 961; i++) t[j * 961 + i] = turn[j * i % n]; return this.kernel.keep(961, 961, t, (j) => j * 961, 1); });
    for (let i = 0; i < C.length; i++) { const j = i % 961, s = size[i] * (j && j < 960 ? 2 : 1) / n; C[i] = s * Math.cos(angle[i]); S[i] = -s * Math.sin(angle[i]); }
    const a = this.kernel.mul(C, T, this.tones[0]), b = this.kernel.mul(S, T, this.tones[1]);
    for (let f = 0; f < T; f++) { const o = f * n, q = f * 961; for (let i = 0; i < 961; i++) { x[o + i] = a[q + i] + b[q + i]; if (i && i < 960) x[o + n - i] = a[q + i] - b[q + i]; } }
    return x;
  }
  // Frames overlap by three quarters. Each is faded in and out and added to the others; the sum of the fades is divided out.
  sound(size, angle) {
    const n = 1920, hop = 480, T = size.length / 961, total = n + hop * (T - 1), x = new Float32Array(total), weight = new Float32Array(total);
    const frames = this.frames(size, angle), fade = Float32Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n));
    for (let f = 0; f < T; f++) for (let i = 0; i < n; i++) { x[f * hop + i] += frames[f * n + i] * fade[i]; weight[f * hop + i] += fade[i] * fade[i]; }
    const edge = (n - hop) / 2, out = x.slice(edge, total - edge);
    for (let i = 0; i < out.length; i++) out[i] /= Math.max(weight[i + edge], 1e-3);
    for (let i = 0; i < 240; i++) { out[i] *= i / 239; out[out.length - 1 - i] *= i / 239; }                  // 10 ms fade in and out
    return out;
  }
}

// ---------------------------------------------------------------- helpers
let turns = { T: 0 };
function turn(x, T, D) {                                                           // rotary positions: turn pairs of numbers by an angle that grows with the place
  if (turns.T !== T || turns.D !== D) { const c = new Float64Array(T * D / 2), s = new Float64Array(T * D / 2); for (let t = 0, j = 0; t < T; t++) for (let i = 0; i < D; i += 2, j++) { const a = t / 10000 ** (i / D); c[j] = Math.cos(a); s[j] = Math.sin(a); } turns = { T, D, c, s }; }
  const { c, s } = turns; for (let i = 0, j = 0; i < x.length; i += 2, j++) { const a = x[i], b = x[i + 1]; x[i] = a * c[j] - b * s[j]; x[i + 1] = a * s[j] + b * c[j]; }
  return x;
}
export function stretch(x, lengths, d) {                                           // repeat every sign's row for as many frames as it lasts
  const T = lengths.reduce((a, b) => a + b, 0), y = new Float32Array(T * d); let f = 0;
  lengths.forEach((n, t) => { for (let i = 0; i < n; i++) y.set(x.subarray(t * d, t * d + d), d * f++); });
  return y;
}
const even = (v) => { const r = Math.round(v); return Math.abs(v % 1) === 0.5 && r % 2 ? r - 1 : r; };      // round as numpy does: halves go to the even number
