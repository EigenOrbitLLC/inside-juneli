"""Is this the network of the published voice? Fills model.py with the weights in ../model and compares the numbers.

    python check.py                needs torch, numpy and onnx; uses onnxruntime if it is there"""
import sys
from pathlib import Path
import numpy as np, onnx, torch
from onnx import numpy_helper
from model import Voice, Vocoder, to_signs

sys.stdout.reconfigure(encoding="utf-8")                                      # Windows would stop at a Nepali letter otherwise

folder = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).parent.parent / "model")


def run(name, **x):
    try: import onnxruntime as ort
    except ImportError:
        from onnx.reference import ReferenceEvaluator
        return ReferenceEvaluator(str(folder / name)).run(None, x)
    return ort.InferenceSession(str(folder / name), providers=["CPUExecutionProvider"]).run(None, x)


def weights(name):
    """The files keep the names the weights had in training; a few were turned round or merged by the export."""
    graph = onnx.load(str(folder / name)).graph
    stored = {i.name: numpy_helper.to_array(i).astype(np.float32) for i in graph.initializer
        if numpy_helper.to_array(i).dtype.kind == "f"}
    wide = {n.output[0]: stored[n.input[0]] for n in graph.node if n.op_type == "Cast" and n.input[0] in stored}
    found = {**stored, **wide}
    out = {}
    for n in graph.node:
        path = ".".join(n.name.strip("/").split("/")[:-1])
        for i in n.input:
            if i not in found: continue
            if not i.startswith("onnx::"):
                out[i.split(".", 1)[1] if i.split(".", 1)[0] in ("n", "v") else i] = found[i]
            elif n.op_type == "MatMul": out[path + ".weight"] = found[i].T
    return out


def fill(net, found, what):
    own = net.state_dict()
    names = [k for k in own if k in found]
    missing = [k for k in own if k.split(".")[0] in what and k not in found and own[k].dim()]
    assert not missing, f"not in the files: {missing[:5]}"
    for k in names: own[k].copy_(torch.from_numpy(found[k].copy()).reshape(own[k].shape))


def main():
    voice, sound = Voice().eval(), Vocoder().eval()
    tops = lambda net: {k.split(".")[0] for k in net.state_dict()} - {"mean", "std"}
    fill(voice, {**weights("letters.onnx"), **weights("step.onnx")}, tops(voice))
    fill(sound, weights("wave.onnx"), tops(sound))
    worst = 0
    def same(name, ours, theirs):
        nonlocal worst
        gap = float(np.abs(ours.detach().numpy() - theirs).max() / np.abs(theirs).max())
        worst = max(worst, gap)
        print(f"  {name:<10} largest difference {gap:.1e} of the largest number")
    with torch.no_grad():
        for text, speaker, style in (("नमस्ते, म जुनेली हुँ।", 0, 4), ("हिमालमा आज हिउँ परेको छ।", 1, 3)):
            ids = np.array([to_signs(text)], np.int64)
            print(text, ids.shape[1], "signs")
            one = lambda k: np.array([k], np.int64)
            h, mu, ld, c = run("letters.onnx", ids=ids, spk=one(speaker), sty=one(style))
            cc = voice.condition(torch.tensor([speaker]), torch.tensor([style]))
            hh, mm, ll = voice.encode(torch.from_numpy(ids), torch.ones(ids.shape, dtype=torch.bool), cc)
            same("letters", hh, h)
            same("guess", mm, mu)
            same("lengths", ll, ld)
            n = np.maximum(1, np.round(np.exp(ld[0]) - 1)).astype(int)
            H, MU = np.repeat(h, n, 1), np.repeat(mu, n, 1)
            y = np.random.default_rng(0).standard_normal(MU.shape).astype(np.float32)
            t = np.array([.25], np.float32)
            T = torch.from_numpy
            v = run("step.onnx", y=y, t=t, mu=MU, h=H, c=c)[0]
            same("step", voice.flow(T(y), T(t), T(MU), T(H), T(c), torch.ones(y.shape[:2], dtype=torch.bool)), v)
            m = (y + v).transpose(0, 2, 1) * 2 - 5
            re, im = run("wave.onnx", mel=m)
            a, b = sound.tones(T(m))
            same("sound, re", a, re)
            same("sound, im", b, im)
    print("the same network" if worst < 2e-3 else "NOT the same network"); return worst < 2e-3


if __name__ == "__main__": sys.exit(0 if main() else 1)
