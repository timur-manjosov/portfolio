// Fidelity of the two translated posts (Gold-Bug relaunch, brief §5): the
// English texts must keep every number, formula, code line and link of the
// German originals; nothing added, nothing dropped.
//
//   node tools/check-translations.mjs            compare against the fixture
//   node tools/check-translations.mjs --record <de-file> <en-slug> …
//                                                write the fixture from originals
//
// The originals were removed from src/content/ (git history keeps them,
// main 70176cc); tests/fixtures/translations.json holds what was extracted
// from them. Numbers are compared as multisets after normalising German
// notation (1 680 867 → 1680867, 94,72 → 94.72, 18{,}3 → 18.3); code blocks
// line by line with comments removed (they were translated); formulas and
// link targets exactly.
import { readFileSync, writeFileSync } from "node:fs";
import { reporter } from "./lib.mjs";

const FIXTURE = "tests/fixtures/translations.json";

function body(md) {
  return md.replace(/^---\n[\s\S]*?\n---\n/, "");
}
function codeBlocks(md) {
  return [...body(md).matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map((m) =>
    m[1]
      .split("\n")
      .map((l) =>
        l
          .replace(/\s+#(?!!).*$/, "")
          .replace(/^\s*#(?!!)(?! sha256).*$/, "")
          .trimEnd(),
      )
      .filter(Boolean),
  );
}
function prose(md) {
  return body(md).replace(/```[\s\S]*?```/g, " ");
}
function maths(md) {
  return [...prose(md).matchAll(/\$\$([\s\S]*?)\$\$|\$([^$\n]+)\$/g)]
    .map((m) => (m[1] ?? m[2]).replace(/\{,\}/g, ".").replace(/\s+/g, " ").trim())
    .sort();
}
function links(md) {
  return [...prose(md).matchAll(/\]\((https?:[^)\s]+)\)/g)].map((m) => m[1]).sort();
}
function numbers(md, lang) {
  let t = prose(md)
    .replace(/\$\$[\s\S]*?\$\$|\$[^$\n]+\$/g, " ")
    .replace(/\]\([^)]*\)/g, "]")
    .replace(/`[^`]*`/g, " ");
  if (lang === "de") t = t.replace(/(\d) (?=\d{3}\b)/g, "$1").replace(/(\d),(\d)/g, "$1.$2");
  else t = t.replace(/(\d),(?=\d{3}\b)/g, "$1");
  return [...t.matchAll(/\d+(?:\.\d+)?/g)].map((m) => m[0]).sort();
}
const extract = (md, lang) => ({
  numbers: numbers(md, lang),
  maths: maths(md),
  code: codeBlocks(md),
  links: links(md),
});

const args = process.argv.slice(2);
if (args[0] === "--record") {
  const out = {};
  for (let i = 1; i < args.length; i += 2) {
    out[args[i + 1]] = extract(readFileSync(args[i], "utf8"), "de");
  }
  writeFileSync(FIXTURE, `${JSON.stringify(out, null, 1)}\n`);
  console.log(`wrote ${FIXTURE}`);
  process.exit(0);
}

const r = reporter("translations (numbers, formulas, code, links)");
const fixture = JSON.parse(readFileSync(FIXTURE, "utf8"));
const diff = (a, b) => {
  const rest = [...b];
  const missing = [];
  for (const x of a) {
    const i = rest.indexOf(x);
    if (i === -1) missing.push(x);
    else rest.splice(i, 1);
  }
  return { missing, extra: rest };
};
let n = 0;
for (const [slug, de] of Object.entries(fixture)) {
  const file = `src/content/blog/${slug}.md`;
  const en = extract(readFileSync(file, "utf8"), "en");
  for (const key of ["numbers", "maths", "links"]) {
    const { missing, extra } = diff(de[key], en[key]);
    if (missing.length) r.fail(file, `${key} of the original missing: ${missing.join(" | ")}`);
    if (extra.length) r.fail(file, `${key} not in the original: ${extra.join(" | ")}`);
    n += de[key].length;
  }
  if (JSON.stringify(de.code) !== JSON.stringify(en.code))
    r.fail(file, "code blocks differ from the original (comments aside)");
  n += de.code.length;
}
r.done(
  `${Object.keys(fixture).length} translated posts, ${n} numbers, formulas, links and code blocks identical`,
);
