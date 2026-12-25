"""Packs the whole page, the network included, into one HTML file that works offline with a double-click.
python build.py [OUT.html]"""
import base64, json, re, sys
from pathlib import Path
here = Path(__file__).resolve().parent; out = Path(sys.argv[1]) if len(sys.argv) > 1 else here / 'inside-juneli.html'
read = lambda p: (here / p).read_text(encoding='utf-8')

def module(name):
    """One file of js/ as a function that fills M[name] with what the file exports."""
    code, names = read(f'js/{name}.js'), []
    code = re.sub(r"^import \{([^}]*)\} from '\./(\w+)\.js';", lambda m: 'const {' + m[1].replace(' as ', ': ') + '} = MODULES.' + m[2] + ';', code, flags=re.M)
    code = re.sub(r'^export ((?:async )?function\*?|const|let|class) ([\w$]+)', lambda m: names.append(m[2]) or f'{m[1]} {m[2]}', code, flags=re.M)
    code = re.sub(r'^export \{([^}]*)\};?', lambda m: names.extend(n.strip() for n in m[1].split(',')) or '', code, flags=re.M)
    code = code.replace('import.meta.url', "'about:blank'"); assert not re.search(r'^(import|export)\b', code, re.M), name
    return f'(() => {{\n{code}\nMODULES.{name} = {{ {", ".join(names)} }};\n}})();\n'
bundle = lambda *names: "'use strict'; const MODULES = {};\n" + ''.join(module(n) for n in names)
safe = lambda text: text.replace('</script', '<\\/script').replace('<!--', '<\\!--')

page, PIECE = read('index.html'), 3 << 20                                          # 3 MiB pieces: base64 of each stands on its own
put = lambda p, kind: f'data:{kind};base64,{base64.b64encode((here / p).read_bytes()).decode()}'
page = re.sub(r'<!-- early -->.*?<!-- /early -->\n', '', page, flags=re.S).replace('<link rel="alternate" type="text/markdown" href="README.md">\n', '').replace('logo.webp', put('logo.webp', 'image/webp'))
page = page.replace('<link rel="stylesheet" href="style.css">', '<style>\n' + read('style.css').replace('fonts/inter.woff2', put('fonts/inter.woff2', 'font/woff2')) + '</style>')
first = here / 'data/first.bin'
data = [f'<script type="text/plain" class="part" data-file="{n}">{base64.b64encode(raw[i:i + PIECE]).decode()}</script>' for n in ('letters', 'step', 'wave') for raw in [(here / f'model/{n}.onnx').read_bytes()] for i in range(0, len(raw), PIECE)]
teach = {n: read('training/' + n) for n in ('README.md', 'model.py', 'prepare.py', 'train_voice.py', 'train_sound.py', 'export.py')}
text = {'lexicon': read('lexicon/english_ne.tsv'), 'model': read('lexicon/english_ne_model.tsv')}
start = f"""
globalThis.JUNELI = (() => {{                                                      // the same page as the folder version, but its files are already in the document
  const text = (id) => document.getElementById(id).textContent, bytes = (s) => Uint8Array.fromBase64 ? Uint8Array.fromBase64(s) : Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  return {{
    worker: () => URL.createObjectURL(new Blob([text('worker-code')], {{ type: 'text/javascript' }})), json: async () => JSON.parse(text('training')), rules: () => JSON.parse(text('lexicon')), code: (name) => JSON.parse(text('teach'))[name],
    first: async () => text('first') && bytes(text('first')).buffer,
    files: async (tell) => {{
      const parts = () => document.getElementsByClassName('part'), pause = () => new Promise((r) => setTimeout(r, 60)); while (document.readyState === 'loading') {{ tell(parts().length / {len(data)}); await pause(); }}
      const files = {{}}; for (const n of ['letters', 'step', 'wave']) {{ const list = [...parts()].filter((p) => p.dataset.file === n), got = []; for (const p of list) {{ got.push(bytes(p.textContent)); p.textContent = ''; }} files[n] = await new Blob(got).arrayBuffer(); }}
      return {{ files, info: JSON.parse(text('info')) }};
    }},
  }};
}})();
"""
tail = ''.join([f'<script type="text/plain" id="first">{base64.b64encode(first.read_bytes()).decode() if first.exists() else ""}</script>\n', f'<script type="text/plain" id="worker-code">{safe(bundle("onnx", "kernel", "net", "signmap", "worker"))}</script>\n', f'<script type="application/json" id="training">{safe(read("data/training.json"))}</script>\n', f'<script type="application/json" id="info">{safe(read("model/voice.json"))}</script>\n',
    f'<script type="application/json" id="teach">{safe(json.dumps(teach, ensure_ascii=False))}</script>\n',
    f'<script type="application/json" id="lexicon">{safe(json.dumps(text, ensure_ascii=False))}</script>\n', f'<script>{safe(start + bundle("onnx", "kernel", "net", "signmap", "textrules", "ui", "stage", "app"))}</script>\n', '\n'.join(data)])
page = page.replace('<script type="module" src="js/app.js"></script>', tail)
out.write_text(page, encoding='utf-8', newline='\n'); print(out, f'{out.stat().st_size / 1e6:.1f} MB')
