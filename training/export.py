"""Finished weights -> the three files the page and the package read.

    python export.py out_voice/voice.pt out_sound/sound.pt my-model            (add --half for half the size)
"""
import argparse, json, os
import torch, torch.nn as nn
from model import Voice, Vocoder, SIGNS, FFT, HOP


class Letters(nn.Module):
    def __init__(self, net): super().__init__(); self.n = net
    def forward(self, ids, spk, sty):
        c = self.n.condition(spk, sty)
        return (*self.n.encode(ids, torch.ones_like(ids, dtype=torch.bool), c), c)


class Step(nn.Module):
    def __init__(self, net): super().__init__(); self.n = net
    def forward(self, y, t, mu, h, c):
        return self.n.flow(y, t, mu, h, c, torch.ones_like(y[..., 0], dtype=torch.bool))


class Wave(nn.Module):
    def __init__(self, net): super().__init__(); self.v = net
    def forward(self, mel): return self.v.tones(mel)


def load_voice(path):
    c = torch.load(path, map_location="cpu", weights_only=False); net = Voice(**c["cfg"])
    net.load_state_dict({k: v.float() if v.is_floating_point() else v for k, v in c["ema"].items()})
    return net.eval(), c


def load_sound(path):
    c = torch.load(path, map_location="cpu", weights_only=False); net = Vocoder(**c["cfg"])
    net.load_state_dict({k: v.float() for k, v in c["ema"].items()}); return net.eval()


def export(voice, sound, out, half=False):
    os.makedirs(out, exist_ok=True)
    net, c = load_voice(voice)
    wave = load_sound(sound)
    T, d = 120, net.cfg["d"]
    kw = dict(opset_version=17, dynamo=False)
    with torch.no_grad():
        torch.onnx.export(Letters(net), (torch.randint(1, 90, (1, 37)), torch.tensor([0]), torch.tensor([0])),
            f"{out}/letters.onnx", input_names=["ids", "spk", "sty"], output_names=["h", "mu", "ld", "c"],
            dynamic_axes={k: {1: "N"} for k in ("ids", "h", "mu", "ld")}, **kw)
        torch.onnx.export(Step(net), (torch.randn(1, T, 80), torch.tensor([.3]), torch.randn(1, T, 80),
            torch.randn(1, T, d), torch.randn(1, 256)), f"{out}/step.onnx", input_names=["y", "t", "mu", "h", "c"],
            output_names=["v"], dynamic_axes={k: {1: "T"} for k in ("y", "mu", "h", "v")}, **kw)
        torch.onnx.export(Wave(wave), (torch.randn(1, 80, T),), f"{out}/wave.onnx", input_names=["mel"],
            output_names=["re", "im"], dynamic_axes={"mel": {2: "T"}, "re": {1: "T"}, "im": {1: "T"}}, **kw)
    if half: [halve(f"{out}/{name}.onnx") for name in ("letters", "step", "wave")]
    info = dict(symbols=SIGNS, speakers={name: i for i, name in enumerate(c["speakers"])},
        styles={name: i for i, name in enumerate(c["styles"])}, mean=float(net.mean), std=float(net.std), rate=24000,
        nfft=FFT, hop=HOP, step=c["step"])
    with open(f"{out}/voice.json", "w", encoding="utf-8") as f: json.dump(info, f, ensure_ascii=False)
    print({name: f"{os.path.getsize(os.path.join(out, name)) / 1e6:.1f} MB" for name in sorted(os.listdir(out))})


def halve(path):
    """Keeps the big weights as 16-bit numbers and widens them again when the file is opened."""
    import numpy as np, onnx
    from onnx import helper, numpy_helper, TensorProto
    m = onnx.load(path); casts = []
    for w in list(m.graph.initializer):
        if w.data_type != TensorProto.FLOAT: continue
        a = numpy_helper.to_array(w)
        if a.size < 256 or np.abs(a).max() > 65000: continue
        name = w.name
        w.CopyFrom(numpy_helper.from_array(a.astype(np.float16), name + "_h"))
        casts.append(helper.make_node("Cast", [name + "_h"], [name], name="cast_" + name, to=TensorProto.FLOAT))
    for node in reversed(casts): m.graph.node.insert(0, node)
    onnx.checker.check_model(m); onnx.save(m, path)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("voice")
    p.add_argument("sound")
    p.add_argument("out")
    p.add_argument("--half", action="store_true")
    a = p.parse_args()
    export(a.voice, a.sound, a.out, a.half)
