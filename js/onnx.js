// Reads an .onnx file: the public format our three networks are published in. No library: a file is a list of
// (field number, value) pairs, called protobuf, and we only need a few of the fields.

const text = new TextDecoder();

class Reader {
  constructor(bytes) { this.b = bytes; this.i = 0; }
  number() {                                            // a "varint": 7 bits per byte, the 8th says "more follows"
    let r = 0, m = 1, c;
    do { c = this.b[this.i++]; r += (c & 127) * m; m *= 128; } while (c & 128);
    return r;
  }
  * fields() {
    while (this.i < this.b.length) {
      const key = this.number(), field = Math.floor(key / 8), kind = key & 7;
      if (kind === 0) yield [field, this.number()];
      else if (kind === 2) { const n = this.number(); yield [field, this.b.subarray(this.i, this.i += n)]; }
      else if (kind === 5) yield [field, this.b.subarray(this.i, this.i += 4)];
      else if (kind === 1) yield [field, this.b.subarray(this.i, this.i += 8)];
      else throw new Error('Not an ONNX file');
    }
  }
}
const ints = (v) => { if (typeof v === 'number') return [v]; const r = new Reader(v), out = []; while (r.i < v.length) out.push(r.number()); return out; };
const f32 = (v) => new DataView(v.buffer, v.byteOffset, 4).getFloat32(0, true);

function tensor(bytes) {
  const t = { name: '', dims: [], type: 0, raw: null };
  for (const [f, v] of new Reader(bytes).fields()) {
    if (f === 1) t.dims.push(...ints(v)); else if (f === 2) t.type = v; else if (f === 8) t.name = text.decode(v); else if (f === 9) t.raw = v;
  }
  return t;
}
function attribute(bytes) {
  let name = '', value = null; const list = [];
  for (const [f, v] of new Reader(bytes).fields()) {
    if (f === 1) name = text.decode(v); else if (f === 2) value = f32(v); else if (f === 3) value = v > 2 ** 62 ? v - 2 ** 64 : v;
    else if (f === 4) value = text.decode(v); else if (f === 5) value = tensor(v); else if (f === 8) list.push(...ints(v));
  }
  return [name, list.length ? list : value];
}
function node(bytes) {
  const n = { op: '', name: '', inputs: [], outputs: [], attributes: {} };
  for (const [f, v] of new Reader(bytes).fields()) {
    if (f === 1) n.inputs.push(text.decode(v)); else if (f === 2) n.outputs.push(text.decode(v)); else if (f === 3) n.name = text.decode(v);
    else if (f === 4) n.op = text.decode(v); else if (f === 5) { const [k, a] = attribute(v); n.attributes[k] = a; }
  }
  return n;
}

export function readOnnx(buffer) {
  let graph = null; const g = { nodes: [], tensors: new Map() };
  for (const [f, v] of new Reader(new Uint8Array(buffer)).fields()) if (f === 7) graph = v;
  if (!graph) throw new Error('Not an ONNX file');
  for (const [f, v] of new Reader(graph).fields()) {
    if (f === 1) g.nodes.push(node(v)); else if (f === 5) { const t = tensor(v); g.tensors.set(t.name, t); }
  }
  return g;
}

// 16-bit numbers -> 32-bit numbers, through a table of all 65,536 values
let HALF = null;
function halfTable() {
  HALF = new Float32Array(65536);
  for (let i = 0; i < 65536; i++) {
    const s = i & 0x8000 ? -1 : 1, e = (i >> 10) & 31, m = i & 1023;
    HALF[i] = e === 0 ? s * 2 ** -24 * m : e === 31 ? (m ? NaN : s * Infinity) : s * 2 ** (e - 15) * (1 + m / 1024);
  }
}
export function numbers(t) {
  const bytes = t.raw.slice(), n = t.dims.reduce((a, b) => a * b, 1);
  if (t.type === 1) return new Float32Array(bytes.buffer, 0, n);
  if (t.type !== 10) throw new Error('Unexpected number type ' + t.type);
  if (!HALF) halfTable();
  const h = new Uint16Array(bytes.buffer, 0, n), out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = HALF[h[i]];
  return out;
}

// The weights by the names they had in training, such as "enc.0.at.q.weight". The export left the names of the big
// matrices out, but each one is followed by adding its bias, and the bias kept its name.
// Matrices come back as [inputs][outputs]; `stored` keeps the shape in the file.
export function namedWeights(graph) {
  const out = new Map(), uses = new Map(), clean = (s) => s.replace(/^[nv]\./, '').replace(/_h$/, '');
  for (const n of graph.nodes) for (const i of n.inputs) { if (!uses.has(i)) uses.set(i, []); uses.get(i).push(n); }
  for (const [key, t] of graph.tensors) {
    if (!key.startsWith('onnx::MatMul')) { out.set(clean(key), t); continue; }
    for (const n of uses.get(key)) for (const mul of n.op === 'Cast' ? uses.get(n.outputs[0]) : [n]) {
      const add = uses.get(mul.outputs[0])[0]; out.set(clean(add.inputs.find((i) => i.endsWith('.bias'))).replace(/bias$/, 'weight'), t);
    }
  }
  // Weights that are exactly alike are stored once (a young network has many zeros); Identity lends them their other names.
  for (const n of graph.nodes) if (n.op === 'Identity' && out.has(clean(n.inputs[0]))) out.set(clean(n.outputs[0]), out.get(clean(n.inputs[0])));
  return out;
}
