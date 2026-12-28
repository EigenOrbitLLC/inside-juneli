# Inside Juneli

See how a voice made of numbers works. Type a Nepali sentence, hear it, and watch it pass through every layer of the real network.

[Juneli](https://github.com/EigenOrbitLLC/nepali-voice) (जुनेली, "moonlit") is our small Nepali text-to-speech model. This page runs the same three files that we publish, inside your browser. Nothing is sent anywhere: no server, no account, no library.

[**Open Inside Juneli**](https://eigenorbit.ai/software/inside-juneli/) ([the same page on GitHub](https://eigenorbitllc.github.io/inside-juneli/)). The network is a 60 MB download. A stored first sentence is there at once, so you can look around while it loads.

## Run your own copy

You need a current browser and any small web server:

```
git clone https://github.com/EigenOrbitLLC/inside-juneli
cd inside-juneli
python -m http.server 8000
```

Then open http://localhost:8000. If you prefer one file that opens with a double-click and works offline, run `python build.py`. It writes `inside-juneli.html` (85 MB).

Some web hosts take no file over 25 MB. Cut `model/step.onnx` in two (`step.onnx.1` and `step.onnx.2`) and write `const PIECES = { step: 2 };` at the top of `js/worker.js`.

## What you can do there

1. **Letters.** See which of the 98 signs your text becomes, and hear a sign alone.
2. **Letter space.** Every sign is a row of 256 numbers. See on a map which signs the network treats as related, layer by layer.
3. **Encoder.** See which letters look at which, in every layer and head.
4. **Lengths.** Drag a letter longer or shorter and hear the difference.
5. **Decoder.** Watch noise become a picture of speech in four steps, and listen at each step.
6. **Sound.** See one frame become 961 tones and then sound.
7. **Every layer.** Open any layer: its numbers now, its weights, its equation.
8. **Break it.** Switch parts off, change the noise or the style, and hear what they were for.
9. **How it learned.** The curves of the real training run, and one sentence spoken by copies kept along the way.
10. **The files.** All 28.9 million numbers and all 3,085 operations.

## Teach one yourself

[training](training/README.md) holds the code that taught this voice, in PyTorch, written to be read. Your own network can take the place of ours in `model/`, and the page then shows yours.

## Where things are

| | |
|---|---|
| `index.html`, `style.css`, `js/app.js`, `js/ui.js` | the page |
| `js/stage.js` | the picture of all neurons, drawn by the graphics chip (WebGL 2) |
| `js/net.js` | the network, layer by layer, in about 250 lines |
| `js/kernel.js` | the fast matrix product, written straight into WebAssembly |
| `js/onnx.js` | reads the model files |
| `js/textrules.js`, `lexicon/` | numbers, dates, money and English words into spoken Nepali |
| `js/signmap.js` | the map of the letter space |
| `model/` | the voice, 62 MB |
| `data/training.json` | the curves and early pictures in chapter 9 |
| `data/first.bin` | a stored run of the first sentence, written by `data/make_first.mjs` |
| `training/` | how it was taught |

## Check it

```
node test/net.test.mjs                 the network against onnxruntime, at nine points inside it
node test/textrules.test.mjs           6,966 texts against the rules of the Python package
python training/check.py               the PyTorch code against the published files
```

## Good to know

- It needs a recent browser: Chrome or Edge 109, Firefox 119, Safari 16.4, or newer. We have tried it in Edge only; tell us if yours has trouble.
- A picture of a network shows what happens in it, not always why. Where we measured something, the page says how.
- The voice has limits. It is weakest on long numbers, dates, very short questions and rare English words. It is not the most accurate open Nepali voice; our [test](https://github.com/EigenOrbitLLC/nepali-voice/blob/main/evaluation/README.md) names those that did better.
- It is a computer voice. Say so where people hear it, and don't use it to pretend to be a real person.

## Credits and licence

By [EigenOrbit LLC](https://eigenorbit.ai/), an independent software company in Texas. Code [Apache 2.0](LICENSE), model files [CC BY 4.0](licenses/CC-BY-4.0.txt). Keep the lines in [NOTICE.txt](NOTICE.txt).

The voices learned from [Rasa](https://huggingface.co/datasets/ai4bharat/Rasa) by AI4Bharat, IIT Madras (CC BY 4.0). The small vocoder learned from the one in [Chatterbox](https://github.com/resemble-ai/chatterbox) by Resemble AI (MIT). Neither endorses this work.

## Research and citations

[Try Juneli](https://juneli.eigenorbit.ai/) · [नेपालीमा प्रयोग गर्नुहोस्](https://juneli.eigenorbit.ai/ne/) · [Archived model v1.0.2](https://doi.org/10.5281/zenodo.25626391)

The [paper on Juneli](https://eigenorbit.ai/software/nepali-voice/nepali-voice.pdf) is by Aaron Kaphle at EigenOrbit LLC. The [research index](https://eigenorbitllc.github.io/#cite) lists the paper and the model separately.

To cite the voice, use [CITATION.cff](CITATION.cff): Kaphle, A., & EigenOrbit LLC (2026). *Juneli: a small Nepali voice*. https://doi.org/10.5281/zenodo.25623349
