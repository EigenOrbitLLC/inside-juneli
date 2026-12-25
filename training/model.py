"""The three networks of the voice, in PyTorch. The names match the finished weights, so check.py can load them and compare.

    letters  Voice.encode   signs -> 256 numbers per sign, a first guess of the picture (80 numbers), a length
    picture  Voice.flow     noise -> picture of the speech (80 bands, 50 frames a second), in 4 steps
    sound    Vocoder        picture -> 24 kHz sound
"""
import math, re, unicodedata
import torch, torch.nn as nn, torch.nn.functional as F

# ---------------------------------------------------------------- the 98 signs
CONSONANTS = "कखगघङचछजझञटठडढणतथदधनपफबभमयरलवशषसहळ"
VOWELS, VOWEL_SIGNS, MARKS, PAUSES = "अआइईउऊऋएऐओऔ", "ािीुूृेैोौ", "ँंः", " ,।?!"
SIGNS = ["_"] + list(CONSONANTS) + [c + "्"
    for c in CONSONANTS] + list(VOWELS) + list(VOWEL_SIGNS) + list(MARKS) + list(PAUSES)
NUMBER = {sign: i for i, sign in enumerate(SIGNS)}


def to_signs(text):
    """Nepali text, written as it is spoken -> numbers. A consonant followed by a virama is one sign."""
    text = unicodedata.normalize("NFC", unicodedata.normalize("NFD", text).replace("\u093c", ""))
    text = re.sub("[\u200c\u200d\u093c]", "", text)
    for a, b in (("ॐ", "ओम्"), ("॥", "।"), ("ॅ", "्या"), ("ऑ", "अ"), ("ॉ", "ा"), ("ऽ", "")):
        text = text.replace(a, b)
    text = re.sub(r"\s+", " ", text).strip()
    out, i = [NUMBER[" "]], 0
    while i < len(text):
        c = text[i]
        if c in CONSONANTS and text[i + 1:i + 2] == "्":
            out.append(NUMBER[c + "्"]); i += 2; continue
        if c in NUMBER:
            out.append(NUMBER[c])
        elif not c.isalnum() and out[-1] != NUMBER[" "]:
            out.append(NUMBER[" "])
        i += 1
    if out[-1] not in (NUMBER["।"], NUMBER["?"], NUMBER["!"]):
        out.append(NUMBER["।"])
    return out + [NUMBER[" "]]


# ---------------------------------------------------------------- building blocks
class Rotary(nn.Module):
    """Turns pairs of numbers by an angle that grows with the position. That is how attention knows distances."""
    def __init__(self, width, longest=4096):
        super().__init__()
        speed = 1.0 / (10000 ** (torch.arange(0, width, 2).float() / width))
        angle = torch.outer(torch.arange(longest).float(), speed)
        self.register_buffer("c", angle.cos(), False); self.register_buffer("s", angle.sin(), False)

    def forward(self, x):
        n = x.size(-2); c, s = self.c[:n].to(x.dtype), self.s[:n].to(x.dtype); a, b = x[..., 0::2], x[..., 1::2]
        return torch.stack([a * c - b * s, a * s + b * c], -1).flatten(-2)


class Attention(nn.Module):
    """softmax(Q K' / sqrt(width)) V, in several heads."""
    def __init__(self, width, heads):
        super().__init__()
        self.h = heads
        self.q = nn.Linear(width, 3 * width)
        self.o = nn.Linear(width, width)
        self.r = Rotary(width // heads)

    def forward(self, x, mask):
        batch, n, width = x.shape
        q, k, v = self.q(x).view(batch, n, 3, self.h, width // self.h).permute(2, 0, 3, 1, 4).unbind(0)
        y = F.scaled_dot_product_attention(self.r(q), self.r(k), v, attn_mask=mask[:, None, None, :])
        return self.o(y.transpose(1, 2).reshape(batch, n, width))


class EncoderLayer(nn.Module):
    def __init__(self, width, heads, drop=0.1):
        super().__init__()
        self.a = nn.LayerNorm(width)
        self.b = nn.LayerNorm(width)
        self.at = Attention(width, heads)
        self.c1 = nn.Conv1d(width, 2 * width, 3, padding=1)
        self.c2 = nn.Conv1d(2 * width, width, 3, padding=1)
        self.dp = nn.Dropout(drop)

    def forward(self, x, mask):
        keep = mask[..., None].to(x.dtype)
        x = x + self.dp(self.at(self.a(x), mask))
        y = self.c2(F.gelu(self.c1((self.b(x) * keep).transpose(1, 2)))).transpose(1, 2)
        return (x + self.dp(y)) * keep


class DecoderBlock(nn.Module):
    """ConvNeXt block. The time, the voice and the style shift, scale and open it (a, b, g)."""
    def __init__(self, width, condition, dilation):
        super().__init__()
        self.dw = nn.Conv1d(width, width, 7, padding=3 * dilation, groups=width, dilation=dilation)
        self.n = nn.LayerNorm(width, elementwise_affine=False); self.ad = nn.Linear(condition, 3 * width)
        self.p1 = nn.Linear(width, 3 * width); self.p2 = nn.Linear(3 * width, width)
        # starts as "change nothing"
        for layer in (self.ad, self.p2):
            nn.init.zeros_(layer.weight)
            nn.init.zeros_(layer.bias)

    def forward(self, x, condition, keep):
        a, b, g = self.ad(condition)[:, None].chunk(3, -1)
        y = self.dw((x * keep).transpose(1, 2)).transpose(1, 2)
        return x + (1 + g) * self.p2(F.gelu(self.p1(self.n(y) * (1 + a) + b))) * keep


class DecoderLook(nn.Module):
    """After every third block, all frames look at all frames."""
    def __init__(self, width, condition, heads):
        super().__init__()
        self.n = nn.LayerNorm(width, elementwise_affine=False)
        self.ad = nn.Linear(condition, 3 * width)
        self.at = Attention(width, heads)
        nn.init.zeros_(self.ad.weight); nn.init.zeros_(self.ad.bias)

    def forward(self, x, condition, mask):
        a, b, g = self.ad(condition)[:, None].chunk(3, -1)
        return x + g * self.at(self.n(x) * (1 + a) + b, mask)


# ---------------------------------------------------------------- letters and picture
class Voice(nn.Module):
    def __init__(self, n_spk=2, n_style=32, d=256, dd=320, enc=6, dec=12, nsym=len(SIGNS)):
        super().__init__()
        self.cfg = dict(n_spk=n_spk, n_style=n_style, d=d, dd=dd, enc=enc, dec=dec, nsym=nsym)
        C = 256
        self.nst = n_style
        # letters
        self.emb = nn.Embedding(nsym, d); self.pre = nn.ModuleList(nn.Conv1d(d, d, 5, padding=2) for _ in range(2))
        self.enc = nn.ModuleList(EncoderLayer(d, 4) for _ in range(enc))
        self.en = nn.LayerNorm(d)
        self.mu = nn.Linear(d, 80)
        self.spk = nn.Embedding(n_spk, 128)
        self.sty = nn.Embedding(n_spk * n_style, 128)
        self.ce = nn.Linear(256, d)
        # lengths
        self.dp = nn.ModuleList([nn.Conv1d(d, 256, 3, padding=1), nn.Conv1d(256, 256, 3, padding=1)])
        self.dn = nn.ModuleList([nn.LayerNorm(256), nn.LayerNorm(256)])
        self.do = nn.Linear(256, 1)
        # picture
        self.te = nn.Sequential(nn.Linear(256, C), nn.SiLU(), nn.Linear(C, C))
        self.cd = nn.Linear(256, C)
        self.inp = nn.Linear(80 + 80 + d, dd)
        self.dec = nn.ModuleList(DecoderBlock(dd, C, (1, 2, 4)[i % 3]) for i in range(dec))
        self.da = nn.ModuleList(DecoderLook(dd, C, 5) for _ in range(dec // 3))
        self.on = nn.LayerNorm(dd)
        self.out = nn.Linear(dd, 80)
        nn.init.zeros_(self.out.weight)
        nn.init.zeros_(self.out.bias)
        # average and spread of the pictures it learned from
        self.register_buffer("mean", torch.tensor(-6.0)); self.register_buffer("std", torch.tensor(2.8))

    def condition(self, speaker, style):
        return torch.cat([self.spk(speaker), self.sty(speaker * self.nst + style)], -1)

    def encode(self, signs, mask, condition):
        keep = mask[..., None].to(self.mu.weight.dtype)
        h = (self.emb(signs) * math.sqrt(self.cfg["d"]) * 0.1 + self.ce(condition)[:, None]) * keep
        for conv in self.pre: h = (h + F.gelu(conv(h.transpose(1, 2))).transpose(1, 2)) * keep
        for layer in self.enc: h = layer(h, mask)
        h = self.en(h)
        # the length guess learns from h and does not pull on it
        g = h.detach() * keep
        for conv, norm in zip(self.dp, self.dn):
            g = F.dropout(norm(F.relu(conv(g.transpose(1, 2))).transpose(1, 2)), 0.3, self.training) * keep
        return h, self.mu(h) * keep, self.do(g)[..., 0] * mask

    def flow(self, y, t, mu, h, condition, mask):
        """Where should every point of the picture y move at time t? t is 0 for noise and 1 for speech."""
        waves = torch.exp(torch.arange(128, device=y.device, dtype=torch.float32) * (-math.log(10000) / 127))
        angle = t[:, None] * 1000 * waves[None]
        e = self.te(torch.cat([angle.sin(), angle.cos()], -1).to(y.dtype)) + self.cd(condition)
        keep = mask[..., None].to(y.dtype)
        x = self.inp(torch.cat([y, mu, h], -1)) * keep
        for i, block in enumerate(self.dec):
            x = block(x, e, keep)
            if i % 3 == 2: x = self.da[i // 3](x, e, mask)
        return self.out(self.on(x)) * keep

    @torch.inference_mode()
    def picture(self, signs, speaker=0, style=0, steps=4, noise=0.6, speed=1.0, generator=None):
        dev = self.mu.weight.device; x = torch.tensor([signs], device=dev)
        c = self.condition(torch.tensor([speaker], device=dev), torch.tensor([style], device=dev))
        h, mu, length = self.encode(x, torch.ones_like(x, dtype=torch.bool), c)
        n = torch.clamp(torch.round((torch.exp(length[0]) - 1) / speed), min=1).long()
        h, mu = h[0].repeat_interleave(n, 0)[None], mu[0].repeat_interleave(n, 0)[None]
        y = torch.randn(mu.shape, device=dev, generator=generator) * noise
        mask = torch.ones(1, mu.size(1), dtype=torch.bool, device=dev)
        times = torch.linspace(0, 1, steps + 1, device=dev)
        for a, b in zip(times[:-1], times[1:]): y = y + (b - a) * self.flow(y, a[None], mu, h, c, mask)
        return y[0].T * self.std + self.mean, n                 # (80, frames), and the frames each sign got


# ---------------------------------------------------------------- sound
FFT, HOP = 1920, 480


class SoundBlock(nn.Module):
    def __init__(self, width, inner, start):
        super().__init__()
        self.dw = nn.Conv1d(width, width, 7, padding=3, groups=width)
        self.n = nn.LayerNorm(width)
        self.a = nn.Linear(width, inner)
        self.b = nn.Linear(inner, width)
        self.g = nn.Parameter(start * torch.ones(width))

    def forward(self, x):
        return x + (self.b(F.gelu(self.a(self.n(self.dw(x).transpose(1, 2))))) * self.g).transpose(1, 2)


class Vocoder(nn.Module):
    """Says how loud (961 sizes) and where (961 angles) every tone of a frame is. The inverse Fourier transform does the rest."""
    def __init__(self, d=384, h=1152, n=8):
        super().__init__()
        self.cfg = dict(d=d, h=h, n=n)
        self.i = nn.Conv1d(80, d, 7, padding=3)
        self.n0 = nn.LayerNorm(d)
        self.b = nn.ModuleList([SoundBlock(d, h, 1 / n) for _ in range(n)])
        self.n1 = nn.LayerNorm(d)
        self.o = nn.Linear(d, FFT + 2)
        self.register_buffer("w", torch.hann_window(FFT), persistent=False)
        for m in self.modules():
            if isinstance(m, (nn.Conv1d, nn.Linear)):
                nn.init.trunc_normal_(m.weight, std=0.02)
                nn.init.zeros_(m.bias)

    def tones(self, picture):
        x = self.n0(self.i((picture + 5.5) / 2.5).transpose(1, 2)).transpose(1, 2)
        for block in self.b: x = block(x)
        size, angle = self.o(self.n1(x.transpose(1, 2))).float().chunk(2, -1); size = torch.exp(size.clamp(max=6.0))
        return size * torch.cos(angle), size * torch.sin(angle)

    def forward(self, picture):
        frames = torch.fft.irfft(torch.complex(*self.tones(picture)), FFT) * self.w
        n = frames.size(1)
        length = FFT + HOP * (n - 1)
        add = lambda z: F.fold(z.transpose(1, 2), (1, length), (1, FFT), stride=(1, HOP))[:, 0, 0]
        cut = (FFT - HOP) // 2
        return add(frames)[:, cut:-cut] / add((self.w ** 2).expand(1, n, -1))[:, cut:-cut].clamp(min=1e-3)
