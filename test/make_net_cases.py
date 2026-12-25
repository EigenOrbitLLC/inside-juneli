"""Asks the published Python package (onnxruntime) for its numbers at every joint, for test/net.test.mjs to compare with.
python make_net_cases.py <folder that holds eigenorbit_nepali_voice> : writes test/net_cases/"""
import json, sys
from pathlib import Path
import numpy as np
sys.path.insert(0, sys.argv[1])
from eigenorbit_nepali_voice import NepaliVoice
out = Path(__file__).parent / "net_cases"; out.mkdir(exist_ok=True); v = NepaliVoice(); cases = []
for k, (text, who, style, speed) in enumerate([("नमस्ते, तपाईंलाई कस्तो छ?", "woman", "CONV", 1.0), ("हिमालमा आज हिउँ परेको छ।", "man", "CONV", 1.0), ("म धेरै खुसी छु!", "woman", "HAPPY", 0.8)]):
    ids = v._signs(text); spk = v.info["speakers"][{"woman": "f", "man": "m"}[who]]; sty = v.info["styles"][style]
    h, mu, ld, c = v._letters.run(None, dict(ids=np.array([ids], np.int64), spk=np.array([spk], np.int64), sty=np.array([sty], np.int64)))
    n = np.maximum(1, np.round((np.exp(ld[0]) - 1) / speed)).astype(np.int64); H, MU = np.repeat(h, n, 1), np.repeat(mu, n, 1)
    y = noise = (np.random.default_rng(k).standard_normal(MU.shape) * 0.6).astype(np.float32); T = np.linspace(0, 1, 5, dtype=np.float32); vs = []
    for a, b in zip(T[:-1], T[1:]):
        d = v._step.run(None, dict(y=y, t=np.array([a], np.float32), mu=MU, h=H, c=c))[0]; vs.append(d); y = y + (b - a) * d
    mel = (y.transpose(0, 2, 1) * v.info["std"] + v.info["mean"]).astype(np.float32); re, im = v._wave.run(None, dict(mel=mel)); x = v._sound(re, im)
    save = dict(h=h, mu=mu, ld=ld, c=c, noise=noise, v0=vs[0], v3=vs[3], mel=mel.transpose(0, 2, 1), re=re, im=im, sound=x)
    for name, a in save.items(): np.asarray(a, np.float32).tofile(out / f"{k}_{name}.f32")
    cases.append(dict(text=text, voice=who, spk=int(spk), sty=int(sty), speed=speed, ids=[int(i) for i in ids], lengths=[int(i) for i in n]))
(out / "cases.json").write_text(json.dumps(cases, ensure_ascii=False, indent=1), encoding="utf-8"); print(len(cases), "cases")
