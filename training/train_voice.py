"""Teaches the first two networks: letters and picture.

    python train_voice.py --data data --out out_voice --rounds 110000

It can be stopped at any time and goes on from out_voice/last.pt. The finished weights are in out_voice/voice.pt."""
import argparse, copy, glob, json, math, os, queue, random, re, threading, time
import numpy as np, numba, torch, torch.nn.functional as F
from model import Voice, to_signs
from prepare import LOW, HIGH

p = argparse.ArgumentParser()
p.add_argument("--data", default="data")
p.add_argument("--out", default="out_voice")
p.add_argument("--rounds", type=int, default=110000)
p.add_argument("--minutes", type=float, default=1e9)
p.add_argument("--frames", type=int, default=10000, help="frames in one batch; less if the graphics card is small")
p.add_argument("--rate", type=float, default=3e-4)
p.add_argument("--keep-lengths-from", type=int, default=12000)
p.add_argument("--never", help="text file with sentences that must not be learned, for an honest test later")
p.add_argument("--save-every", type=int, default=2500)
p.add_argument("--snapshots", default="", help="rounds at which a copy is kept, such as 0,1000,10000")
a = p.parse_args()
os.makedirs(a.out, exist_ok=True)
dev = "cuda" if torch.cuda.is_available() else "cpu"
fast = lambda: torch.autocast(dev, torch.bfloat16, enabled=dev == "cuda")
start = time.time()
torch.set_float32_matmul_precision("high")


def say(*x):
    print(*x, flush=True)
    with open(os.path.join(a.out, "train.log"), "a", encoding="utf-8") as f: f.write(" ".join(map(str, x)) + "\n")


# ---- the clips
never = {l.strip() for l in open(a.never, encoding="utf-8")} if a.never else set()
rows, left = [], dict(test=0, letters=0, length=0)
for part, name in enumerate(sorted(glob.glob(os.path.join(a.data, "mel_*.jsonl")))):
    for line in open(name, encoding="utf-8"):
        r = json.loads(line); text, n = r["text"].strip(), r["n"]
        if text in never: left["test"] += 1; continue
        # numbers must be written as words
        if re.search("[A-Za-z0-9०-९]", text):
            left["letters"] += 1
            continue
        signs = to_signs(text)
        if not 30 <= n <= 800 or len(signs) < 4 or not 1.6 * len(signs) <= n <= 22 * len(signs):
            left["length"] += 1
            continue
        rows.append((part, r["off"], n, signs, r["voice"], r["style"]))
assert rows, "no usable clips in " + a.data
speakers, styles = sorted({r[4] for r in rows}), sorted({r[5] for r in rows}); assert len(styles) <= 32
store = [np.load(f, mmap_mode="r") for f in sorted(glob.glob(os.path.join(a.data, "mel_*.npy")))]
real = lambda q: q / 255 * (HIGH - LOW) + LOW
some = real(np.concatenate([np.asarray(store[r[0]][r[1]:r[1] + r[2]], np.float32)
    for r in random.Random(0).sample(rows, min(400, len(rows)))]))
mean, std = float(some.mean()), float(some.std())
say(f"{len(rows)} clips, {sum(r[2] for r in rows) / 50 / 3600:.1f} hours, left out {left}, voices {speakers}, styles {styles}, mean {mean:.2f}, spread {std:.2f}, on {dev}")


def batches(rng):
    """Clips of similar length together, so that little is wasted on filling up."""
    out, now = [], []
    for i in sorted(range(len(rows)), key=lambda i: rows[i][2] + rng.uniform(-25, 25)):
        if now and ((len(now) + 1) * max(rows[i][2], rows[now[-1]][2]) > a.frames or len(now) >= 64):
            out.append(now)
            now = []
        now.append(i)
    if now and not out: out.append(now)
    rng.shuffle(out); return out


def loader(seed):
    q = queue.Queue(8)
    def fill():
        rng = random.Random(seed)
        while True:
            for b in batches(rng):
                R = [rows[i] for i in b]
                nx, ny = np.array([len(r[3]) for r in R]), np.array([r[2] for r in R])
                X, Y = np.zeros((len(R), nx.max()), np.int64), np.zeros((len(R), ny.max(), 80), np.uint8)
                for i, r in enumerate(R): X[i, :nx[i]] = r[3]; Y[i, :ny[i]] = store[r[0]][r[1]:r[1] + r[2]]
                q.put((torch.from_numpy(X), nx, torch.from_numpy(Y), ny,
                    torch.tensor([speakers.index(r[4]) for r in R]), torch.tensor([styles.index(r[5]) for r in R]),
                    b))
    threading.Thread(target=fill, daemon=True).start()
    while True: yield q.get()


@numba.njit(cache=True, parallel=True, fastmath=True)
def align(score, nx, ny):
    """Monotonic alignment: the best way to hand every frame to a sign, in order, without skipping one. Gives the frames per sign."""
    out = np.zeros((score.shape[0], score.shape[1]), np.int32)
    for b in numba.prange(score.shape[0]):
        X, Y = nx[b], ny[b]; best = np.full(X, -1e18, np.float32); came = np.zeros((X, Y), np.uint8)
        for y in range(Y):
            for x in range(min(X - 1, y), max(-1, X - Y + y - 1), -1):
                stay = best[x] if x < y else -1e18
                move = best[x - 1] if x > 0 else (0.0 if y == 0 else -1e18)
                if move >= stay: best[x] = move + score[b, x, y]; came[x, y] = 1
                else: best[x] = stay + score[b, x, y]
        x = X - 1
        for y in range(Y - 1, -1, -1):
            out[b, x] += 1
            if came[x, y] and x > 0: x -= 1
    return out


# ---- the network, a slow-moving average of it (that average is what speaks in the end), and the optimiser
net = Voice(len(speakers)).to(dev)
net.mean.fill_(mean)
net.std.fill_(std)
average = {k: v.detach().clone() for k, v in net.state_dict().items()}
opt = torch.optim.AdamW(net.parameters(), a.rate, betas=(0.9, 0.99), weight_decay=0.01)
done = 0
last = os.path.join(a.out, "last.pt")
known = {}
if os.path.exists(last):
    c = torch.load(last, map_location=dev, weights_only=False)
    net.load_state_dict(c["net"])
    average = c["ema"]
    opt.load_state_dict(c["opt"])
    done = c["step"]
    say("goes on from round", done)


def finished():
    return dict(ema={k: v.half() if v.is_floating_point() and v.dim() else v for k, v in average.items()}, step=done,
        cfg=net.cfg, speakers=speakers, styles=styles)
def save():
    torch.save(dict(net=net.state_dict(), ema=average, opt=opt.state_dict(), step=done), last + ".new")
    os.replace(last + ".new", last)
    torch.save(finished(), os.path.join(a.out, "voice.pt"))


keep_at = {int(x) for x in a.snapshots.split(",") if x}
shown, count, since = np.zeros(3), 0, time.time()
net.train()
if done in keep_at: torch.save(finished(), os.path.join(a.out, f"voice_{done:06d}.pt"))
for X, nx, Y, ny, speaker, style, who in loader(done + 1):
    X, Y, speaker, style = (t.to(dev) for t in (X, Y, speaker, style)); y = (real(Y.float()) - net.mean) / net.std
    mask_x = torch.arange(X.size(1), device=dev)[None] < torch.from_numpy(nx).to(dev)[:, None]
    mask_y = torch.arange(y.size(1), device=dev)[None] < torch.from_numpy(ny).to(dev)[:, None]
    for g in opt.param_groups:
        g["lr"] = a.rate * min(1, (done + 1) / 1000) * (0.95 * 0.5 * (1
            + math.cos(math.pi * min(1, done / a.rounds))) + 0.05)

    # 1. letters: a first guess of the picture and of the lengths
    with fast(): c = net.condition(speaker, style); h, mu, length = net.encode(X, mask_x, c)
    mu = mu.float()

    # 2. which frame belongs to which sign? Nobody wrote it down; the best fit to the first guess decides
    with torch.no_grad():
        if done >= a.keep_lengths_from and random.random() < 0.9 and all(i in known for i in who):
            n = np.zeros(X.shape, np.int32)
            for k, i in enumerate(who): n[k, :len(known[i])] = known[i]
        else:
            fit = -0.5 * ((mu ** 2).sum(-1)[:, :, None]
                + (y ** 2).sum(-1)[:, None, :] - 2 * torch.bmm(mu, y.transpose(1, 2)))
            n = align(fit.cpu().numpy(), nx, ny)
            if done >= a.keep_lengths_from:
                known.update({i: n[k, :nx[k]].astype(np.int16) for k, i in enumerate(who)})
        n = torch.from_numpy(n).to(dev); signs = torch.arange(X.size(1), device=dev)
        sign_of = torch.stack([F.pad(torch.repeat_interleave(signs, n[i]), (0, y.size(1) - int(ny[i])))
            for i in range(len(who))])
    guess = mu.gather(1, sign_of[..., None].expand(-1, -1, 80)); w = mask_y[..., None].float(); points = w.sum() * 80
    loss_guess = (0.5 * ((y - guess) ** 2 + math.log(2 * math.pi)) * w).sum() / points
    loss_length = ((length.float() - torch.log(n.float() + 1)) ** 2 * mask_x).sum() / mask_x.sum()

    # 3. flow matching: stand somewhere on the straight way from noise to the real picture and say where to go
    t = 1 - torch.cos(torch.rand(len(who), device=dev) * 0.5 * math.pi)
    noise = torch.randn_like(y)
    tt = t[:, None, None]
    on_the_way = (1 - (1 - 1e-4) * tt) * noise + tt * y; direction = y - (1 - 1e-4) * noise
    with fast():
        v = net.flow(on_the_way, t, guess, h.gather(1, sign_of[..., None].expand(-1, -1, h.size(-1))), c, mask_y)
    loss_flow = ((v.float() - direction) ** 2 * w).sum() / points

    # 4. nudge every weight a little
    opt.zero_grad(set_to_none=True)
    (loss_guess + loss_length + loss_flow).backward()
    size = torch.nn.utils.clip_grad_norm_(net.parameters(), 2.0)
    if not torch.isfinite(size): continue
    opt.step(); done += 1; slow = min(0.9995, (1 + done) / (10 + done))
    with torch.no_grad():
        for k, value in net.state_dict().items():
            if value.is_floating_point(): average[k].lerp_(value, 1 - slow)
    shown += [loss_guess.item(), loss_length.item(), loss_flow.item()]; count += 1
    if done % 250 == 0 or done in (1, 10, 50, 100):
        s = shown / count
        say(f"round {done} guess {s[0]:.3f} length {s[1]:.3f} flow {s[2]:.3f}, {count / (time.time() - since):.1f} rounds a second, {(time.time() - start) / 60:.1f} min")
        shown[:] = 0
        count = 0
        since = time.time()
    if done in keep_at: torch.save(finished(), os.path.join(a.out, f"voice_{done:06d}.pt"))
    stop = done >= a.rounds or time.time() - start > a.minutes * 60
    if stop or done % a.save_every == 0: save()
    if stop: say("saved at round", done); break
