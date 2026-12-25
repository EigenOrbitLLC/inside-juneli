# Teach a voice

This is the code that taught Juneli, tidied so that it can be read. `python check.py` fills it with the published weights and compares every part with the published files.

We tidied it after our own run. With the finished weights it gives exactly the published voice. We also taught a second voice with it for 10,000 rounds, 25 minutes: its errors stayed within 7 % of the first run's from round 100 on. You can hear that second voice learn in chapter 9 of the page. The rest of the way, and the sound network's teacher, we have not run again with this version.

## What you need

- Recordings of one or more people who agreed to this use, with the exact words. We used 22,980 clips, 43.5 hours, of two studio speakers.
- One consumer graphics card. Our run needed under 3 GB of its memory for the voice and took about ten hours: five for the voice, five for the sound.
- `pip install -r requirements.txt`

A voice belongs to a person. Teach only voices whose owners said yes.

## The recordings we used

[Rasa](https://huggingface.co/datasets/ai4bharat/Rasa) by AI4Bharat, IIT Madras (CC BY 4.0). Read and accept its terms on its page, then save the Nepali clips as sound files and write `list.tsv`, one clip per line, with tabs between:

```
clips/0001.wav	नमस्ते, तपाईंलाई कस्तो छ?	f	CONV
```

That is the sound file, the text as it is spoken, a short name for the voice and one for the style. Numbers must be written as words. `normalize()` in the [Python package](https://github.com/EigenOrbitLLC/nepali-voice) does that.

## The steps

```
python prepare.py list.tsv data                        sound to pictures
python train_voice.py --data data --out out_voice      letters and picture, 110,000 rounds
python train_sound.py --data data --out out_sound      picture to sound, 50,000 rounds
python export.py out_voice/voice.pt out_sound/sound.pt ../model --half
```

Every script can be stopped and started again; it goes on where it was. Keep some sentences back with `--never test.txt` and test only with those. The last command overwrites `../model`; the page then shows and speaks with your network. Run `node data/make_first.mjs` once after that: the page opens with a stored first sentence, and it should be yours.

The sound network works for other voices too, so to add a voice you can keep ours and only teach the first part.

## The idea, in five sentences

1. A clip becomes a picture: 80 bands from low to high, 50 columns a second (`prepare.py`).
2. The letter network guesses that picture from the text, and the guess decides which columns belong to which letter. Nobody marked that by hand (`align` in `train_voice.py`).
3. The picture network stands at a random point between noise and the real picture and learns which way to go. To speak, it starts at noise and takes four steps.
4. The sound network learns to turn a picture into the same sound as a larger teacher, first by looking alike, then by fooling eight small judges.
5. What speaks in the end is a slow average of the weights over the last few thousand rounds, not the newest ones.

## Another language

Change the signs at the top of `model.py`, and the text rules. The rest stays the same. We have only done this for Nepali, so expect to find something we did not.
