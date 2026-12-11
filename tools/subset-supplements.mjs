#!/usr/bin/env node
/**
 * Supplement subsets for the Gold-Bug design (DECISIONS R7-D4).
 *
 * Google's "latin" subsets of STIX Two Text and JetBrains Mono (the files
 * in src/assets/fonts/ and the fontsource package) lack a few glyphs the
 * site uses: ‡ † (the gold-bug cipher line), ‖ (concatenation in the
 * ledger formulas), ⁿ ⁻ ₀–₉ (indices). This script cuts a small extra face
 * per family from the full OFL fonts, served with a `unicode-range`, so the
 * browser only fetches it for a page that uses one of these characters.
 *
 * Sources (OFL 1.1, not committed; fetch once into .tmp/fonts-src/):
 *   STIX Two Text 2.13: github.com/stipub/stixfonts, source/STIXTwoText-Regular.input.ttf
 *   JetBrains Mono 2.304: the Debian/Arch package (JetBrainsMono-Regular.ttf),
 *     identical to github.com/JetBrains/JetBrainsMono release 2.304
 *   JetBrains Mono latin (variable): npm @fontsource-variable/jetbrains-mono 5.3.1,
 *     files/jetbrains-mono-latin-wght-normal.woff2 (copied as is)
 *
 * Usage: node tools/subset-supplements.mjs [--stix <ttf>] [--jbm <ttf>] [--jbm-latin <woff2>]
 */
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import subsetFont from "subset-font";

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};
const OUT = "src/assets/fonts";
const stix = opt("--stix", ".tmp/fonts-src/stix/source/STIXTwoText-Regular.input.ttf");
const jbm = opt("--jbm", "/usr/share/fonts/truetype/jetbrains-mono/JetBrainsMono-Regular.ttf");
const jbmLatin = opt(
  "--jbm-latin",
  ".tmp/fonts-src/fontsource-variable-jetbrains-mono-5.3.1/package/files/jetbrains-mono-latin-wght-normal.woff2",
);

/** The unicode-range of the supplement faces (tokens.css repeats it). */
export const SUPPLEMENT_RANGES = [
  [0x2016, 0x2016],
  [0x2020, 0x2021],
  [0x2070, 0x209f],
  [0x2190, 0x2193],
  [0x2248, 0x2248],
  [0x2260, 0x2265],
];
const text = SUPPLEMENT_RANGES.flatMap(([a, b]) =>
  Array.from({ length: b - a + 1 }, (_, i) => String.fromCodePoint(a + i)),
).join("");

async function cut(src, out) {
  const buf = await subsetFont(readFileSync(src), text, { targetFormat: "woff2" });
  writeFileSync(`${OUT}/${out}`, buf);
  console.log(`${out}: ${buf.length} bytes`);
}
await cut(stix, "stix-two-text-supplement.woff2");
await cut(jbm, "jetbrains-mono-supplement.woff2");
copyFileSync(jbmLatin, `${OUT}/jetbrains-mono-latin-variable.woff2`);
console.log("jetbrains-mono-latin-variable.woff2: copied");
