// The one slow thing in any neural network is multiplying big tables of numbers. This file builds a tiny WebAssembly
// program (about 400 bytes, written out by hand below) that does it four numbers at a time.
//
//   C[t][n] = sum over k of A[t][k] * W[k][n]
//
// W is stored in strips of 8 columns, so that the program reads memory in order. Rows go four at a time.

const u = (n) => { const o = []; do { let b = n & 127; n >>>= 7; if (n) b |= 128; o.push(b); } while (n); return o; };          // unsigned number
const s = (n) => { const o = []; for (;;) { const b = n & 127; n >>= 7; if ((n === 0 && !(b & 64)) || (n === -1 && (b & 64))) { o.push(b); return o; } o.push(b | 128); } };
const section = (id, body) => [id, ...u(body.length), ...body];
const vec = (items) => [...u(items.length), ...items.flat()];
const str = (t) => [...u(t.length), ...[...t].map((c) => c.charCodeAt(0))];

function program() {
  // parameters: 0 A, 1 W, 2 C, 3 rows (a multiple of 4), 4 K, 5 strips.  All addresses and strides are in bytes.
  const A = 0, W = 1, C = 2, T = 3, K = 4, P = 5, strip = 6, row = 7, k = 8, a = 9, w = 10, c = 11, As = 12, Cs = 13, acc = 14, w0 = 22, w1 = 23, x = 24;
  const get = (i) => [0x20, ...u(i)], set = (i) => [0x21, ...u(i)], num = (n) => [0x41, ...s(n)], add = [0x6a], mul = [0x6c];
  const simd = (op) => [0xfd, ...u(op)], load = (off) => [...simd(0), 0, ...u(off)], splat = (off) => [...simd(9), 0, ...u(off)], store = (off) => [...simd(11), 0, ...u(off)];
  const fadd = simd(0xe4), fmul = simd(0xe6), zero = [...simd(12), ...Array(16).fill(0)];
  const addr = (base, stride, r) => (r === 0 ? get(base) : [...get(base), ...get(stride), ...num(r), ...mul, ...add]);
  const inner = [
    ...get(w), ...load(0), ...set(w0), ...get(w), ...load(16), ...set(w1),
    ...[0, 1, 2, 3].flatMap((r) => [
      ...(r === 0 ? get(a) : get(25 + r)), ...splat(0), ...set(x),
      ...[w0, w1].flatMap((q, i) => { const sum = acc + 2 * r + i; return [...get(sum), ...get(x), ...get(q), ...fmul, ...fadd, ...set(sum)]; })]),
    ...get(w), ...num(32), ...add, ...set(w), ...get(a), ...num(4), ...add, ...set(a),
    ...[1, 2, 3].flatMap((r) => [...get(25 + r), ...num(4), ...add, ...set(25 + r)]),
    ...get(k), ...num(1), 0x6b, 0x22, ...u(k), 0x0d, 0];                                                    // k -= 1; again if k is not 0
  const rows = [
    ...[0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [...zero, ...set(acc + i)]),
    ...get(A), ...get(row), ...get(As), ...mul, ...add, ...set(a),
    ...[1, 2, 3].flatMap((r) => [...addr(a, As, r), ...set(25 + r)]),
    ...get(W), ...set(w), ...get(K), ...set(k),
    0x03, 0x40, ...inner, 0x0b,
    ...get(C), ...get(row), ...get(Cs), ...mul, ...add, ...set(c),
    ...[0, 1, 2, 3].flatMap((r) => [...addr(c, Cs, r), ...get(acc + 2 * r), ...store(0), ...addr(c, Cs, r), ...get(acc + 2 * r + 1), ...store(16)]),
    ...get(row), ...num(4), ...add, 0x22, ...u(row), ...get(T), 0x48, 0x0d, 0];                             // row += 4; again while row < T
  const strips = [
    ...num(0), ...set(row), 0x03, 0x40, ...rows, 0x0b,
    ...get(W), ...get(K), ...num(32), ...mul, ...add, ...set(W), ...get(C), ...num(32), ...add, ...set(C),
    ...get(strip), ...num(1), ...add, 0x22, ...u(strip), ...get(P), 0x48, 0x0d, 0];
  const code = [...get(K), ...num(4), ...mul, ...set(As), ...get(P), ...num(32), ...mul, ...set(Cs), 0x03, 0x40, ...strips, 0x0b, 0x0b];
  const locals = vec([[8, 0x7f], [11, 0x7b], [4, 0x7f]]), body = [...locals, ...code];                       // whole numbers, 4-number packs, whole numbers
  return new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0,
    ...section(1, vec([[0x60, ...vec(Array(6).fill([0x7f])), 0]])),
    ...section(2, vec([[...str('e'), ...str('m'), 2, 0, 1]])),
    ...section(3, vec([[0]])),
    ...section(7, vec([[...str('mul'), 0, 0]])),
    ...section(10, vec([[...u(body.length), ...body]]))]);
}

export class Kernel {
  constructor() {
    this.memory = new WebAssembly.Memory({ initial: 256, maximum: 32768 }); this.used = 64; this.view();
    this.run = new WebAssembly.Instance(new WebAssembly.Module(program()), { e: { m: this.memory } }).exports.mul;
  }
  view() { this.f = new Float32Array(this.memory.buffer); }
  room(end) { const have = this.memory.buffer.byteLength; if (end > have) { this.memory.grow(Math.ceil((end - have) / 65536) + 64); this.view(); } }
  // Lay a K x N table out in strips of 8 columns at an address. Number (k, n) is found at data[start(k) + n * step].
  strips(at, K, N, data, start, step) {
    const P = Math.ceil(N / 8), from = Int32Array.from({ length: K }, (_, k) => start(k)), s2 = step * 2, s3 = step * 3, s4 = step * 4; this.room(at + P * K * 32); const f = this.f; let i = at >> 2;
    for (let p = 0; p < P; p++) {
      const o = p * 8 * step, whole = p * 8 + 8 <= N;
      if (whole) for (let k = 0; k < K; k++, i += 8) { const a = from[k] + o, b = a + s4; f[i] = data[a]; f[i + 1] = data[a + step]; f[i + 2] = data[a + s2]; f[i + 3] = data[a + s3]; f[i + 4] = data[b]; f[i + 5] = data[b + step]; f[i + 6] = data[b + s2]; f[i + 7] = data[b + s3]; }
      else for (let k = 0; k < K; k++) for (let j = 0; j < 8; j++) f[i++] = p * 8 + j < N ? data[from[k] + o + j * step] : 0;
    }
    return { at, K, N, P };
  }
  keep(...table) { const m = this.strips(this.used, ...table); this.used += m.P * m.K * 32; return m; }       // weights stay
  // A (rows x K) times a kept table -> a new rows x N array
  mul(A, rows, m) {
    const R = Math.ceil(rows / 4) * 4, a = Math.max(this.used, m.at + m.P * m.K * 32), c = a + R * m.K * 4; this.room(c + R * m.P * 32);
    this.f.set(A, a >> 2); this.f.fill(0, (a >> 2) + rows * m.K, (a >> 2) + R * m.K);
    this.run(a, m.at, c, R, m.K, m.P);
    const out = new Float32Array(rows * m.N), S = m.P * 8, from = c >> 2;
    if (S === m.N) out.set(this.f.subarray(from, from + rows * m.N)); else for (let t = 0; t < rows; t++) out.set(this.f.subarray(from + t * S, from + t * S + m.N), t * m.N);
    return out;
  }
  once(...table) { return this.strips(this.used, ...table); }                                                // a table for one product
}
