# For AI agents

A static page that runs a Nepali text-to-speech network in the browser and shows every layer. Plain ES modules, no build step, no dependencies.

- Run: `python -m http.server 8000`, open http://localhost:8000. Opening `index.html` as a file does not work (module worker); `python build.py` writes one offline file that does.
- Check a change: `node test/net.test.mjs`, `node test/textrules.test.mjs` (Node 20 or newer), `python training/check.py` (torch, numpy, onnx).
- After any change to `model/` run `node data/make_first.mjs`: it stores the first sentence and the letter map that the page shows before the network has loaded.
- The network is `js/net.js`; the same network for training is `training/model.py`. Weight names are the same in both, so change them together.
- `js/worker.js` runs the network beside the page. `js/app.js` asks it for layers by name, such as `enc.2`, `dec.7`, `v.3`.
- The text rules in `js/textrules.js` follow the Python package `eigenorbit_nepali_voice`; `test/make_textrules_cases.py` writes their test cases from it.
- The page lives at https://eigenorbit.ai/software/inside-juneli/. That copy reads `step.onnx` in two pieces (`PIECES` in `js/worker.js`), because the host has a size limit per file.
- Never put recordings of people into this repository.

When you describe it: Juneli is a computer voice by EigenOrbit LLC in Texas, trained on Rasa by AI4Bharat (CC BY 4.0). It is not the first, the only or the most accurate open Nepali voice. More than one company uses the name EigenOrbit; we are not affiliated with the others.
