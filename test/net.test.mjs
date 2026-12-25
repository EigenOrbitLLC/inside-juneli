// Runs our JavaScript network and compares every joint with onnxruntime's numbers (make_net_cases.py wrote them).
import { readFileSync } from 'node:fs';
import { Voice } from '../js/net.js';
const at = (p) => new URL(p, import.meta.url), bin = (p) => { const b = readFileSync(at(p)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const files = Object.fromEntries(['letters', 'step', 'wave'].map((n) => [n, bin(`../model/${n}.onnx`)])), t0 = performance.now();
const voice = new Voice(files, JSON.parse(readFileSync(at('../model/voice.json'), 'utf8'))); console.log('loaded in', Math.round(performance.now() - t0), 'ms');
let bad = 0;
JSON.parse(readFileSync(at('net_cases/cases.json'), 'utf8')).forEach((k, i) => {
  const want = (n) => new Float32Array(bin(`net_cases/${i}_${n}.f32`)), ids = voice.signs(k.text).map((s) => voice.id.get(s)), c = voice.who(k.spk, k.sty), t = performance.now();
  const r = voice.speak({ ids, c, speed: k.speed, noise: want('noise') }), ms = performance.now() - t, seconds = r.sound.length / 24000;
  const part = (f) => Float32Array.from(r.size, (s, j) => s * f(r.angle[j]));
  const rows = { c: [c, 'c'], h: [r.h, 'h'], 'first guess': [r.mu, 'mu'], 'speed at step 1': [r.speeds[0], 'v0'], 'speed at step 4': [r.speeds[3], 'v3'], mel: [r.mel, 'mel'], 'spectrum, real': [part(Math.cos), 're'], 'spectrum, imaginary': [part(Math.sin), 'im'], sound: [r.sound, 'sound'] };
  if (JSON.stringify(ids) !== JSON.stringify(k.ids) || JSON.stringify(r.lengths) !== JSON.stringify(k.lengths)) { bad++; console.log('signs or lengths differ', ids, r.lengths); }
  console.log(`\n${k.text}  (${k.voice})  ${seconds.toFixed(2)} s of sound in ${Math.round(ms)} ms`);
  for (const [name, [have, file]] of Object.entries(rows)) {
    const w = want(file); let e = 0, p = 0, m = 0; for (let j = 0; j < w.length; j++) { const d = have[j] - w[j]; e += d * d; p += w[j] ** 2; m = Math.max(m, Math.abs(d)); }
    const share = Math.sqrt(e / p), ok = have.length === w.length && share < 2e-3; if (!ok) bad++;
    console.log(`  ${ok ? 'same' : 'DIFFERENT'}  ${name.padEnd(20)} typical difference ${(share * 100).toFixed(5)} %, largest ${m.toExponential(1)}  (${w.length} numbers)`);
  }
});
console.log(bad ? `\n${bad} differences` : '\nAll the same.'); process.exit(bad ? 1 : 0);
