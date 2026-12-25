"""Recordings -> pictures of the sound, stored with 8 bits per number.

    python prepare.py list.tsv data            list.tsv: sound file <TAB> text as spoken <TAB> voice <TAB> style

The sound files are read by soundfile (wav, flac, ogg, mp3). Voice is a short name (f, m), style any word (CONV, NEWS, ...).
A picture has 80 bands from 0 to 8,000 Hz and 50 frames a second."""
import argparse, json, math, os
from multiprocessing import Pool
import numpy as np

RATE, FFT, HOP, LOW, HIGH = 24000, 1920, 480, -11.6, 2.4


def picture(x):
    """24 kHz sound -> (frames, 80), natural logarithm."""
    from librosa.filters import mel
    if not hasattr(picture, "bands"):
        picture.bands = mel(sr=RATE, n_fft=FFT, n_mels=80, fmin=0, fmax=8000).astype(np.float32)
        picture.window = np.hanning(FFT + 1)[:-1].astype(np.float32)
    pad = (FFT - HOP) // 2; x = np.pad(x, (pad, pad), mode="reflect"); n = 1 + (len(x) - FFT) // HOP
    frames = x[np.arange(FFT)[None] + HOP * np.arange(n)[:, None]] * picture.window
    size = np.sqrt(np.abs(np.fft.rfft(frames, axis=1)).astype(np.float32) ** 2 + 1e-9)
    return np.log(np.maximum(size @ picture.bands.T, 1e-5))


def cut_silence(x, rate, pad=0.08):
    f = rate // 100; n = len(x) // f
    if n < 10: return x
    level = 10 * np.log10(np.mean(x[:n * f].reshape(n, f) ** 2, axis=1) + 1e-10)
    loud = np.where(level > max(np.percentile(level, 95) - 38, -62))[0]
    return x if len(loud) == 0 else x[max(0, int(loud[0] * f - pad * rate)):min(len(x),
        int((loud[-1] + 1) * f + pad * rate))]


def same_loudness(x, rate):
    f = rate // 100; n = len(x) // f; level = np.sqrt(np.mean(x[:n * f].reshape(n, f) ** 2, axis=1))
    speech = np.sqrt(np.mean(level[level > np.percentile(level, 50)] ** 2) + 1e-9)
    return x * min(0.11 / speech, 0.97 / (np.abs(x).max() + 1e-6))      # speech at about -19 dB of full scale


def work(job):
    import soundfile as sf
    from scipy.signal import resample_poly
    part, rows, out = job; pictures, index, at, bad = [], [], 0, 0
    for path, text, voice, style in rows:
        try:
            x, rate = sf.read(path, dtype="float32")
            x = x.mean(1) if x.ndim > 1 else x
            x = cut_silence(x - x.mean(), rate)
            if len(x) < rate // 2: bad += 1; continue
            g = math.gcd(RATE, rate)
            y = resample_poly(same_loudness(x, rate), RATE // g, rate // g).astype(np.float32)
            q = np.clip(np.round((picture(y) - LOW) / (HIGH - LOW) * 255), 0, 255).astype(np.uint8)
            index.append(dict(text=text, voice=voice, style=style, off=at, n=len(q)))
            at += len(q)
            pictures.append(q)
        except Exception as e: bad += 1; print("left out", ascii(path), ascii(e)[:90], flush=True)
    if pictures:
        np.save(os.path.join(out, f"mel_{part:02d}.npy"), np.concatenate(pictures))
        with open(os.path.join(out, f"mel_{part:02d}.jsonl"), "w", encoding="utf-8") as f:
            f.writelines(json.dumps(i, ensure_ascii=False) + "\n" for i in index)
    return len(index), at, bad


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("list")
    p.add_argument("out")
    p.add_argument("--workers", type=int, default=4)
    a = p.parse_args()
    os.makedirs(a.out, exist_ok=True)
    here = os.path.dirname(os.path.abspath(a.list)); rows = []
    for line in open(a.list, encoding="utf-8"):
        if line.strip():
            path, text, voice, style = line.rstrip("\n").split("\t")
            rows.append((os.path.join(here, path), text.strip(), voice, style))
    parts = min(len(rows), a.workers * 4)
    with Pool(a.workers) as pool:
        done = pool.map(work, [(k, rows[k::parts], a.out) for k in range(parts)], chunksize=1)
    print(f"{sum(d[0] for d in done)} clips, {sum(d[1] for d in done) / 50 / 3600:.2f} hours, {sum(d[2] for d in done)} left out")
