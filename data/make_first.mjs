// Writes data/first.bin: one stored run of the opening sentence and the map of the letter space, so that the page is
// alive before the 62 MB of the network have arrived. If you put your own network into model/, run this again
// (node data/make_first.mjs) or delete data/first.bin; the page then waits for the network.
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { Voice } from '../js/net.js';
import { mapOfSigns, LAYERS } from '../js/signmap.js';
const at = (p) => new URL(p, import.meta.url), bin = (p) => { const b = readFileSync(at(p)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const voice = new Voice(Object.fromEntries(['letters', 'step', 'wave'].map((n) => [n, bin(`../model/${n}.onnx`)])), JSON.parse(readFileSync(at('../model/voice.json'), 'utf8')));
const text = 'नमस्ते, म जुनेली हुँ।', signs = voice.signs(text), ids = signs.map((s) => voice.id.get(s)), c = voice.who(0, 4), see = {};
const r = voice.speak({ ids, c }, (name, data, width) => { if (!/wide$|^s[012]\/|step\/da\.\d\.at$/.test(name)) see[name] = [data, width]; });
const tables = [], parts = []; let place = 0;
function add(name, data, width, bits = 8) {                                        // 8 or 16 bits a number, between the smallest and the largest of the table
  let lo = Infinity, hi = -Infinity; for (const v of data) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const top = 2 ** bits - 1, q = (bits === 8 ? Uint8Array : Uint16Array).from(data, (v) => Math.round((v - lo) / (hi - lo || 1) * top)), b = Buffer.from(q.buffer); if (place % 2) { parts.push(Buffer.alloc(1)); place++; }
  tables.push({ name, width, bits, lo, hi, from: place, count: data.length }); parts.push(b); place += b.length;
}
for (const [name, [data, width]] of Object.entries(see)) if (!['size', 'angle'].includes(name)) add('see/' + name, data, width);
add('logSize', r.size.map((v) => Math.log(v + 1e-6)), 961); add('angle', r.angle.map((v) => v - 2 * Math.PI * Math.floor(v / (2 * Math.PI))), 961);
r.path.forEach((y, k) => add('path/' + k, y, 80)); add('mel', r.mel, 80); add('mu', r.mu, 80); add('h', r.h, 256); add('sound', r.sound, 1, 16);
const map = await mapOfSigns(voice); for (const l of LAYERS) { add('like/' + l, map.layers[l].like, map.list.length); add('at/' + l, map.layers[l].at, 2, 16); }
const blocks = [...[0, 1, 2, 3, 4, 5].map((i) => 'enc.' + i), ...[...Array(12).keys()].map((i) => 'dec.' + i), ...[0, 1, 2, 3].map((i) => 'da.' + i)].map((id) => {      // how far the picture moves without each block
  voice.off = new Set([id]); const m = voice.speak({ ids, c, lengths: r.lengths }).mel; voice.off = new Set(); let s = 0; for (let i = 0; i < m.length; i++) s += Math.abs(m[i] - r.mel[i]); return [id, +(s / m.length * 8.686).toFixed(2)]; });
const head = Buffer.from(JSON.stringify({ text, rules: { steps: [], spoken: text }, signs, lengths: Array.from(r.lengths), info: voice.info, list: map.list, blocks, tables })), size = Buffer.alloc(4); size.writeUInt32LE(head.length);
const out = Buffer.concat([size, head, ...parts]); writeFileSync(at('first.bin'), out); console.log(`first.bin: ${tables.length} tables, ${(out.length / 1e6).toFixed(2)} MB, ${(gzipSync(out).length / 1e6).toFixed(2)} MB on the way`);
