// Where does meaning form? We put every sign into the same short sentences, read its 256 numbers after every layer, and
// draw signs with similar numbers close together. data/make_first.mjs stores the result; without it the page measures here.

const all = 'कखगघङचछजझञटठडढणतथदधनपफबभमयरलवशषसहळ';
export const VARGA = ['कखगघङ', 'चछजझञ', 'टठडढण', 'तथदधन', 'पफबभम'];               // the first 25 letters, as every school chart has them
const VIRAMA = '\u094d';
export const LAYERS = ['emb', 'pre.0', 'pre.1', 'enc.0', 'enc.1', 'enc.2', 'enc.3', 'enc.4', 'enc.5', 'h'];

function places(s) {                                                               // sentences with a hole, and what follows the hole
  if (s.length === 2 && s[1] === VIRAMA) return ['यो म{}ता हो।', 'त्यो स{}मा छ।', 'अ{}ले होइन।'];
  if (all.includes(s)) return ['म {}ामा छु।', 'त्यो {}ा हो।', 'यो {}ाको हो।'];
  if ('ािीुूृेैोौ'.includes(s)) return ['यो क{} हो।', 'त्यो म{}न हो।', 'राम्रो त{}ल छ।'];
  if ('ँंः'.includes(s)) return ['यो मा{}स हो।', 'त्यो का{} हो।', 'हा{} छ।'];
  if ('अआइईउऊऋएऐओऔ'.includes(s)) return ['{}मा छु।', 'त्यो {} हो।', 'यो {}को हो।'];
  if (s === ' ') return ['यो{}हो।', 'म{}जान्छु।', 'राम्रो{}छ।'];
  return ['यो हो{}', 'म जान्छु{}', 'राम्रो छ{}'];
}

export function cosine(a, b) { let x = 0, y = 0, z = 0; for (let i = 0; i < a.length; i++) { x += a[i] * b[i]; y += a[i] * a[i]; z += b[i] * b[i]; } return x / Math.sqrt(y * z || 1); }

export async function mapOfSigns(voice, tell) {                                    // it pauses often, so that a sentence can be spoken in between
  const list = voice.info.symbols.slice(1), who = voice.who(0, 4), sum = Object.fromEntries(LAYERS.map((l) => [l, list.map(() => new Float32Array(256))]));
  for (let i = 0; i < list.length; i++) {
    const sign = list[i];
    for (const p of places(sign)) {
      const at = voice.signs(p.split('{}')[0] + 'क').length - 3, signs = voice.signs(p.replace('{}', sign)); if (signs[at] !== sign) continue;      // the place of the hole
      voice.letters(signs.map((s) => voice.id.get(s)), who, (name, data) => { const s = sum[name]; if (s) for (let j = 0; j < 256; j++) s[i][j] += data[at * 256 + j]; });
    }
    if (i % 4 === 0) await tell?.(i / list.length * 0.7);
  }
  const layers = {}; let start = null;
  for (const l of LAYERS) {
    const k = LAYERS.indexOf(l), X = sum[l], mean = new Float32Array(256); X.forEach((r) => r.forEach((v, j) => { mean[j] += v / X.length; })); X.forEach((r) => r.forEach((v, j) => { r[j] = v - mean[j]; }));
    const n = X.length, like = new Float32Array(n * n); for (let a = 0; a < n; a++) for (let b = a; b < n; b++) like[a * n + b] = like[b * n + a] = cosine(X[a], X[b]);
    start = spread(like, n, start ?? twoAxes(X)); layers[l] = { like, at: start.slice() }; await tell?.(0.7 + 0.3 * (k + 1) / LAYERS.length);
  }
  return { list, layers };
}

export function twoAxes(X, count = 2) {                                            // PCA: the directions in which the rows differ most
  const n = X.length, d = X[0].length, out = new Float32Array(n * count), done = [];
  for (let k = 0; k < count; k++) {
    let v = Float32Array.from({ length: d }, (_, i) => Math.sin(i * 12.9898 + k * 78.233));
    for (let it = 0; it < 60; it++) {
      const next = new Float32Array(d); for (const r of X) { let p = 0; for (let i = 0; i < d; i++) p += r[i] * v[i]; for (let i = 0; i < d; i++) next[i] += p * r[i]; }
      for (const w of done) { let p = 0; for (let i = 0; i < d; i++) p += next[i] * w[i]; for (let i = 0; i < d; i++) next[i] -= p * w[i]; }
      let s = 0; for (const q of next) s += q * q; s = 1 / Math.sqrt(s || 1); v = next.map((q) => q * s);
    }
    done.push(v); X.forEach((r, a) => { let p = 0; for (let i = 0; i < d; i++) p += r[i] * v[i]; out[a * count + k] = p; });
  }
  out.axes = done; return out;
}

function spread(like, n, from) {                                                   // t-SNE: keep neighbours neighbours, on a flat sheet
  const P = new Float64Array(n * n), want = Math.log(7);
  for (let a = 0; a < n; a++) {                                                    // every sign gets about 7 neighbours
    let lo = 0, hi = 1e4, beta = 10; const row = new Float64Array(n);
    for (let it = 0; it < 40; it++) {
      let s = 0, h = 0; for (let b = 0; b < n; b++) s += row[b] = a === b ? 0 : Math.exp(-(1 - like[a * n + b]) * beta);
      for (let b = 0; b < n; b++) { row[b] /= s || 1; if (row[b] > 1e-12) h -= row[b] * Math.log(row[b]); }
      if (h > want) { lo = beta; beta = hi === 1e4 ? beta * 2 : (beta + hi) / 2; } else { hi = beta; beta = (beta + lo) / 2; }
    }
    for (let b = 0; b < n; b++) { P[a * n + b] += row[b] / (2 * n); P[b * n + a] += row[b] / (2 * n); }
  }
  let m = 0; for (const v of from) m = Math.max(m, Math.abs(v)); const Y = Float64Array.from(from, (v) => v / m * 8), V = new Float64Array(n * 2), G = new Float64Array(n * 2), Q = new Float64Array(n * n);
  for (let it = 0; it < 420; it++) {
    let z = 0; for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) { const x = Y[2 * a] - Y[2 * b], y = Y[2 * a + 1] - Y[2 * b + 1], q = 1 / (1 + x * x + y * y); Q[a * n + b] = q; z += 2 * q; }
    G.fill(0); const early = it < 80 ? 4 : 1;
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) { const q = Q[a * n + b], f = 4 * (early * P[a * n + b] - q / z) * q, x = f * (Y[2 * a] - Y[2 * b]), y = f * (Y[2 * a + 1] - Y[2 * b + 1]); G[2 * a] += x; G[2 * a + 1] += y; G[2 * b] -= x; G[2 * b + 1] -= y; }
    for (let i = 0; i < n * 2; i++) { V[i] = (it < 80 ? 0.5 : 0.8) * V[i] - 12 * G[i]; Y[i] += V[i]; }
  }
  return Float32Array.from(Y);
}
