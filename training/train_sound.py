"""Teaches the third network: picture -> sound.

    python train_sound.py --data data --out out_sound --rounds 50000

The recordings we used end at 8 kHz, so a bigger vocoder plays the teacher: HiFT from Chatterbox (Resemble AI, MIT) turns each picture into
24 kHz sound, and the small network learns to make the same sound. It needs `pip install chatterbox-tts`, and loads that model's weights
from Hugging Face the first time. It can be stopped at any time and goes on from out_sound/last.pt."""
import argparse, glob, json, math, os, random, time
import numpy as np, torch, torch.nn as nn, torch.nn.functional as F
from model import Vocoder, HOP
from prepare import LOW, HIGH

wn = torch.nn.utils.parametrizations.weight_norm


def teacher(dev):
    from chatterbox.models.s3gen import S3Gen
    from huggingface_hub import hf_hub_download
    from safetensors.torch import load_file
    whole = S3Gen()
    whole.load_state_dict(load_file(hf_hub_download("ResembleAI/chatterbox", "s3gen.safetensors")), strict=False)
    hift = whole.mel2wav.to(dev).eval()
    return lambda m: hift.inference(speech_feat=m,
        cache_source=torch.zeros(m.size(0), 1, 0, device=dev))[0].reshape(m.size(0), -1)


class JudgeOfPeriods(nn.Module):
    """Folds the sound every p points, so that a voice with that rhythm becomes stripes."""
    def __init__(self, p, c=(32, 96, 256, 512, 512)):
        super().__init__()
        self.p = p
        self.c = nn.ModuleList([wn(nn.Conv2d(i, o, (5, 1), (3 if k < 4 else 1, 1), (2, 0))) for k,
            (i, o) in enumerate(zip((1,) + c, c))])
        self.o = wn(nn.Conv2d(c[-1], 1, (3, 1), padding=(1, 0)))
    def forward(self, y):
        x = F.pad(y[:, None], (0, -y.size(1) % self.p), "reflect").view(y.size(0), 1, -1, self.p); seen = []
        for c in self.c: x = F.leaky_relu(c(x), 0.1); seen.append(x)
        return self.o(x), seen


class JudgeOfTones(nn.Module):
    """Looks at the tones of the sound, at one window size."""
    def __init__(self, n, ch=48):
        super().__init__()
        self.n = n
        self.register_buffer("w", torch.hann_window(n), persistent=False)
        self.o = wn(nn.Conv2d(ch, 1, 3, padding=1))
        self.c = nn.ModuleList([wn(nn.Conv2d(2 if i == 0 else ch, ch, (7, 5) if i == 0 else (5, 3), (2, 2)
            if i < 3 else (2, 1), (3, 2) if i == 0 else (2, 1))) for i in range(5)])
    def forward(self, y):
        with torch.autocast(y.device.type, enabled=False):
            s = torch.stft(y.float(), self.n, self.n // 4, window=self.w, return_complex=True) / self.n ** .5
            x = torch.stack([s.real, s.imag], 1)
        seen = []
        for c in self.c: x = F.leaky_relu(c(x), 0.1); seen.append(x)
        return self.o(x), seen


class Judges(nn.Module):
    def __init__(self):
        super().__init__()
        self.p = nn.ModuleList([JudgeOfPeriods(p) for p in (2, 3, 5, 7, 11)])
        self.r = nn.ModuleList([JudgeOfTones(n) for n in (2048, 1024, 512)])
    def forward(self, y): return [(1.0, *d(y)) for d in self.p] + [(0.3, *d(y)) for d in self.r]


class PictureError(nn.Module):
    """How different two sounds look, at three window sizes."""
    def __init__(self):
        super().__init__(); from librosa.filters import mel; self.k = ((512, 40), (1024, 80), (2048, 128))
        for n, m in self.k:
            self.register_buffer(f"b{n}", torch.from_numpy(mel(sr=24000, n_fft=n, n_mels=m, fmin=0,
                fmax=12000).astype(np.float32)), persistent=False)
            self.register_buffer(f"w{n}", torch.hann_window(n), persistent=False)
    def look(self, y, n):
        return torch.log((getattr(self, f"b{n}") @ (torch.stft(y.float(), n, n // 4, window=getattr(self, f"w{n}"),
            return_complex=True).abs() + 1e-9)).clamp(min=1e-5))
    def forward(self, a, b): return sum(F.l1_loss(self.look(a, n), self.look(b, n)) for n, _ in self.k) / len(self.k)


def main(teach=None):
    p = argparse.ArgumentParser()
    p.add_argument("--data", default="data")
    p.add_argument("--out", default="out_sound")
    p.add_argument("--rounds", type=int, default=50000)
    p.add_argument("--minutes", type=float, default=1e9)
    p.add_argument("--batch", type=int, default=16)
    p.add_argument("--judges-from", type=int, default=3000)
    p.add_argument("--save-every", type=int, default=2500)
    a = p.parse_args()
    os.makedirs(a.out, exist_ok=True)
    start = time.time()
    dev = "cuda" if torch.cuda.is_available() else "cpu"
    fast = lambda: torch.autocast(dev, torch.bfloat16, enabled=dev == "cuda")
    def say(*x):
        print(*x, flush=True)
        with open(os.path.join(a.out, "train.log"), "a", encoding="utf-8") as f: f.write(" ".join(map(str, x)) + "\n")
    # pieces of 48 frames, with 6 more on both sides that are not judged
    torch.set_float32_matmul_precision("high")
    teach = teach or teacher(dev)
    store, clips = [], []
    SEG, PAD = 48, 6
    for i, f in enumerate(sorted(glob.glob(os.path.join(a.data, "mel_*.jsonl")))):
        store.append(np.load(f[:-5] + "npy", mmap_mode="r"))
        clips += [(i, r["off"], r["n"]) for r in map(json.loads, open(f, encoding="utf-8")) if r["n"] >= SEG
            + 2 * PAD]
    assert clips, "no usable clips in " + a.data
    def piece(i, off, n):
        k = random.randrange(n - SEG - 2 * PAD + 1)
        return np.asarray(store[i][off + k:off + k + SEG + 2 * PAD])
    net, judges, error = Vocoder().to(dev), Judges().to(dev), PictureError().to(dev)
    kw = dict(betas=(.8, .9))
    og, oj = torch.optim.AdamW(net.parameters(), 5e-4, **kw), torch.optim.AdamW(judges.parameters(), 3e-4, **kw)
    done = 0
    average = {k: v.detach().clone() for k, v in net.state_dict().items()}
    last = os.path.join(a.out, "last.pt")
    if os.path.exists(last):
        c = torch.load(last, map_location=dev, weights_only=False)
        net.load_state_dict(c["net"])
        judges.load_state_dict(c["judges"])
        og.load_state_dict(c["og"])
        oj.load_state_dict(c["oj"])
        average = c["ema"]
        done = c["step"]
        say("goes on from round", done)
    shown, count, since = np.zeros(4), 0, time.time(); cut = slice(PAD * HOP, -PAD * HOP)
    while True:
        slow = (0.95 * 0.5 * (1 + math.cos(math.pi * min(1, done / a.rounds))) + 0.05) * min(1, (done + 1) / 500)
        for o, rate in ((og, 5e-4), (oj, 3e-4)):
            for g in o.param_groups: g["lr"] = rate * slow
        m = torch.from_numpy(np.stack([piece(*random.choice(clips))
            for _ in range(a.batch)])).to(dev).float().transpose(1, 2) / 255 * (HIGH - LOW) + LOW
        with torch.no_grad(): real = teach(m)[:, cut]
        with fast(): made = net(m)
        made = made.float()[:, cut]; judged = done >= a.judges_from; loss_judge = fool = match = torch.zeros(())
        # the judges learn to tell the teacher from the pupil
        if judged:
            with fast():
                loss_judge = sum(w * (F.relu(1 - r.float()).mean() + F.relu(1 + f.float()).mean()) for (w, r, _),
                    (_, f, _) in zip(judges(real), judges(made.detach())))
            oj.zero_grad(set_to_none=True)
            loss_judge.backward()
            nn.utils.clip_grad_norm_(judges.parameters(), 10.0)
            oj.step()
        look = error(made, real); loss = 45 * look
        # the pupil learns to fool them, and to look the same inside them
        if judged:
            judges.requires_grad_(False)
            with fast():
                R, M = judges(real), judges(made)
                fool = sum(w * -f.float().mean() for w, f, _ in M)
                match = sum(w * sum(F.l1_loss(q.float(), r.float().detach()) for q, r in zip(fm, fr)) for (w, _, fm),
                    (_, _, fr) in zip(M, R))
            judges.requires_grad_(True); loss = loss + fool + 2 * match
        og.zero_grad(set_to_none=True); loss.backward()
        if torch.isfinite(nn.utils.clip_grad_norm_(net.parameters(), 1000.0)): og.step()
        done += 1; keep = min(.9995, (1 + done) / (10 + done))
        with torch.no_grad():
            for k, v in net.state_dict().items(): average[k].lerp_(v, 1 - keep)
        shown += [float(v.detach()) for v in (look, loss_judge, fool, match)]; count += 1
        if done % 500 == 0 or done in (1, 10, 50, 200):
            s = shown / count
            say(f"round {done} picture {s[0]:.3f} judges {s[1]:.2f} fool {s[2]:.2f} match {s[3]:.2f}, {count / (time.time() - since):.1f} rounds a second, {(time.time() - start) / 60:.1f} min")
            shown[:] = 0
            count = 0
            since = time.time()
        stop = done >= a.rounds or time.time() - start > a.minutes * 60
        if stop or done % a.save_every == 0:
            torch.save(dict(net=net.state_dict(), judges=judges.state_dict(), og=og.state_dict(), oj=oj.state_dict(),
                ema=average, step=done), last + ".new")
            os.replace(last + ".new", last)
            torch.save(dict(ema={k: v.half() for k, v in average.items()}, cfg=net.cfg, step=done),
                os.path.join(a.out, "sound.pt"))
        if stop: say("saved at round", done); break


if __name__ == "__main__": main()
