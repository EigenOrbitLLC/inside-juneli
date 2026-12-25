// Compares js/textrules.js with the answers of the Python package (textrules_cases.json, made by make_textrules_cases.py).
//   node textrules.test.mjs        one line, exit 1 on any difference
import { readFileSync } from "node:fs";
import { explain, loadRules, normalize, sentences } from "../js/textrules.js";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const cases = JSON.parse(read("textrules_cases.json"));
await loadRules({ lexicon: read("../lexicon/english_ne.tsv"), model: read("../lexicon/english_ne_model.tsv") });

const wrong = [];
let texts = 0, spent = 0;
for (const [group, list] of Object.entries(cases.normalize)) {
  for (const [text, want] of list) {
    texts++;
    const start = performance.now(), got = normalize(text);
    spent += performance.now() - start;
    if (got !== want) wrong.push([group, text, got, want]);

    // explain() must end in the same words, and each step must begin where the one before ended
    const { spoken, steps } = explain(text);
    const chain = steps.every((s, i) => s.before === (i ? steps[i - 1].after : text) && s.before !== s.after);
    if (spoken !== got || !chain || (steps.at(-1)?.after ?? text) !== spoken) wrong.push(["explain", text, JSON.stringify(steps), got]);
  }
}
for (const [text, limit, want] of cases.sentences) {
  const got = sentences(text, limit);
  if (JSON.stringify(got) !== JSON.stringify(want)) wrong.push([`sentences ${limit}`, text, got.join(" / "), want.join(" / ")]);
}

for (const [group, text, got, want] of wrong.slice(0, 20)) console.log(`${group}: ${JSON.stringify(text)}\n   here    ${got}\n   python  ${want}`);
console.log(`${texts} texts and ${cases.sentences.length} cuts compared with Python: ${wrong.length} differences, ${(spent / texts).toFixed(2)} ms a text`);
process.exit(wrong.length ? 1 : 0);
