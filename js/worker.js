// Runs the network beside the page, so that the page never freezes. The page sends a question, this file sends the answer.
import { Voice } from './net.js';
import { mapOfSigns } from './signmap.js';

let voice = null, last = null;                                                     // `last` is the newest full run, for "hear only the 10 strongest waves" and the like

const PIECES = {};                                                                  // a host with a size limit per file: { step: 2 } reads step.onnx.1 and step.onnx.2 (split -n 2)

async function load({ files, base, info }) {
  if (!files) {
    files = {}; const names = ['letters', 'step', 'wave'], got = [0, 0, 0], size = [16153828, 27987583, 16185916];
    const piece = async (name, i) => {
      const r = await fetch(base + name); if (!r.ok) throw new Error(`${name} did not load (${r.status})`);
      const parts = [], reader = r.body.getReader();
      for (;;) { const { done, value } = await reader.read(); if (done) return parts; parts.push(value); got[i] += value.length; postMessage({ progress: got.reduce((a, b) => a + b) / size.reduce((a, b) => a + b) }); }
    };
    await Promise.all(names.map(async (n, i) => {
      const parts = await Promise.all(PIECES[n] ? Array.from({ length: PIECES[n] }, (_, k) => piece(`${n}.onnx.${k + 1}`, i)) : [piece(`${n}.onnx`, i)]);
      files[n] = await new Blob(parts.flat()).arrayBuffer(); if (files[n].byteLength !== size[i]) throw new Error(`${n}.onnx did not arrive whole`);
    }));
    info = await (await fetch(base + 'voice.json')).json();
  }
  voice = new Voice(files, info); return { info };
}

// who speaks: mix 0 is the woman, 1 the man, anything between is a blend of the two rows of the table
function person({ mix = 0, style = 4 }) { const a = voice.who(0, style), b = voice.who(1, style); return a.map((v, i) => v + (b[i] - v) * mix); }

function run({ signs, mix, style, off = [], swap, keep, ...plan }) {
  voice.off = new Set(off); const see = {}, t = performance.now(), last4 = `s${(plan.steps ?? 4) - 1}/`;
  const look = keep && ((name, data, width) => { if (!/(wide|\.at)$/.test(name) || !name.startsWith('s') || name.startsWith(last4)) see[name] = { data, width }; });
  if (swap) { const E = voice.small.get('letters/emb.weight'), [from, to] = swap.map((s) => voice.id.get(s)), ids = signs.map((s) => voice.id.get(s));
    plan.change = (_, h) => ids.forEach((id, t2) => { if (id === from) for (let i = 0; i < 256; i++) h[t2 * 256 + i] = E[to * 256 + i] * 1.6; }); }
  const r = voice.speak({ ...plan, ids: signs.map((s) => voice.id.get(s)), c: person({ mix, style }) }, look); voice.off = new Set();
  const out = { signs, lengths: r.lengths, mel: r.mel, sound: r.sound, ms: performance.now() - t };
  if (keep) { last = { size: r.size.slice(), angle: r.angle.slice() }; Object.assign(out, { see, path: r.path, speeds: r.speeds, size: r.size, angle: r.angle, stretchedMu: r.stretchedMu, h: r.h, mu: r.mu, logLength: see.ld.data }); }
  return out;
}

// Rebuild the sound of the last run from fewer waves, or with the wrong angles
function rebuild({ strongest = 961, angles = 'network' }) {
  const { size, angle } = last, T = size.length / 961, S = size.slice(), A = angle.slice();
  for (let f = 0; f < T; f++) {
    const s = S.subarray(f * 961, f * 961 + 961);
    if (strongest < 961) { const cut = Float32Array.from(s).sort()[961 - strongest]; for (let j = 0; j < 961; j++) if (s[j] < cut) s[j] = 0; }
  }
  if (angles === 'zero') A.fill(0); if (angles === 'random') for (let i = 0; i < A.length; i++) A[i] = Math.random() * 2 * Math.PI;
  return { sound: voice.sound(S, A) };
}

const answers = {
  load, run, rebuild,
  hear: ({ picture, isMel }) => ({ sound: voice.hear(isMel ? picture : picture.map((q) => q * voice.info.std + voice.info.mean)) }),
  weights: ({ key }) => voice.weights(key),
  map: () => mapOfSigns(voice, (p) => { postMessage({ mapProgress: p }); return new Promise((go) => setTimeout(go)); }),
  list: () => [...voice.raw].map(([key, t]) => ({ key, dims: t.dims, type: t.type === 10 ? 'float16' : 'float32', inFile: t.name, bytes: t.raw.length, numbers: t.dims.reduce((a, b) => a * b, 1) })),
  nodes: () => Object.fromEntries(Object.entries(voice.graphs).map(([k, g]) => [k, g.nodes.map((n) => [n.op, n.name, n.inputs.join(' '), n.outputs.join(' ')])])),
};

onmessage = async ({ data: { id, ask, ...rest } }) => {
  try {
    const value = await answers[ask](rest), move = [], find = (v, depth = 0) => { if (!v || depth > 4) return; if (ArrayBuffer.isView(v)) { if (!move.includes(v.buffer)) move.push(v.buffer); } else if (typeof v === 'object') Object.values(v).forEach((x) => find(x, depth + 1)); };
    if (ask !== 'load' && ask !== 'list' && ask !== 'nodes') find(value);
    postMessage({ id, value }, move);
  } catch (e) { postMessage({ id, error: String(e.stack || e) }); }
};
postMessage({ ready: true });
