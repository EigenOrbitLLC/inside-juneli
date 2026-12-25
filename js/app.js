// The page. It asks the worker for runs of the network and draws what comes back. Every picture is made from the newest run.
import { $, el, svg, fmt, picture, overTime, sharp, lines, tipAt, pick, pressed, equation, wav, save, MOON, SIGNED_NIGHT, SIGNED_DAY } from './ui.js';
import { loadRules, normalize, sentences, explain } from './textrules.js';
import { VARGA, LAYERS as MAPLAYERS, twoAxes } from './signmap.js';
import { Voice, rng } from './net.js';

const BASE = globalThis.JUNELI ?? {};                                              // the single-file version keeps its data in here
let R = null, info = null, table = null, learned = null, person = 0, version = 0;  // R is the newest full run

// ---------------------------------------------------------------- the worker
const worker = BASE.worker ? new Worker(BASE.worker()) : new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }), waiting = new Map(); let count = 0;
const ask = (what, data = {}, move = []) => new Promise((ok, no) => { waiting.set(++count, [ok, no]); worker.postMessage({ id: count, ask: what, ...data }, move); });
worker.onmessage = ({ data }) => {
  if (data.progress !== undefined) { $('loadbar').firstChild.style.width = Math.min(100, data.progress * 100) + '%'; $('status').textContent = `Loading the network, ${Math.round(data.progress * 60)} of 60 MB`; return; }
  if (data.mapProgress !== undefined) { $('mapwait').textContent = data.mapProgress < 1 ? `Measuring, ${Math.round(data.mapProgress * 100)} %` : ''; return; }
  const w = waiting.get(data.id); if (!w) return; waiting.delete(data.id); data.error ? w[1](new Error(data.error)) : w[0](data.value);
};
worker.onerror = (e) => oops(e.message || 'The worker did not start.');
function oops(text) { console.error(text); $('error').replaceChildren(el('div', { className: 'err' }, 'Something went wrong. ' + String(text).split('\n')[0])); $('status').textContent = ''; }

// ---------------------------------------------------------------- the player
let moved = false; for (const e of ['wheel', 'pointerdown', 'touchstart', 'keydown']) addEventListener(e, () => { moved = true; }, { once: true, passive: true });
const land = () => { if (location.hash && !moved) $(location.hash.slice(1))?.scrollIntoView({ behavior: 'instant' }); };   // a link to a chapter: the page has grown since the browser jumped there
const audio = new Audio(); audio.preservesPitch = true; let playing = { key: '', frames: 1 }, url = '';
const sounds = { main: async () => ({ sound: R.sound, name: 'The whole network' }) };
async function hear(key, button) {
  if (playing.key === key && !audio.paused) { audio.pause(); return; }
  button?.classList.add('wait');
  try { const s = await sounds[key](); start(s.sound, key, s.name, s.sync !== false); } catch (e) { oops(e.message); } finally { button?.classList.remove('wait'); }
}
const loud = (x) => { let s = 0; for (const v of x) s += v * v; return Math.sqrt(s / x.length); };
function start(sound, key, name, sync = true, go = true) {
  if (R && key !== 'main') { const q = loud(R.sound) / loud(sound); if (q < 1) sound = sound.map((v) => v * q); }         // noise must not be louder than the voice
  URL.revokeObjectURL(url); url = URL.createObjectURL(wav(sound)); audio.src = url; audio.playbackRate = +$('rate').value; playing = { key, sound, sync: sync && R && Math.abs(sound.length - R.sound.length) < 480, seconds: sound.length / 24000 };
  $('what').textContent = name; drawWave(sound); if (go) audio.play().catch(() => {}); buttons();
}
function buttons() { document.querySelectorAll('.hear').forEach((b) => b.classList.toggle('on', !audio.paused && b.dataset.key === playing.key)); $('play').classList.toggle('on', !audio.paused); wake(); }
audio.onplay = audio.onpause = audio.onended = buttons; audio.onseeked = () => frame(true);
document.addEventListener('click', (e) => { const b = e.target.closest('.hear'); if (b && !b.disabled && R) hear(b.dataset.key, b); });
$('play').onclick = () => { if (!audio.src) return R && hear('main'); audio.paused ? audio.play() : audio.pause(); };
$('rate').onchange = () => { audio.playbackRate = +$('rate').value; };
function drawWave(x) { const [g, w, h] = sharp($('wavebox').firstChild); g.clearRect(0, 0, w, h); g.fillStyle = '#8fb2ff'; let top = 0.05; for (const v of x) top = Math.max(top, Math.abs(v)); for (let i = 0; i < w; i += 3) { let m = 0; for (let j = Math.floor(i / w * x.length), e = Math.floor((i + 3) / w * x.length); j < e; j++) m = Math.max(m, Math.abs(x[j])); const q = Math.max(1, m / top * h * 0.94); g.fillRect(i, (h - q) / 2, 2, q); } }
const seekTo = (node, e) => { const r = node.getBoundingClientRect(); if (playing.seconds) { audio.currentTime = Math.max(0, Math.min(0.999, (e.clientX - r.left) / r.width)) * playing.seconds; } };
$('wavebox').onpointerdown = (e) => { seekTo($('wavebox'), e); $('wavebox').onpointermove = (q) => seekTo($('wavebox'), q); addEventListener('pointerup', () => { $('wavebox').onpointermove = null; }, { once: true }); };
document.addEventListener('click', (e) => { const t = e.target.closest('.time'); if (t && R) { if (!playing.sync) start(R.sound, 'main', 'The whole network', true, false); seekTo(t, e); } });

// ---------------------------------------------------------------- the clock: one place decides which frame is "now"
let now = { frame: 0, sign: 0 }, drawn = -1, awake = false;
function wake() { if (!awake) { awake = true; requestAnimationFrame(tick); } }
function tick() { frame(); if (!audio.paused) requestAnimationFrame(tick); else awake = false; }
function frame(force) {
  const p = playing.seconds ? Math.min(1, audio.currentTime / playing.seconds) : 0; $('wavebox').lastChild.style.left = p * 100 + '%';
  if (!R || (!playing.sync && !force)) return;
  const T = R.mel.length / 80, f = Math.min(T - 1, Math.floor(p * T)); if (f === drawn && !force) return; drawn = f; now = { frame: f, sign: R.signAt[f] };
  document.querySelectorAll('.time>i').forEach((i) => { i.style.left = (f + 0.5) / T * 100 + '%'; });
  const h = heard(f); [...$('line').children].forEach((s) => { s.className = h > s.last ? 'done' : h >= s.first ? 'on' : ''; });
  drawStage(); if (visible($('spec'))) drawFrame(); if (visible($('paths'))) drawPaths(); if (visible($('detail'))) drawNow();
}
// The network says a sign while it is already on the next one (measured, see chapter 4), so what you hear is one sign back.
const heard = (f) => Math.max(0, R.signAt[f] - 1), heardSign = (f) => show(R.signs[heard(f)]);
let scrollWait = 0; addEventListener('scroll', () => { if (!scrollWait) scrollWait = setTimeout(() => { scrollWait = 0; if (R && audio.paused) frame(true); }, 120); }, { passive: true });
const visible = (n) => { const r = n.getBoundingClientRect(); return r.bottom > -100 && r.top < innerHeight + 100; };
const whenSeen = (node, act) => { const o = new IntersectionObserver((q) => { if (q.some((v) => v.isIntersecting)) act(); }, { rootMargin: '300px' }); o.observe(node); };

// ---------------------------------------------------------------- start
const EXAMPLES = [['नमस्ते, म जुनेली हुँ।', 'Hello, I am Juneli.'], ['हिमालमा आज हिउँ परेको छ।', 'It snowed in the mountains today.'], ['किताबको मूल्य रु. १,२५० हो।', 'The book costs 1,250 rupees.'], ['मेरो laptop को battery सकियो।', 'My laptop’s battery is empty.'], ['तपाईंलाई कस्तो छ?', 'How are you?']];
$('examples').append(...EXAMPLES.map(([ne, en]) => el('button', { type: 'button', title: ne, onclick: () => { $('text').value = ne; speak(); } }, en)));
document.querySelectorAll('[data-eq]').forEach((n) => n.prepend(equation(n.dataset.eq)));
$('form').onsubmit = (e) => { e.preventDefault(); speak(); };
$('text').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); speak(); } };
pressed($('voice'), (v) => { person = +v; speak(); });

(async () => {
  try {
    [learned] = await Promise.all([BASE.json ? BASE.json('training') : fetch('data/training.json').then((r) => r.json()), BASE.rules ? loadRules(BASE.rules()) : loadRules('lexicon/')]); curves();
    ({ info } = await ask('load', BASE.files ? await BASE.files((p) => worker.onmessage({ data: { progress: p } })) : { base: '../model/' })); table = await ask('list');
    $('loadbar').remove(); $('speak').disabled = false; $('status').textContent = '';
    $('keys').append(...info.symbols.slice(1).filter((s) => s.length === 1).map((s) => el('button', { type: 'button', onclick: () => { const t = $('text'), a = t.selectionStart, c = s; t.setRangeText(c, a, t.selectionEnd, 'end'); t.focus(); } }, s === ' ' ? 'space' : 'ािीुूृेैोौँंः'.includes(s) ? '◌' + s : s)), el('button', { type: 'button', title: 'Cuts off the vowel', onclick: () => { const t = $('text'); t.setRangeText('\u094d', t.selectionStart, t.selectionEnd, 'end'); t.focus(); } }, '◌\u094d'));
    prepareLab(); prepareLayers(); $('layers').scrollTop = 560; await speak(false); setTimeout(measureMap, 600); globalThis.READY = true; land(); const grows = new ResizeObserver(land); grows.observe(document.body); setTimeout(() => grows.disconnect(), 5000);
  } catch (e) { oops(e.message); }
})();

// ---------------------------------------------------------------- one full run
async function speak(go = true) {
  if (!info) return; const text = $('text').value.trim(); if (!text) return; const mine = ++version; $('status').textContent = 'Working…'; $('error').replaceChildren();
  try {
    const rules = explain(text), pieces = sentences(rules.spoken, 120), signs = toSigns(pieces[0] ?? rules.spoken), r = await ask('run', { signs, mix: person, keep: true }); if (mine !== version) return;
    r.rules = rules; r.signAt = []; r.lengths.forEach((n, i) => { for (let k = 0; k < n; k++) r.signAt.push(i); }); r.T = r.signAt.length; R = r; drawn = -1; tried.clear();
    const s = r.sound.length / 24000; $('status').textContent = `${s.toFixed(1)} seconds of speech, made in ${(r.ms / 1000).toFixed(1)} s${pieces.length > 1 ? '. Long text: this is its first sentence' : ''}`; $('speedfact').textContent = (s / r.ms * 1000).toFixed(1) + ' s';
    start(r.sound, 'main', 'The whole network', true, go); showAll();
  } catch (e) { oops(e.message); }
}
// The network class knows how to cut text into signs; the page only borrows that one method.
const toSigns = (text) => Voice.prototype.signs.call({ id: new Map(info.symbols.map((s, i) => [s, i])) }, text);
const show = (s) => (s === ' ' ? '␣' : 'ािीुूृेैोौँंः'.includes(s) ? '◌' + s : s);
const kindOf = (s) => (s.length === 2 ? 'half' : 'कखगघङचछजझञटठडढणतथदधनपफबभमयरलवशषसहळ'.includes(s) ? 'consonant' : 'अआइईउऊऋएऐओऔ'.includes(s) ? 'vowel' : 'ािीुूृेैोौँंः'.includes(s) ? 'mark' : 'pause');
const variant = (extra) => ask('run', { signs: R.signs, mix: person, ...extra });

function showAll() {
  // the sentence, sign by sign. Marks join the letter before them on screen, so neighbours stay in one text run.
  // A written letter can hold several signs (न् + ते), and must stay in one piece or the font takes it apart.
  const groups = []; R.signs.forEach((s, i) => { const g = groups.at(-1), k = kindOf(s); if (g && (k === 'mark' || (R.signs[i - 1].length === 2 && k !== 'pause'))) { g.text += s; g.last = i; } else groups.push({ text: s, first: i, last: i }); });
  $('line').replaceChildren(...groups.map((g) => Object.assign(el('span', { onclick: () => { if (playing.sync) audio.currentTime = R.lengths.slice(0, g.first + 1).reduce((a, b) => a + b, 0) / R.T * playing.seconds; } }, g.text === ' ' ? '\u00a0' : g.text), g)));
  $('rules').replaceChildren(R.rules.steps.length ? el('table', {}, el('tbody', {}, R.rules.steps.map((s) => el('tr', {}, el('td', {}, s.name), el('td', { className: 'deva' }, s.before, el('br'), el('b', {}, s.after)))))) : el('p', { className: 'note' }, 'This sentence needed no rule. Try the one with the price or the laptop above.'));
  const seen = new Map(info.symbols.map((s, i) => [s, i])); $('signs').replaceChildren(...R.signs.map((s) => el('button', { className: 'sign', title: 'Hear this sign', onclick: () => { chooseSign(s); alone(s); } }, el('b', {}, show(s)), el('span', {}, String(seen.get(s))))));
  stagePrepare(); drawAttention(); drawLengths(R.lengths.slice()); drawMas(); drawFlow(); drawSound(); drawLayer(); showOff(); frame(true);
}
async function alone(s) { const text = s.length === 2 ? 'अ' + s : 'ािीुूृेैोौँंः'.includes(s) ? 'क' + s : s === ' ' || kindOf(s) === 'pause' ? 'क' + s : s; const r = await ask('run', { signs: toSigns(text), mix: person }); start(r.sound, 'sign', `The sign ${show(s)}${text !== s ? ', spoken in ' + text : ''}`, false); }

// ---------------------------------------------------------------- the stage: every neuron
let stage = null, stageStep = 3, change = true;
const ROWS = () => [
  [['emb', 'Table'], ['pre.0', 'Conv 1'], ['pre.1', 'Conv 2'], ...[0, 1, 2, 3, 4, 5].map((i) => ['enc.' + i, 'Layer ' + (i + 1)]), ['h', 'Result'], ['mu', 'Guess']],
  [['inp', 'Input'], ...[...Array(12).keys()].flatMap((i) => [['dec.' + i, String(i + 1)], ...(i % 3 === 2 ? [['da.' + (i - 2) / 3, 'Look']] : [])]), ['v', 'Move']],
  [['v.i', 'Input'], ...[...Array(8).keys()].map((i) => ['v.' + i, String(i + 1)]), ['size', 'Strength'], ['angle', 'Angle']]];
pressed($('paint'), (v) => { change = v === '1'; stagePrepare(); frame(true); });
pick($('stagestep'), [[0, 1], [1, 2], [2, 3], [3, 4]], 3, (v) => { stageStep = v; stagePrepare(); frame(true); });
function stagePrepare() {
  const see = (n, row) => R.see[row === 1 ? `s${stageStep}/${n}` : n];
  stage = ROWS().map((row, r) => row.map(([id, name]) => {
    const { data, width } = see(id, r), T = data.length / width, mean = new Float32Array(width); let s = 0;
    if (change) { for (let t = 0; t < T; t++) for (let i = 0; i < width; i++) mean[i] += data[t * width + i] / T; }
    for (let i = 0; i < data.length; i++) s += (data[i] - mean[i % width]) ** 2;
    const cols = width > 400 ? 24 : width < 100 ? 4 : 8; return { id, name, row: r, data, width, mean, scale: 1 / (2.6 * Math.sqrt(s / data.length) || 1), cols, rows: Math.ceil(width / cols), pic: el('canvas', { width: cols, height: Math.ceil(width / cols) }) };
  }));
  const c = $('stage'), W = c.parentElement.clientWidth - 6, GAP = W < 600 ? 1.2 : 2.6, units = Math.max(...stage.map((r) => r.reduce((a, b) => a + b.cols + GAP, 0))), u = Math.min(6, W / units); let y = 0;
  stage.forEach((row, r) => { const w = row.reduce((a, b) => a + b.cols * u, 0), gap = Math.min(row.length > 13 ? 99 : 64, (W - w) / (row.length - 1)); let x = 0; const h = Math.max(...row.map((b) => b.rows)) * u; y += 26;
    row.forEach((b) => { b.x = x; b.w = b.cols * u; b.h = b.rows * u; b.y = y + (h - b.h) / 2; x += b.w + gap; }); row.y = y; y += h + (W < 600 ? 22 : 24); row.title = ['1  Letters: 256 neurons per layer, one state per sign', `2  Picture: 320 neurons per block, one state per frame, step ${stageStep + 1} of 4`, '3  Sound: 384 neurons per block, one state per frame'][r]; });
  c.style.height = y + 'px'; stage.u = u;
}
function drawStage() {
  if (!stage || !visible($('stage'))) return; const [g, W, H] = sharp($('stage')); g.clearRect(0, 0, W, H); g.imageSmoothingEnabled = false; const small = W < 600;
  for (const row of stage) {
    g.fillStyle = '#dbe6ff'; g.font = `600 14px "Segoe UI",system-ui,sans-serif`; g.textBaseline = 'alphabetic'; g.fillText(small ? row.title.split(':')[0] : row.title, 0, row.y - 9);
    let before = null;
    for (const b of row) {
      const t = b.row === 0 ? now.sign : now.frame, o = Math.min(t, b.data.length / b.width - 1) * b.width, im = new ImageData(b.cols, b.rows), v = b.v ??= new Float32Array(b.width);
      for (let i = 0; i < b.width; i++) { v[i] = (b.data[o + i] - b.mean[i]) * b.scale; const q = (Math.max(0, Math.min(255, 128 + v[i] * 127)) | 0) * 3; im.data.set([SIGNED_NIGHT[q], SIGNED_NIGHT[q + 1], SIGNED_NIGHT[q + 2], 255], i * 4); }
      b.pic.getContext('2d').putImageData(im, 0, 0); g.drawImage(b.pic, b.x, b.y, b.w, b.h);
      if (before && before.width === b.width) {                                    // the direct line: a block only adds to what is already there
        const top = [...v.keys()].sort((p, q) => Math.abs(v[q]) - Math.abs(v[p])).slice(0, small ? 5 : 12);
        for (const i of top) { g.strokeStyle = v[i] > 0 ? '#ff8c98' : '#8fb2ff'; g.globalAlpha = Math.min(0.75, Math.abs(v[i]) * 0.35); g.lineWidth = 1; g.beginPath(); const y1 = before.y + ((i / before.cols | 0) + 0.5) * stage.u, y2 = b.y + ((i / b.cols | 0) + 0.5) * stage.u; g.moveTo(before.x + before.w, y1); g.lineTo(b.x, y2); g.stroke(); }
        g.globalAlpha = 1;
      }
      before = b;
      if (!small) { g.fillStyle = '#a9b7da'; g.font = '13px "Segoe UI",system-ui,sans-serif'; if (b === row.at(-1)) { g.textAlign = 'right'; g.fillText(b.name, b.x + b.w, b.y + b.h + 15); g.textAlign = 'left'; } else g.fillText(b.name, b.x, b.y + b.h + 15, b.w + 16); }
    }
  }
}
const stageHit = (e) => { const r = $('stage').getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; return stage?.flat().map((b) => ({ b, x: x - b.x, y: y - b.y })).find((q) => q.x >= 0 && q.y >= 0 && q.x < q.b.w && q.y < q.b.h); };
$('stage').onpointermove = (e) => { const h = stageHit(e); if (!h) return tipAt(); const { b } = h, i = (h.y / stage.u | 0) * b.cols + (h.x / stage.u | 0); if (i >= b.width) return tipAt(); const t = b.row === 0 ? now.sign : now.frame; tipAt(e, `${layerTitle(b.id)}\nneuron ${i + 1} of ${b.width}: ${b.data[t * b.width + i].toFixed(3)}`); };
$('stage').onpointerleave = () => tipAt(); $('stage').onclick = (e) => { const h = stageHit(e); if (h) { chooseLayer(h.b.id); $('layer').scrollIntoView(); } };

// ---------------------------------------------------------------- 2. the letter space
let M = null, mapAt = 0, colour = 'place', sign = 'क', asked = false;
const HUES = { velar: '#257de0', palatal: '#c2570c', retroflex: '#00806a', dental: '#a3186b', labial: '#6a4ce2', other: '#6b7488' };
const plainOf = (s) => s[0];
const WAYS = { 0: ['plain', '#257de0'], 1: ['breathy', '#c2570c'], 2: ['voiced', '#00806a'], 3: ['voiced and breathy', '#a3186b'], 4: ['nasal', '#6a4ce2'] };
const PLACES = [['velar', 'throat (क row)'], ['palatal', 'palate (च row)'], ['retroflex', 'tongue curled (ट row)'], ['dental', 'teeth (त row)'], ['labial', 'lips (प row)']];
const KINDS = { consonant: ['consonant', '#257de0'], half: ['consonant without its vowel', '#00806a'], vowel: ['vowel', '#c2570c'], mark: ['vowel sign or nasal sign', '#a3186b'], pause: ['pause', '#6b7488'] };
const spot = (s) => { const c = plainOf(s); for (let r = 0; r < 5; r++) { const k = VARGA[r].indexOf(c); if (k >= 0) return [r, k]; } return null; };
const hue = (s) => colour === 'kind' ? KINDS[kindOf(s)][1] : !spot(s) ? '#6b7488' : colour === 'place' ? HUES[PLACES[spot(s)[0]][0]] : WAYS[spot(s)[1]][1];
async function measureMap() { if (asked) return; asked = true; try { M = await ask('map'); $('mapwait').textContent = ''; buildMap(); drawVarga(); chooseSign(sign); } catch (e) { oops(e.message); } }
const mapName = (i) => ['the letter table', 'convolution 1', 'convolution 2', ...[1, 2, 3, 4, 5, 6].map((n) => `layer ${n} of 6`), 'the final tidy-up (the encoder’s answer)'][i];
$('maplayer').textContent = mapName(0); $('maprange').oninput = (e) => { mapAt = +e.target.value; $('maplayer').textContent = mapName(mapAt); if (M) { moveMap(); drawVarga(); chooseSign(sign); } };
pressed($('mapcolour'), (v) => { colour = v; if (M) { [...$('map').children].forEach((g) => g.firstChild?.setAttribute('fill', hue(g.dataset.s))); key(); } });
function key() { const items = colour === 'place' ? [...PLACES.map(([k, n]) => [n, HUES[k]]), ['outside the grid', '#6b7488']] : colour === 'way' ? [...Object.values(WAYS), ['outside the grid', '#6b7488']] : Object.values(KINDS); $('mapkey').replaceChildren(...items.map(([n, c]) => el('span', {}, el('i', { style: 'background:' + c }), n))); }
function buildMap() { $('map').replaceChildren(...M.list.map((s, i) => { const g = svg('g', { tabindex: 0, role: 'button', 'aria-label': s }, svg('circle', { r: 16, fill: hue(s) }), svg('text', { y: 6, fill: '#fff' }, show(s))); g.dataset.s = s; g.onclick = () => { chooseSign(s); alone(s); }; g.onkeydown = (e) => { if (e.key === 'Enter') g.onclick(); }; return g; })); key(); moveMap(); }
function moveMap() {
  const at = M.layers[MAPLAYERS[mapAt]].at, n = at.length / 2, xs = Array.from({ length: n }, (_, i) => at[i * 2]), ys = Array.from({ length: n }, (_, i) => at[i * 2 + 1]), [a, b, c, d] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const X = xs.map((v) => 24 + (v - a) / (b - a) * 752), Y = ys.map((v) => 24 + (v - c) / (d - c) * 512);
  for (let t = 0; t < 200; t++) { let moved = false; for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) { const dx = X[i] - X[j] || 0.1, dy = Y[i] - Y[j], r = Math.hypot(dx, dy); if (r < 33) { const q = (33.5 - r) / r / 2; X[i] += dx * q; Y[i] += dy * q; X[j] -= dx * q; Y[j] -= dy * q; moved = true; } } for (let i = 0; i < n; i++) { X[i] = Math.max(18, Math.min(782, X[i])); Y[i] = Math.max(18, Math.min(542, Y[i])); } if (!moved) break; }
  [...$('map').children].forEach((g, i) => g.setAttribute('style', `transform:translate(${X[i].toFixed(1)}px,${Y[i].toFixed(1)}px)`));
}
const near = (layer, s, n = 6) => { const N = M.list.length, i = M.list.indexOf(s), l = M.layers[layer].like; return M.list.map((q, j) => [q, l[i * N + j]]).filter(([q]) => q !== s).sort((a, b) => b[1] - a[1]).slice(0, n); };
function chooseSign(s) {
  if (!M || !M.list.includes(s)) { sign = s; return; } sign = s; [...$('map').children].forEach((g) => { g.classList.toggle('sel', g.dataset.s === s); if (g.dataset.s === s) $('map').append(g); });
  // appending moves the chosen sign to the front; keep the order of the list in step with it
  const order = [...$('map').children].map((g) => g.dataset.s); if (order.some((q, i) => q !== M.list[i])) { const kids = Object.fromEntries([...$('map').children].map((g) => [g.dataset.s, g])); $('map').replaceChildren(...M.list.map((q) => kids[q])); }
  const layer = MAPLAYERS[mapAt], list = near(layer, s), strip = el('canvas', { className: 'pix', style: 'height:56px;margin:6px 0 2px' });
  $('card').replaceChildren(el('div', { className: 'row' }, el('p', { className: 'big' }, show(s)), el('button', { onclick: () => alone(s) }, 'Hear it')), el('h3', {}, `Closest after ${mapName(mapAt)}`),
    el('div', { className: 'bars' }, list.map(([q, v]) => el('div', { title: 'Hear ' + q, style: 'cursor:pointer', onclick: () => { chooseSign(q); alone(q); } }, el('span', { className: 'deva' }, show(q)), el('i', { style: `width:${Math.max(1, v * 100)}%` }), el('span', {}, v.toFixed(2))))),
    el('p', { className: 'note', style: 'margin-top:10px' }, 'The number is the cosine: 1 means the same direction, 0 means unrelated.'), el('h3', { className: 'gap' }, 'Its 256 numbers in the letter table'), strip);
  ask('weights', { key: 'letters/emb.weight' }).then(({ data }) => { const i = info.symbols.indexOf(s); picture(strip, data.subarray(i * 256, i * 256 + 256), 4, 64, { lo: -2.5, hi: 2.5, colours: SIGNED_DAY }); });
}
function drawVarga() {
  const letters = VARGA.join(''), n = M.list.length, at = [...letters].map((c) => M.list.indexOf(c)), get = (l, a, b) => M.layers[l].like[at[a] * n + at[b]], box = $('varga'), c = el('canvas', { style: 'aspect-ratio:1' }), data = new Float32Array(625);
  for (let a = 0; a < 25; a++) for (let b = 0; b < 25; b++) data[a * 25 + b] = a === b ? NaN : get(MAPLAYERS[mapAt], a, b); const limit = mapAt < 3 ? 0.25 : 0.6; for (let a = 0; a < 25; a++) data[a * 26] = limit;
  picture(c, data, 25, 25, { lo: -limit, hi: limit, colours: SIGNED_DAY }); c.onpointermove = (e) => { const r = c.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * 25 | 0, y = (e.clientY - r.top) / r.height * 25 | 0; if (x > 24 || y > 24 || x < 0 || y < 0) return; tipAt(e, `${letters[y]} and ${letters[x]}: ${x === y ? 'the same letter' : get(MAPLAYERS[mapAt], y, x).toFixed(2)}`); }; c.onpointerleave = () => tipAt();
  box.replaceChildren(el('div', { className: 'y' }, [...letters].map((q) => el('span', {}, q))), c, el('div', { className: 'x' }, [...letters].map((q) => el('span', {}, q))));
  const mean = (l, f) => { let s = 0, k = 0; for (let a = 0; a < 25; a++) for (let b = 0; b < 25; b++) if (a !== b && f((a / 5 | 0) === (b / 5 | 0), a % 5 === b % 5)) { s += get(l, a, b); k++; } return s / k; };
  const rows = MAPLAYERS.map((l) => mean(l, (r) => r)), cols = MAPLAYERS.map((l) => mean(l, (r, k) => k)), rest = MAPLAYERS.map((l) => mean(l, (r, k) => !r && !k)), hits = (l) => { let h = 0; for (let a = 0; a < 25; a++) { let b = 0, v = -9; for (let j = 0; j < 25; j++) if (j !== a && get(l, a, j) > v) { v = get(l, a, j); b = j; } if ((a / 5 | 0) === (b / 5 | 0) || a % 5 === b % 5) h++; } return h; };
  const f2 = (v) => v.toFixed(2).replace('-', '−');
  $('vargatext').textContent = `In the letter table, ${hits('emb')} of the 25 letters already have their closest neighbour in their own row or column. By chance it would be about 8. But the trace is faint: letters of one row have a likeness of ${f2(rows[0])}, unrelated ones ${f2(rest[0])}. After the encoder it is ${f2(rows.at(-1))} for a row and ${f2(cols.at(-1))} for a column, against ${f2(rest.at(-1))} for unrelated letters. In the end the way of speaking counts more than the place.`;
  lines($('vargaline'), { x: MAPLAYERS.map((_, i) => i), series: [{ name: 'same row', y: rows, colour: '#257de0' }, { name: 'same column', y: cols, colour: '#c2570c' }, { name: 'neither', y: rest, colour: '#6b7488' }], yMin: Math.min(-0.15, ...rest), xLabel: '', tip: { x: (i) => ['Table', 'C1', 'C2', '1', '2', '3', '4', '5', '6', 'End'][i] } });
}

// ---------------------------------------------------------------- 3. the encoder
let al = 0, ah = 0; pick($('attlayer'), [0, 1, 2, 3, 4, 5].map((i) => [i, i + 1]), 0, (v) => { al = v; drawAttention(); }); pick($('atthead'), [0, 1, 2, 3].map((i) => [i, i + 1]), 0, (v) => { ah = v; drawAttention(); });
function drawAttention() {
  const T = R.signs.length, all = R.see[`letters/enc.${al}.at`].data, d = all.subarray(ah * T * T, (ah + 1) * T * T), c = el('canvas', { style: 'aspect-ratio:1' }); let max = 0; for (const v of d) max = Math.max(max, v); picture(c, d, T, T, { lo: 0, hi: Math.min(1, max), colours: MOON });
  const every = T > 34 ? 2 : 1, tag = (s, i) => el('span', {}, i % every ? '' : show(s)); $('att').replaceChildren(el('div', { className: 'y' }, R.signs.map(tag)), c, el('div', { className: 'x' }, R.signs.map(tag)));
  c.onpointermove = (e) => { const r = c.getBoundingClientRect(), x = Math.min(T - 1, (e.clientX - r.left) / r.width * T | 0), y = Math.min(T - 1, (e.clientY - r.top) / r.height * T | 0); tipAt(e, `${show(R.signs[y])} (place ${y + 1}) looks at ${show(R.signs[x])} (place ${x + 1}): ${(d[y * T + x] * 100).toFixed(1)} %`); }; c.onpointerleave = () => tipAt();
  let self = 0, close = 0, spread = 0; for (let a = 0; a < T; a++) for (let b = 0; b < T; b++) { const v = d[a * T + b]; if (a === b) self += v / T; else if (Math.abs(a - b) <= 2) close += v / T; spread += v * Math.abs(a - b) / T; }
  $('atttext').textContent = `In this sentence, layer ${al + 1}, head ${ah + 1} puts ${Math.round(self * 100)} % of its look on the sign itself, ${Math.round(close * 100)} % on the two signs before and after, and ${Math.round((1 - self - close) * 100)} % further away. On average it looks ${spread.toFixed(1)} signs away.`;
  overTime($('mupic'), R.stretchedMu, 80, { lo: -1.6, hi: 2 });
}
sounds.mu = async () => ({ ...(await ask('hear', { picture: R.stretchedMu })), name: 'Only the first guess μ' });

// ---------------------------------------------------------------- 4. lengths
let mine = [];
function drawLengths(L) {
  mine = L; const s = $('lengths'), W = s.parentElement.clientWidth, n = L.length, w = W / n, H = 260, top = Math.max(16, ...R.lengths) * 1.3, Y = (v) => (1 - v / top) * (H - 52) + 20; s.setAttribute('viewBox', `0 0 ${W} ${H}`); s.replaceChildren();
  L.forEach((v, i) => { const hot = v !== R.lengths[i]; s.append(svg('rect', { x: i * w + 1, width: Math.max(1, Math.min(w - 2, 44)), y: Y(v), height: H - 32 - Y(v), rx: Math.min(4, w / 4), fill: hot ? '#c8102e' : '#257de0' }), svg('text', { x: i * w + Math.min(w, 46) / 2, y: H - 10, 'text-anchor': 'middle', 'font-size': Math.min(20, w * 0.9), class: 'deva', fill: '#121a2f' }, show(R.signs[i]))); if (w > 24) s.append(svg('text', { x: i * w + Math.min(w, 46) / 2, y: Y(v) - 6, 'text-anchor': 'middle', 'font-size': 13, fill: '#55607a' }, String(v))); });
  $('lengthsum').textContent = `${L.reduce((a, b) => a + b, 0)} frames, ${(L.reduce((a, b) => a + b, 0) / 50).toFixed(2)} seconds`;
  s.onpointerdown = (e) => { s.setPointerCapture(e.pointerId); const move = (q) => { const r = s.getBoundingClientRect(), i = Math.max(0, Math.min(n - 1, (e.clientX - r.left) / r.width * n | 0)), v = Math.round((1 - ((q.clientY - r.top) * H / r.height - 20) / (H - 52)) * top); mine[i] = Math.max(1, Math.min(Math.round(top), v)); drawLengths(mine); }; move(e); s.onpointermove = move; s.onpointerup = () => { s.onpointermove = null; }; };
  s.onpointercancel = () => { s.onpointermove = null; };
}
$('lengthreset').onclick = () => drawLengths(R.lengths.slice());
sounds.lengths = async () => ({ ...(await variant({ lengths: mine.slice() })), name: 'With your lengths' });
// The search used in training, run here on the finished picture instead of a recording
function drawMas() {
  const T = R.T, n = R.signs.length, y = R.path.at(-1), mu = R.mu, L = new Float32Array(n * T); for (let i = 0; i < n; i++) for (let j = 0; j < T; j++) { let s = 0; for (let k = 0; k < 80; k++) s -= (y[j * 80 + k] - mu[i * 80 + k]) ** 2; L[i * T + j] = s / 2; }
  const Q = new Float64Array(n * T).fill(-Infinity), step = new Uint8Array(n * T); for (let j = 0; j < T; j++) for (let i = 0; i < n; i++) { const stay = j ? Q[i * T + j - 1] : i === 0 ? 0 : -Infinity, next = j && i ? Q[(i - 1) * T + j - 1] : -Infinity; step[i * T + j] = next > stay; Q[i * T + j] = Math.max(stay, next) + L[i * T + j]; }
  const at = []; for (let j = T - 1, i = n - 1; j >= 0; j--) { at[j] = i; if (step[i * T + j]) i--; }
  const c = $('maspic'), pic = L.slice(); let lo = 0; for (const v of L) lo = Math.min(lo, v); picture(c, pic, n, T, { lo: lo * 0.75, hi: 0, height: 300 }); const g = c.getContext('2d'); g.fillStyle = '#ff5068'; at.forEach((i, j) => g.fillRect(j, i, 1, 1));
  const same = at.filter((i, j) => i === R.signAt[j]).length; $('mastext').textContent = `The search, run on the picture made for this sentence. Rows are signs, columns are frames, bright means a good fit, red is the path it found. It puts ${Math.round(same / T * 100)} % of the frames on the sign that really made them.`;
}

// ---------------------------------------------------------------- 5. the decoder
const speechRange = { lo: -2.2, hi: 2.2 };
function drawFlow() {
  const box = $('steps'), n = R.path.length; box.replaceChildren(...R.path.map((y, k) => { const c = el('canvas'); overTime(c, y, 80, speechRange); return el('figure', {}, el('div', { className: 'time' }, c, el('i')), el('figcaption', {}, k === 0 ? 'Start: pure noise' : k === n - 1 ? 'After step 4: finished' : `After step ${k}`), el('button', { className: 'hear', 'data-key': 'path' + k }, 'Hear')); }));
  R.path.forEach((y, k) => { sounds['path' + k] = async () => ({ ...(await ask('hear', { picture: y })), name: k ? `After step ${k} of 4` : 'The noise at the start' }); });
  drawMix(); preparePaths(); $('ksteps').value = 2; $('ktemp').value = 60; $('kseed').value = 0; knobNames(); overTime($('knobpic'), R.path.at(-1), 80, { ...speechRange, height: 200 }); $('knobtext').textContent = ''; drawFrames();
  $('depth').replaceChildren(...DEPTHS.map((d) => { const c = el('canvas', { width: 10, height: 10, style: 'height:90px' }); return el('figure', {}, el('div', { className: 'time' }, c, el('i')), el('figcaption', {}, d === 12 ? 'All 12 blocks' : d === 1 ? '1 block' : `${d} blocks`), el('button', { className: 'hear', style: 'width:100%;justify-content:center', 'data-key': 'depth' + d }, 'Hear')); })); depthFor = 0; if (visible($('depth'))) fillDepth();
}
const DEPTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], tried = new Map(); let depthFor = 0;
const once = (key, make) => { if (!tried.has(key)) tried.set(key, make()); return tried.get(key); };
async function fillDepth() { if (!R || depthFor === version) return; const v = depthFor = version; for (const d of DEPTHS) { if (v !== version) return; const r = await once('depth' + d, () => variant({ stopAfter: d })); if (v !== version) return; const c = $('depth').children[d - 1].querySelector('canvas'); overTime(c, r.mel, 80, { lo: -9, hi: 0.5, height: 90 }); } }
whenSeen($('depth'), fillDepth); DEPTHS.forEach((d) => { sounds['depth' + d] = async () => ({ ...(await once('depth' + d, () => variant({ stopAfter: d }))), name: `Read out after ${d} of 12 blocks` }); });

let mixed = null, extraNoise = null; $('tmix').oninput = () => drawMix();
function drawMix() { const t = $('tmix').value / 100, x1 = R.path.at(-1); if (extraNoise?.length !== x1.length) { const b = rng(77); extraNoise = Float32Array.from(x1, () => b()); } mixed = x1.map((v, i) => (1 - (1 - 1e-4) * t) * extraNoise[i] + t * v); $('tval').textContent = t.toFixed(2); overTime($('tpic'), mixed, 80, { ...speechRange, height: 130 }); }
sounds.tmix = async () => ({ ...(await ask('hear', { picture: mixed })), name: `Speech and noise mixed at t = ${$('tval').textContent}` });

let P = null;
function preparePaths() { const end = R.path.at(-1), T = R.T, mean = new Float32Array(80); for (let i = 0; i < end.length; i++) mean[i % 80] += end[i] / T; const rows = Array.from({ length: T }, (_, f) => end.slice(f * 80, f * 80 + 80).map((v, i) => v - mean[i])), axes = twoAxes(rows).axes; P = R.path.map((y) => Array.from({ length: T }, (_, f) => axes.map((a) => { let s = 0; for (let i = 0; i < 80; i++) s += (y[f * 80 + i] - mean[i]) * a[i]; return s; }))); }
function drawPaths() {
  if (!P) return; const [g, W, H] = sharp($('paths')), all = P.flat(), q = (k, p) => { const s = all.map((v) => v[k]).sort((a, b) => a - b); return s[Math.floor(p * (s.length - 1))]; }, b = P.box ??= [q(0, 0), q(0, 1), q(1, 0), q(1, 1)], X = (v) => 8 + (v[0] - b[0]) / (b[1] - b[0]) * (W - 16), Y = (v) => 8 + (v[1] - b[2]) / (b[3] - b[2]) * (H - 16);
  g.clearRect(0, 0, W, H); const go = (f, c, w, a) => { g.strokeStyle = c; g.lineWidth = w; g.globalAlpha = a; g.beginPath(); P.forEach((s, k) => (k ? g.lineTo(X(s[f]), Y(s[f])) : g.moveTo(X(s[f]), Y(s[f])))); g.stroke(); g.globalAlpha = 1; };
  for (let f = 0; f < R.T; f++) { go(f, '#5f86d8', 1, 0.28); } for (let f = 0; f < R.T; f++) { g.fillStyle = '#5f86d8'; g.beginPath(); g.arc(X(P[0][f]), Y(P[0][f]), 1.6, 0, 7); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.arc(X(P.at(-1)[f]), Y(P.at(-1)[f]), 2.6, 0, 7); g.fill(); }
  const f = now.frame; go(f, '#ff5068', 3, 1); P.forEach((s) => { g.fillStyle = '#ff5068'; g.beginPath(); g.arc(X(s[f]), Y(s[f]), 4.5, 0, 7); g.fill(); });
}
const STEPS = [1, 2, 4, 8, 16, 32], knobs = () => ({ steps: STEPS[$('ksteps').value], temperature: $('ktemp').value / 100, seed: +$('kseed').value });
function knobNames() { const k = knobs(); $('kstepsv').textContent = k.steps; $('ktempv').textContent = k.temperature.toFixed(2); $('kseedv').textContent = k.seed; }
let knobWait = 0; for (const i of ['ksteps', 'ktemp', 'kseed']) $(i).oninput = () => { knobNames(); clearTimeout(knobWait); knobWait = setTimeout(runKnobs, 250); };
async function runKnobs() { const k = knobs(), r = await once(JSON.stringify(k), () => variant(k)); overTime($('knobpic'), r.mel, 80, { lo: -9, hi: 0.5, height: 200 }); $('knobtext').textContent = `${k.steps} ${k.steps === 1 ? 'step' : 'steps'} took ${(r.ms / 1000).toFixed(2)} s`; return r; }
sounds.knobs = async () => ({ ...(await runKnobs()), name: `${knobs().steps} steps, noise ${knobs().temperature}, seed ${knobs().seed}` });

let dl = 0, dh = 0; pick($('dalayer'), [0, 1, 2, 3].map((i) => [i, i + 1]), 0, (v) => { dl = v; drawFrames(); }); pick($('dahead'), [0, 1, 2, 3, 4].map((i) => [i, i + 1]), 0, (v) => { dh = v; drawFrames(); });
function drawFrames() { const a = R.see[`s3/step/da.${dl}.at`], T = a.width, d = a.data.subarray(dh * T * T, (dh + 1) * T * T).map(Math.sqrt); let m = 0; for (const v of d) m = Math.max(m, v); picture($('dapic'), d, T, T, { lo: 0, hi: m }); $('dapic').onpointermove = (e) => { const r = $('dapic').getBoundingClientRect(), x = Math.min(T - 1, (e.clientX - r.left) / r.width * T | 0), y = Math.min(T - 1, (e.clientY - r.top) / r.height * T | 0); tipAt(e, `The frame at ${(y / 50).toFixed(2)} s (${heardSign(y)}) looks at ${(x / 50).toFixed(2)} s (${heardSign(x)}): ${(d[y * T + x] ** 2 * 100).toFixed(1)} %`); }; $('dapic').onpointerleave = () => tipAt(); }

// ---------------------------------------------------------------- 6. the vocoder
const TOP = [1, 2, 3, 5, 10, 30, 100, 300, 961]; $('topk').oninput = () => { $('topv').textContent = TOP[$('topk').value]; drawFrame(); };
sounds.top = async () => ({ ...(await ask('rebuild', { strongest: TOP[$('topk').value] })), name: `Only the ${TOP[$('topk').value]} strongest tones of every frame` });
sounds.zero = async () => ({ ...(await ask('rebuild', { angles: 'zero' })), name: 'All angles zero' }); sounds.random = async () => ({ ...(await ask('rebuild', { angles: 'random' })), name: 'Random angles' });
function drawSound() { overTime($('melpic'), R.mel, 80, { lo: -9, hi: 0.5, height: 220 }); overTime($('sizepic'), R.size.map((v) => Math.log(v + 1e-4)), 961, { lo: -6, hi: 4, height: 300 }); }
function drawFrame() {
  const f = now.frame, s = R.size.subarray(f * 961, f * 961 + 961), a = R.angle.subarray(f * 961, f * 961 + 961), k = TOP[$('topk').value], cut = Float32Array.from(s).sort()[961 - k], n = $('spec'), W = n.clientWidth, H = 230, dB = (v) => Math.max(-50, 20 * Math.log10(v + 1e-6)), Y = (v) => 14 + (1 - (dB(v) + 50) / 90) * (H - 46), X = (j) => 4 + j / 961 * (W - 8);
  n.setAttribute('viewBox', `0 0 ${W} ${H}`); n.replaceChildren(svg('path', { d: 'M' + Array.from(s, (v, j) => `${X(j).toFixed(1)} ${Y(v).toFixed(1)}`).join('L'), fill: 'none', stroke: '#257de0', 'stroke-width': 1.5 }));
  if (k <= 100) s.forEach((v, j) => { if (v >= cut) n.append(svg('circle', { cx: X(j), cy: Y(v), r: k > 30 ? 2 : 4, fill: '#c8102e' })); });
  for (const hz of [0, 3000, 6000, 9000, 12000]) n.append(svg('text', { x: Math.min(W - 4, Math.max(4, X(hz / 12.5))), y: H - 6, 'font-size': 13, fill: '#55607a', 'text-anchor': hz ? hz === 12000 ? 'end' : 'middle' : 'start' }, fmt(hz) + (hz === 12000 ? ' Hz' : '')));
  n.append(svg('text', { x: W - 4, y: 14, 'text-anchor': 'end', 'font-size': 13, fill: '#55607a' }, `Strength of the 961 tones at ${(f / 50).toFixed(2)} s, ${heardSign(f)}`));
  n.onpointermove = (e) => { const r = n.getBoundingClientRect(), j = Math.max(0, Math.min(960, Math.round(((e.clientX - r.left) - 4) / (W - 8) * 961))); tipAt(e, `Tone ${j}: ${fmt(j * 12.5)} Hz\nstrength ${s[j].toFixed(3)}, angle ${(((a[j] % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) * 180 / Math.PI).toFixed(0)}°`); }; n.onpointerleave = () => tipAt();
  const wave = (only) => { const y = new Float32Array(480); for (let j = 0; j < 961; j++) { if (only && s[j] < cut) continue; if (s[j] < 1e-3) continue; const w = 2 * Math.PI * j * 4 / 1920, m = s[j] * (j && j < 960 ? 2 : 1) / 1920; for (let i = 0; i < 480; i++) y[i] += m * Math.cos(w * i + a[j]); } return y.map((v, i) => v * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / 480))); }, full = wave(false), part = k < 961 ? wave(true) : null, top = Math.max(0.02, ...full.map(Math.abs)), q = $('frame'), HH = 190, path = (y) => 'M' + Array.from(y, (v, i) => `${(i / 479 * W).toFixed(1)} ${(HH / 2 - 8 - Math.max(-1.1, Math.min(1.1, v / top)) * 70).toFixed(1)}`).join('L');
  q.setAttribute('viewBox', `0 0 ${W} ${HH}`); q.replaceChildren(svg('path', { d: path(full), fill: 'none', stroke: part ? '#b9c7e6' : '#257de0', 'stroke-width': 1.5 }), ...(part ? [svg('path', { d: path(part), fill: 'none', stroke: '#c8102e', 'stroke-width': 2 })] : []), svg('text', { x: 4, y: HH - 6, 'font-size': 13, fill: '#55607a' }, part ? `Added up: all 961 tones (pale) and the ${k} strongest (red), 80 ms` : 'All 961 tones added up: 80 ms of sound'));
}

// ---------------------------------------------------------------- 7. every layer
const CONVBLOCK = (n, i) => ({ weights: ['dw', 'ad', 'p1', 'p2'].map((w) => `step/dec.${i}.${w}.weight`), wide: `step/dec.${i}.wide`, into: `step/dec.${i}.p2`, code: ['convBlock', 'steer', 'depthwise'], eq: ['z = ( 1 + \\alpha ) \\cdot \\op{norm}( \\op{conv}_7 ( x ) ) + \\beta', '\\op{out} = x + ( 1 + \\gamma ) \\cdot W_2 \\op{gelu}( W_1 z )', '( \\alpha , \\beta , \\gamma ) = A e'], text: `A ConvNeXt block. Each of the 320 channels first looks along time on its own (7 frames, ${[1, 2, 4][i % 3]} apart). Then 960 hidden neurons mix the channels. The vector e, made of the time, the person and the manner, stretches (α), shifts (β) and gates (γ) the block.` });
const DETAIL = {
  emb: { title: 'Letter table', weights: ['letters/emb.weight'], code: ['signs'], eq: ['h_i = 1.6 \\cdot E[ s_i ]'], text: 'One row of 256 numbers for each of the 98 signs. Reading a letter means looking up its row.' },
  h: { title: 'Encoder’s answer', weights: [], code: ['letters'], eq: [], text: 'The state of every sign after six layers and a last normalisation. The decoder reads it, stretched to the length of each sign.' },
  mu: { title: 'First guess', weights: ['letters/mu.weight'], code: ['linear'], eq: ['\\mu_i = W h_i + b'], text: '80 loudness values per sign. In training this alone must come as near to the recording as it can.' },
  'dp.1': { title: 'Length predictor', weights: ['letters/dp.0.weight', 'letters/dp.1.weight', 'letters/do.weight'], code: ['letters'], eq: ['\\ell_i = \\op{out}( \\op{relu}( \\op{conv}( \\op{relu}( \\op{conv}( h ) ) ) ) )'], text: 'Two small convolutions and one output number per sign. During training its errors do not flow back into the encoder.' },
  inp: { title: 'Input of the decoder', weights: ['step/inp.weight', 'step/te.0.weight', 'step/te.2.weight', 'step/cd.weight'], code: ['step'], eq: ['x = W [ y_t ; \\mu ; h ]'], text: 'Joins 80 numbers of the present picture, 80 of the first guess and 256 of the encoder for every frame.' },
  v: { title: 'Direction to move', weights: ['step/out.weight'], code: ['speak'], eq: ['v = W \\op{norm}( x ) + b'], text: 'The answer of the decoder: for each of the 80 bands, up or down and how fast.' },
  'v.i': { title: 'Input of the vocoder', weights: ['wave/i.weight'], code: ['wave'], eq: ['x = \\op{norm}( \\op{conv}_7 ( \\frac{m + 5.5}{2.5} ) )'], text: 'Reads 7 neighbouring columns of the picture at once.' },
  size: { title: 'Strength of 961 tones', weights: ['wave/o.weight'], code: ['wave'], eq: ['s = e^{\\op{min}( m , 6 )}'], text: 'The first half of the last table’s output, as a power of e. The limit of 6 protects your ears from a wild guess.' },
  angle: { title: 'Angle of 961 tones', weights: ['wave/o.weight'], code: ['frame', 'sound'], eq: ['X_k = s_k ( \\op{cos} p_k + i \\op{sin} p_k )'], text: 'The second half: at which point of its swing each tone starts. This is what makes speech crisp.' },
};
[0, 1].forEach((i) => { DETAIL['pre.' + i] = { title: `Convolution ${i + 1}`, weights: [`letters/pre.${i}.weight`], code: ['conv', 'linear'], eq: ['h = h + \\op{gelu}( \\op{conv}_5 ( h ) )'], text: 'Every sign sees two neighbours on each side. This is where letters first meet.' }; });
[0, 1, 2, 3, 4, 5].forEach((i) => { DETAIL['enc.' + i] = { title: `Encoder layer ${i + 1}`, weights: ['at.q', 'at.o', 'c1', 'c2'].map((w) => `letters/enc.${i}.${w}.weight`), wide: `letters/enc.${i}.wide`, into: `letters/enc.${i}.c2`, code: ['encoderLayer', 'attention'], eq: ['h = h + \\op{look}( \\op{norm}( h ) )', 'h = h + \\op{conv}_3 ( \\op{gelu}( \\op{conv}_3 ( \\op{norm}( h ) ) ) )'], text: 'First every sign looks at all others with 4 heads, then 512 hidden neurons work on each sign and its direct neighbours.' }; });
[...Array(12).keys()].forEach((i) => { DETAIL['dec.' + i] = { title: `Decoder block ${i + 1}`, ...CONVBLOCK('dec', i) }; });
[0, 1, 2, 3].forEach((i) => { DETAIL['da.' + i] = { title: `Look ${i + 1}, after block ${i * 3 + 3}`, weights: ['at.q', 'at.o', 'ad'].map((w) => `step/da.${i}.${w}.weight`), code: ['lookBlock', 'attention'], eq: ['\\op{out} = x + \\gamma \\cdot \\op{look}( ( 1 + \\alpha ) \\cdot \\op{norm}( x ) + \\beta )'], text: 'Every frame looks at all frames of the sentence, with 5 heads.' }; });
[...Array(8).keys()].forEach((i) => { DETAIL['v.' + i] = { title: `Vocoder block ${i + 1}`, weights: ['dw', 'a', 'b'].map((w) => `wave/b.${i}.${w}.weight`), wide: `wave/b.${i}.wide`, into: `wave/b.${i}.b`, code: ['wave'], eq: ['x = x + g \\cdot W_2 \\op{gelu}( W_1 \\op{norm}( \\op{conv}_7 ( x ) ) )'], text: '384 channels look along time (7 frames), then 1,152 hidden neurons mix them. g is one learned volume knob per channel.' }; });
const NETS = [['Letters', 'letters', ['emb', 'pre.0', 'pre.1', ...[0, 1, 2, 3, 4, 5].map((i) => 'enc.' + i), 'h', 'mu', 'dp.1']], ['Picture', 'step', ['inp', ...[...Array(12).keys()].flatMap((i) => ['dec.' + i, ...(i % 3 === 2 ? ['da.' + (i - 2) / 3] : [])]), 'v']], ['Sound', 'wave', ['v.i', ...[...Array(8).keys()].map((i) => 'v.' + i), 'size', 'angle']]];
const layerTitle = (id) => DETAIL[id]?.title ?? id, netOf = (id) => NETS.find((n) => n[2].includes(id));
let chosen = 'dec.0', weightKey = '', layerStep = 3, W2 = null;
const sizeOf = (id) => { const pre = netOf(id)[1] + '/' + (id.startsWith('v.') && id !== 'v.i' ? 'b.' + id.slice(2) : id === 'v.i' ? 'i' : id === 'v' ? 'out' : id === 'dp.1' ? 'dp' : id); return id === 'h' ? 0 : table.filter((t) => id === 'angle' ? false : id === 'size' ? /wave\/(o|n1)\./.test(t.key) : id === 'inp' ? /step\/(inp|te|cd)/.test(t.key) : id === 'dp.1' ? /letters\/(dp|dn|do)\./.test(t.key) : t.key.startsWith(pre + '.')).reduce((a, t) => a + t.numbers, 0); };
function prepareLayers() { const big = Math.max(...NETS.flatMap((n) => n[2]).map(sizeOf)); $('layers').replaceChildren(...NETS.flatMap(([name, key, ids], i) => [el('h3', {}, `${i + 1}  ${name}, ${(table.filter((t) => t.key.startsWith(key + '/')).reduce((a, t) => a + t.numbers, 0) / 1e6).toFixed(1)} million weights`), ...ids.map((id) => el('button', { type: 'button', 'data-id': id, ariaPressed: String(id === chosen), onclick: () => chooseLayer(id) }, el('span', {}, layerTitle(id)), el('small', {}, sizeOf(id) ? fmt(sizeOf(id)) : ''), el('em', { style: `width:${sizeOf(id) / big * 100}%` })))])); }
function chooseLayer(id) { chosen = id; weightKey = ''; W2 = null; $('layers').querySelectorAll('button').forEach((b) => { b.ariaPressed = String(b.dataset.id === id); if (b.dataset.id === id) $('layers').scrollTop = b.offsetTop - $('layers').offsetTop - 120; }); drawLayer(); }
function codeOf(names) { return names.map((n) => Voice.prototype[n].toString().replace(/^ {2}/gm, '').replace(/[ \t]{3,}\/\//g, '   //')).join('\n\n'); }
async function drawLayer() {
  const D = DETAIL[chosen], id = chosen, step = netOf(id)[1] === 'step', a = R.see[step ? `s${layerStep}/${id}` : id], signsWide = netOf(id)[1] === 'letters', box = $('detail'), act = el('canvas'), heat = el('canvas', { className: 'pix' }), hist = svg('svg', { height: 120, style: 'width:100%' }), wires = el('canvas', { id: 'wires', style: 'width:100%;height:340px;display:block' }), wpick = el('span', { className: 'seg' }), wtext = el('p', { className: 'note' }), spick = el('span', { className: 'seg' });
  const lay = signsWide ? stretchRows(a.data, a.width) : a.data, mean = new Float32Array(a.width); for (let i = 0; i < lay.length; i++) mean[i % a.width] += lay[i] / (lay.length / a.width); let s = 0; for (let i = 0; i < lay.length; i++) s += (lay[i] - mean[i % a.width]) ** 2; s = 2.5 * Math.sqrt(s / lay.length);
  box.replaceChildren(el('h3', { style: 'font-size:26px' }, D.title), el('p', {}, D.text), ...(D.eq.length ? [el('div', { className: 'eq w' }, D.eq.map(equation))] : []),
    el('h3', { className: 'gap' }, `What its ${a.width} neurons did in this sentence`), ...(step ? [el('div', { className: 'row', style: 'margin-bottom:8px' }, el('span', { className: 'note' }, 'Step'), spick)] : []), el('figure', {}, el('div', { className: 'time' }, act, el('i')), el('figcaption', {}, 'One row per neuron, time to the right. Blue is below the neuron’s average, red is above.')),
    ...(D.into ? [el('h3', { className: 'gap' }, 'The strongest wires right now'), wires, el('p', { className: 'note', id: 'wiretext' }, '')] : []), ...(D.weights.length ? [el('h3', { className: 'gap' }, 'Its weights'), wpick, el('div', { style: 'margin-top:10px' }, heat), wtext, hist] : []), el('details', { className: 'gap' }, el('summary', {}, 'The code that just ran'), el('pre', {}, codeOf(D.code))));
  overTime(act, lay.map((v, i) => v - mean[i % a.width]), a.width, { lo: -s, hi: s, colours: SIGNED_NIGHT, up: false, height: Math.min(300, a.width) }); if (step) pick(spick, [0, 1, 2, 3].map((i) => [i, i + 1]), layerStep, (v) => { layerStep = v; drawLayer(); });
  if (D.weights.length) { weightKey ||= D.weights[0]; pick(wpick, D.weights.map((k) => [k, PART[k.split('.').at(-2)] ?? k.split('/')[1].replace('.weight', '')]), weightKey, (k) => { weightKey = k; drawWeights(heat, wtext, hist); }); drawWeights(heat, wtext, hist); }
  if (D.into) { const w = await ask('weights', { key: D.into + '.weight' }); if (id === chosen) { W2 = { id, ...w }; drawNow(); } }
  frame(true);
}
const PART = { dw: 'along time', ad: 'steering', p1: 'into hidden', p2: 'out of hidden', q: 'questions, labels, contents', o: 'output', c1: 'into hidden', c2: 'out of hidden', a: 'into hidden', b: 'out of hidden', do: 'last number', inp: 'join', cd: 'person and manner' };
const stretchRows = (d, w) => { const y = new Float32Array(R.T * w); R.signAt.forEach((s, f) => y.set(d.subarray(s * w, s * w + w), f * w)); return y; };
async function drawWeights(c, text, hist) {
  const key = weightKey, { data, dims } = await ask('weights', { key }); if (key !== weightKey) return; const rows = dims[0], cols = data.length / rows, R2 = Math.min(rows, 320), C2 = Math.min(cols, 960), small = new Float32Array(R2 * C2); let s = 0, lo = 0, hi = 0; for (const v of data) { s += v * v; if (v < lo) lo = v; if (v > hi) hi = v; } s = Math.sqrt(s / data.length);
  for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) { const i = (r * R2 / rows | 0) * C2 + (q * C2 / cols | 0), v = data[r * cols + q]; if (Math.abs(v) > Math.abs(small[i])) small[i] = v; }
  picture(c, small, R2, C2, { lo: -3.5 * s, hi: 3.5 * s, colours: SIGNED_DAY, height: Math.max(90, Math.min(320, R2)) }); text.textContent = `${key.split('/')[1]}: ${dims.join(' × ')} = ${fmt(data.length)} numbers, from ${lo.toFixed(2)} to ${hi.toFixed(2)}, typical size ${s.toFixed(3)}.${data.length > small.length ? ' Shown smaller; each pixel is the strongest number it covers.' : ''}`;
  const n = 61, b = new Float32Array(n); for (const v of data) b[Math.max(0, Math.min(n - 1, Math.round(v / (4 * s) * 30 + 30)))]++; const top = Math.max(...b), W = hist.clientWidth || 500; hist.setAttribute('viewBox', `0 0 ${W} 120`); hist.replaceChildren(...Array.from(b, (v, i) => svg('rect', { x: i * W / n, width: W / n - 2, y: 92 - v / top * 86, height: v / top * 86 + 0.5, fill: i < 30 ? '#1f5fd0' : i > 30 ? '#c8102e' : '#6b7488' })), ...[[0, (-4 * s).toFixed(2), 'start'], [W / 2, '0', 'middle'], [W, (4 * s).toFixed(2), 'end']].map(([x, t, a]) => svg('text', { x, y: 112, 'text-anchor': a, 'font-size': 13, fill: '#55607a' }, t)));
}
// The wires of the second half of a block: hidden neuron j adds (its number) x (the weight from j to i) to neuron i.
function drawNow() {
  const c = $('wires'), D = DETAIL[chosen]; if (!c || !W2 || W2.id !== chosen) return; const wide = R.see[(D.wide.startsWith('step') ? 's3/' : '') + D.wide]; if (!wide) return; const t = D.wide.startsWith('letters') ? now.sign : now.frame, J = wide.width, a = wide.data.subarray(t * J, t * J + J), conv = W2.dims.length === 3, I = W2.flipped ? W2.dims[1] : W2.dims[0], w = (j, i) => conv ? W2.data[(i * J + j) * 3 + 1] : W2.flipped ? W2.data[j * I + i] : W2.data[i * J + j], best = []; let low = 0, sum = 0;
  for (let j = 0; j < J; j++) { if (Math.abs(a[j]) < 0.02) continue; for (let i = 0; i < I; i++) { const v = w(j, i) * a[j], m = Math.abs(v); sum += m; if (m > low) { best.push([m, v, j, i]); if (best.length > 400) { best.sort((p, q) => q[0] - p[0]); best.length = 120; low = best[119][0]; } } } }
  best.sort((p, q) => q[0] - p[0]); best.length = Math.min(120, best.length); const [g, W, H] = sharp(c); g.clearRect(0, 0, W, H); const x1 = 70, x2 = W - 70, y = (k, n) => 10 + (k + 0.5) / n * (H - 20), top = best[0]?.[0] ?? 1;
  let am = 0.1; for (const v of a) am = Math.max(am, Math.abs(v)); for (let j = 0; j < J; j++) { g.fillStyle = a[j] > 0 ? '#c8102e' : '#1f5fd0'; g.globalAlpha = 0.75; const q = Math.abs(a[j]) / am * 50; g.fillRect(x1 - 6 - q, y(j, J), q, Math.max(0.6, (H - 20) / J)); }
  const got = new Float32Array(I); for (const [, v, , i] of best) got[i] += v; for (const [m, v, j, i] of best) { g.strokeStyle = v > 0 ? '#c8102e' : '#1f5fd0'; g.globalAlpha = 0.15 + 0.75 * m / top; g.lineWidth = 0.6 + 2 * m / top; g.beginPath(); g.moveTo(x1, y(j, J)); g.bezierCurveTo((x1 + x2) / 2, y(j, J), (x1 + x2) / 2, y(i, I), x2, y(i, I)); g.stroke(); }
  let gm = 0.01; for (const v of got) gm = Math.max(gm, Math.abs(v)); for (let i = 0; i < I; i++) if (got[i]) { g.globalAlpha = 0.9; g.fillStyle = got[i] > 0 ? '#c8102e' : '#1f5fd0'; g.fillRect(x2 + 6, y(i, I) - 1, Math.abs(got[i]) / gm * 50, 2.4); } g.globalAlpha = 1;
  const step = D.wide.startsWith('step'), alive = a.filter((v) => Math.abs(v) > 0.1).length; $('wiretext').textContent = `Left: ${J} hidden neurons, ${alive} of them clearly active now, while the network is on ${show(R.signs[now.sign])}. Right: the ${I} neurons they write to. ${step ? 'This is step 4. ' : ''}Drawn are the 120 strongest of ${fmt(J * I)} products weight × activity. Red adds, blue takes away.${conv ? ' Only the wires within the same sign are drawn.' : ''}`;
}

// ---------------------------------------------------------------- 8. the lab
const off = new Set(), GROUPS = [['Encoder layers', [0, 1, 2, 3, 4, 5].map((i) => ['enc.' + i, i + 1])], ['Decoder blocks', [...Array(12).keys()].map((i) => ['dec.' + i, i + 1])], ['Decoder looks', [0, 1, 2, 3].map((i) => ['da.' + i, i + 1])], ['Vocoder blocks', [...Array(8).keys()].map((i) => ['v.' + i, i + 1])]];
function prepareLab() {
  const names = { CONV: 'CONV, conversation (the released voice)', NEWS: 'NEWS', BOOK: 'BOOK', WIKI: 'WIKI', NAMES: 'NAMES', DIGI: 'DIGI, digits' }; $('style').append(...Object.entries(info.styles).map(([k, v]) => el('option', { value: v, selected: k === 'HAPPY' }, names[k] ?? k)));
  const options = () => info.symbols.slice(1).filter((s) => kindOf(s) !== 'pause').map((s) => el('option', { value: s }, show(s))); $('swapa').append(...options()); $('swapb').append(...options()); $('swapa').value = 'न'; $('swapb').value = 'म';
  $('off').replaceChildren(...GROUPS.map(([n, items]) => el('div', { className: 'row offrow' }, el('span', {}, n), el('span', { className: 'checks' }, items.map(([id, k]) => el('button', { type: 'button', ariaPressed: 'false', 'data-id': id, onclick: (e) => { const on = off.has(id); on ? off.delete(id) : off.add(id); e.currentTarget.ariaPressed = String(!on); showOff(); } }, String(k)))))));
}
$('mix').oninput = () => { $('mixv').textContent = ($('mix').value / 100).toFixed(2); };
sounds.mix = async () => ({ ...(await ask('run', { signs: R.signs, mix: $('mix').value / 100 })), name: `A person at ${$('mixv').textContent} between woman (0) and man (1)` });
sounds.style = async () => ({ ...(await variant({ style: +$('style').value })), name: 'Manner: ' + $('style').selectedOptions[0].text });
sounds.swap = async () => { const [a, b] = [$('swapa').value, $('swapb').value]; if (!R.signs.includes(a)) throw new Error(`${show(a)} is not in this sentence. Choose a sign that is.`); return { ...(await variant({ swap: [a, b], lengths: R.lengths })), name: `${show(a)} has the row of ${show(b)}` }; };
$('offclear').onclick = () => { off.clear(); document.querySelectorAll('#off button').forEach((b) => { b.ariaPressed = 'false'; }); showOff(); };
const runOff = () => { const ids = [...off]; return once('off' + ids.sort().join(), () => variant({ off: ids.flatMap((i) => [i]), lengths: R.lengths })); };
const apart = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length * 8.686; };                     // natural logarithm -> decibels
let offWait = 0; function showOff() { if (!R) return; overTime($('offpic0'), R.mel, 80, { lo: -9, hi: 0.5, height: 170 }); clearTimeout(offWait); if (!off.size) { overTime($('offpic'), R.mel, 80, { lo: -9, hi: 0.5, height: 170 }); $('offtext').textContent = 'Nothing is switched off.'; return; } offWait = setTimeout(async () => { const v = version, r = await runOff(); if (v !== version) return; overTime($('offpic'), r.mel, 80, { lo: -9, hi: 0.5, height: 170 }); $('offtext').textContent = `${off.size} ${off.size === 1 ? 'block' : 'blocks'} off. The picture is ${apart(r.mel, R.mel).toFixed(1)} decibels away on average.${[...off].every((i) => i.startsWith('v.')) ? ' Vocoder blocks come after the picture, so listen instead.' : ''}`; }, 150); }
sounds.off = async () => ({ ...(await runOff()), name: off.size ? `Without ${[...off].map(layerTitle).join(', ')}` : 'Nothing switched off' });
$('measure').onclick = async () => { const b = $('measure'), v = version, rows = []; b.disabled = true; for (const [, items] of GROUPS.slice(0, 3)) for (const [id] of items) { b.textContent = `Measuring, ${rows.length + 1} of 22`; const r = await variant({ off: [id], lengths: R.lengths }); if (v !== version) break; rows.push([id, apart(r.mel, R.mel)]); const m = Math.max(...rows.map((q) => q[1])); $('blocks').replaceChildren(...rows.map(([i, d]) => el('div', { style: 'grid-template-columns:170px minmax(0,1fr) 60px' }, el('span', {}, layerTitle(i)), el('i', { style: `width:${d / m * 100}%` }), el('span', {}, d.toFixed(1) + ' dB')))); } b.disabled = false; b.textContent = 'Measure all 22 blocks'; };

// ---------------------------------------------------------------- 9. school
function curves() {
  const s = learned.speech, h = learned.heard;
  lines($('curve1'), { x: s.map((r) => r[0]), squash: true, yMax: 2, series: [{ name: 'first guess', y: s.map((r) => r[1]), colour: '#00806a', digits: 3 }, { name: 'length', y: s.map((r) => r[2]), colour: '#c2570c', digits: 3 }, { name: 'flow', y: s.map((r) => r[3]), colour: '#257de0', digits: 3 }], xLabel: 'rounds' });
  lines($('curve2'), { x: h.map((r) => r[0]), squash: true, yMax: 18, unit: ' %', marks: true, series: [{ name: '% wrong', y: h.map((r) => r[2]), colour: '#257de0', digits: 1 }], xLabel: 'rounds' });
  if (learned.clips) showLearning();
}
function showLearning() {                                                          // pictures drawn by the network at early rounds; our vocoder makes them sound
  const L = learned.clips; $('learn').replaceChildren(el('h3', {}, 'Hear it learn'), el('p', {}, L.text), el('div', { className: 'thumbs' }, L.items.map((c, i) => {
    const k = 'learn' + i, pic = el('canvas'), mel = Float32Array.from(atob(c.mel), (q) => q.charCodeAt(0) / 255 * 14 - 11.6), name = c.round ? `After ${fmt(c.round)} rounds` : 'Before the first round';
    overTime(pic, mel, 80, { lo: -9, hi: 0.5, height: 110 }); sounds[k] = async () => ({ ...(await ask('hear', { picture: mel, isMel: true })), name, sync: false });
    return el('figure', {}, el('div', { className: 'time' }, pic), el('figcaption', {}, name), el('button', { className: 'hear', 'data-key': k }, 'Hear it'));
  })));
}

const CODE = [['README.md', 'How to'], ['model.py', 'The network'], ['prepare.py', 'Sound to pictures'], ['train_voice.py', 'Teach the voice'], ['train_sound.py', 'Teach the sound'], ['export.py', 'Write the files']]; let codeNow = 'README.md';
const codeText = async (n) => BASE.code ? BASE.code(n) : (await fetch('training/' + n)).text();
async function drawCode(n) { codeNow = n; const t = await codeText(n); if (codeNow === n) { $('code').textContent = t; $('code').scrollTop = 0; } }
pick($('codepick'), CODE, codeNow, drawCode); drawCode(codeNow); $('codesave').onclick = async () => save(codeNow, new Blob([await codeText(codeNow)], { type: 'text/plain' }));

// ---------------------------------------------------------------- 10. files
function printout() { const total = table.reduce((a, t) => a + t.numbers, 0), out = [`JUNELI, the whole network: ${table.length} tables, ${fmt(total)} numbers, ${fmt(table.reduce((a, t) => a + t.bytes, 0))} bytes`]; for (const [name, key, ids] of NETS) { out.push('', `${name.toUpperCase()}  (${key}.onnx)`); for (const t of table.filter((q) => q.key.startsWith(key + '/'))) out.push(`  ${t.key.split('/')[1].padEnd(24)} ${t.dims.join(' × ').padEnd(16)} ${fmt(t.numbers).padStart(10)} numbers  ${t.type}`); } return out.join('\n'); }
$('print').onclick = () => { if (table) $('printout').replaceChildren(el('pre', {}, printout())); }; $('savetext').onclick = () => table && save('juneli-network.txt', new Blob([printout()], { type: 'text/plain' }));
$('savewav').onclick = () => playing.sound && save('juneli.wav', wav(playing.sound));
$('saverun').onclick = () => {                                                     // one file: a line of JSON that lists every table, then the numbers
  if (!R) return; const list = [], parts = []; let at = 0; const add = (name, d, w) => { list.push({ name, rows: d.length / w, columns: w, offset: at }); parts.push(d); at += d.byteLength; };
  Object.entries(R.see).forEach(([n, { data, width }]) => add(n, data, width)); R.path.forEach((y, k) => add('picture after step ' + k, y, 80)); add('mel', R.mel, 80); add('sound', R.sound, 1);
  save('juneli-run.bin', new Blob([JSON.stringify({ about: 'After this line and a line break: 32-bit floats, little-endian, at the offsets given.', signs: R.signs, lengths: Array.from(R.lengths), tables: list }) + '\n', ...parts]));
};
let graphs = null, graphNow = 'letters'; pick($('graphpick'), [['letters', 'letters.onnx'], ['step', 'step.onnx'], ['wave', 'wave.onnx']], 'letters', (v) => { graphNow = v; drawGraph(); }); $('graphfind').oninput = () => drawGraph();
whenSeen($('graph'), async () => { if (!graphs && info) { graphs = {}; graphs = await ask('nodes'); drawGraph(); } });
function drawGraph() { if (!graphs?.[graphNow]) return; const q = $('graphfind').value.toLowerCase(), all = graphs[graphNow], rows = all.map((n, i) => [i, ...n]).filter((n) => !q || n.join(' ').toLowerCase().includes(q)); $('graph').replaceChildren(el('thead', {}, el('tr', {}, ['', 'Operation', 'Reads', 'Writes'].map((t) => el('th', {}, t)))), el('tbody', {}, rows.slice(0, 300).map(([i, op, , a, b]) => el('tr', {}, el('td', { className: 'num' }, String(i + 1)), el('td', {}, op), el('td', { style: 'overflow-wrap:anywhere' }, a), el('td', { style: 'overflow-wrap:anywhere' }, b)))), el('caption', { style: 'caption-side:bottom;text-align:left;padding:8px' }, rows.length > 300 ? `The first 300 of ${rows.length}. Filter to see others.` : `${rows.length} operations`)); }

let resizeWait = 0; addEventListener('resize', () => { clearTimeout(resizeWait); resizeWait = setTimeout(() => { if (!R) return; stagePrepare(); drawLengths(mine); curves(); if (M) drawVarga(); if (playing.sound) drawWave(playing.sound); frame(true); }, 200); });
