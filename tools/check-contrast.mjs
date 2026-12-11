// WCAG 2.2 contrast of every colour pair the stylesheet uses, in both
// palettes (paper = light, vault = dark), computed from src/styles/tokens.css
// (the only place colours are defined; global.css references tokens only,
// which this script also verifies). Also guards against drift between the
// two copies of the vault palette (OS preference vs. explicit choice).
//
// Thresholds by use, not by colour:
//   TEXT  4.5:1  normal text (1.4.3)
//   LARGE 3:1    large text (1.4.3): at least 24 px. Only for uses whose size
//                is *guaranteed* ≥ 24 px by a size token; the token's lower
//                bound is read from tokens.css (clamp(min, …) → min ≥ 1.5rem)
//                and its use in the rule of global.css is verified.
//   UI    3:1    UI component boundaries, focus indicators and graphical
//                objects such as chart lines (1.4.11).
//
// Gradients (gradient text, the gold button) are sampled at 101 points
// between neighbouring stops, in sRGB like browsers interpolate legacy hex
// colours, against every background they can sit on, including every mix
// of the hero glow and the page background. The worst sample counts.
//
// Gradient text (class gradient-text) may only appear where the font size
// is guaranteed ≥ 24 px: the hero title words, the metrics and the footer
// "Say hello.". Any other use fails this check.
import { readdirSync } from "node:fs";
import { read, reporter } from "./lib.mjs";

const r = reporter("WCAG contrast");
const css = read("src/styles/tokens.css");
const global = read("src/styles/global.css");

// Where gradient-text may appear: the class list must also carry one of
// these classes, or (the hero words) sit inside the h1.hero__title.
const LARGE_USES = [
  { cls: "metric__value", selector: ".metric__value", sizeVar: "text-metric" },
  { cls: "footer-hello", selector: ".site-footer__hello", sizeVar: "text-section" },
  { cls: "hero__title", selector: ".hero__title", sizeVar: "text-hero" },
];
for (const file of readdirSync("src", { recursive: true })) {
  if (!String(file).endsWith(".astro")) continue;
  const text = read(`src/${file}`);
  for (const m of text.matchAll(/class="([^"]*\bgradient-text\b[^"]*)"/g)) {
    const own = LARGE_USES.some((u) => new RegExp(`\\b${u.cls}\\b`).test(m[1]));
    // The hero words: a bare span right inside <h1 … class="hero__title" …>.
    const before = text.slice(Math.max(0, m.index - 300), m.index);
    const inHero = /<h1\b[^>]*class="hero__title"[^>]*>[^<]*<span\s+$/.test(before);
    if (!own && !inHero)
      r.fail(
        `src/${file}`,
        `gradient-text outside the large-text uses ("${m[1]}"): its stops are only checked as large text`,
      );
  }
}

function block(selectorRegex) {
  const m = css.match(selectorRegex);
  if (!m) throw new Error(`block not found: ${selectorRegex}`);
  return Object.fromEntries(
    [...m[1].matchAll(/--(color-[\w-]+|code-[\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map((x) => [
      x[1],
      x[2].toLowerCase(),
    ]),
  );
}

const paper = block(/^:root \{([\s\S]*?)\n\}/m);
const vaultMedia = block(/:root:not\(\[data-theme="light"\]\) \{([\s\S]*?)\n {2}\}/);
const vault = block(/:root\[data-theme="dark"\] \{([\s\S]*?)\n\}/);

if (JSON.stringify(vaultMedia) !== JSON.stringify(vault))
  r.fail("tokens.css", "vault palette in the prefers-color-scheme block differs from [data-theme=dark]");
if (JSON.stringify(Object.keys(paper).sort()) !== JSON.stringify(Object.keys(vault).sort()))
  r.fail("tokens.css", "paper and vault define different colour tokens");
if (/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|oklch\(|oklab\(/i.test(global.replace(/\/\*[\s\S]*?\*\//g, "")))
  r.fail("global.css", "contains literal colours; use tokens so this check covers them");

const rgb = (hex) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
const toHex = (c) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
const mix = (a, b, t) => toHex(rgb(a).map((v, i) => v + (rgb(b)[i] - v) * t));
function luminance(hex) {
  const [rr, gg, bb] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * rr + 0.7152 * gg + 0.0722 * bb;
}
function ratio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const TEXT = 4.5;
const LARGE = 3;
const UI = 3;

const rootBlock = css.match(/^:root \{([\s\S]*?)\n\}/m)[1];
function minRem(token) {
  const value = rootBlock.match(new RegExp(`--${token}:\\s*([^;]+);`))?.[1]?.trim();
  if (!value) return Number.NaN;
  const first = value.startsWith("clamp(") ? value.slice(6).split(",")[0] : value;
  const m = first.trim().match(/^([\d.]+)rem$/);
  return m ? Number(m[1]) : Number.NaN;
}
const largeSizes = new Map();
for (const u of LARGE_USES) {
  const rem = minRem(u.sizeVar);
  largeSizes.set(u.sizeVar, rem);
  if (!(rem >= 1.5))
    r.fail(
      "tokens.css",
      `--${u.sizeVar} may drop below 24 px (min ${rem}rem); gradient text there needs 4.5:1`,
    );
  const escaped = u.selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const rule = global.match(new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`))?.[1] ?? "";
  if (!rule.includes(`font-size: var(--${u.sizeVar})`))
    r.fail(
      "global.css",
      `${u.selector} carries gradient text but does not use font-size: var(--${u.sizeVar})`,
    );
}

const surfaces = ["color-bg", "color-card", "color-sunk", "color-glow"];
const pairs = [
  ...surfaces.flatMap((s) => [
    ["color-ink", s, TEXT, "text"],
    ["color-mute", s, TEXT, "secondary text (meta, dates, descriptions)"],
    ["color-gold", s, TEXT, "links, marks, hashes"],
    ["color-gold-strong", s, TEXT, "hovered links"],
    ["color-line-strong", s, UI, "control borders (buttons, chips, tool buttons)"],
    ["color-gold", s, UI, "focus ring, sparklines, chart line end"],
  ]),
  ["color-ink", "color-code-bg", TEXT, "code text"],
  ["color-mute", "color-code-bg", TEXT, "code punctuation"],
  ["color-ink", "color-mark", TEXT, "selected text"],
  ["color-ink", "color-header", TEXT, "header text"],
  ["color-mute", "color-header", TEXT, "header nav"],
  ["color-bg", "color-ink", TEXT, "active chip label (inverted)"],
  ["color-ok", "color-card", TEXT, "verify result ok, confirmed stamp"],
  ["color-fail", "color-card", TEXT, "verify result mismatch"],
  ["color-ok", "color-bg", TEXT, "confirmed stamp on the page"],
  ["color-mute", "color-bg", UI, "curve chord and mirror line"],
  ["color-ink", "color-bg", UI, "curve points P, Q"],
  ["code-comment", "color-code-bg", TEXT, "code comments"],
  ["code-keyword", "color-code-bg", TEXT, "code keywords"],
  ["code-string", "color-code-bg", TEXT, "code strings"],
  ["code-number", "color-code-bg", TEXT, "code numbers"],
  ["code-function", "color-code-bg", TEXT, "code functions"],
];

// [stops], [backgrounds], minimum, use. "glow-mix" = every mix of glow and page.
const gradients = [
  [
    ["color-grad-1", "color-grad-2", "color-grad-3"],
    ["color-bg", "color-card", "glow-mix"],
    LARGE,
    "gradient text (hero words, metrics, Say hello.; ≥ 24 px)",
  ],
  [["color-grad-1", "color-grad-2", "color-grad-3"], ["color-bg", "glow-mix"], UI, "curve stroke"],
  [["color-grad-3", "color-grad-1"], ["color-bg", "color-card"], UI, "chart line"],
  [["color-btn-1", "color-btn-2"], ["color-on-btn"], TEXT, "main button label on the button gradient"],
];

const rows = [];
for (const [theme, p] of [
  ["paper", paper],
  ["vault", vault],
]) {
  for (const [fg, bg, min, use] of pairs) {
    if (!p[fg] || !p[bg]) {
      r.fail(theme, `token --${fg} or --${bg} missing`);
      continue;
    }
    const value = ratio(p[fg], p[bg]);
    rows.push(`${theme} ${value.toFixed(2).padStart(5)}:1 (min ${min}) ${fg} on ${bg} – ${use}`);
    if (value < min) r.fail(theme, `${fg} on ${bg}: ${value.toFixed(2)}:1 < ${min}:1 (${use})`);
  }
  for (const [stops, bgs, min, use] of gradients) {
    const backgrounds = bgs.flatMap((b) =>
      b === "glow-mix"
        ? Array.from({ length: 11 }, (_, i) => [
            `glow→bg ${i * 10}%`,
            mix(p["color-glow"], p["color-bg"], i / 10),
          ])
        : [[b, p[b]]],
    );
    let worst = { value: Infinity };
    for (let s = 0; s < stops.length - 1; s++)
      for (let i = 0; i <= 100; i++) {
        const fg = mix(p[stops[s]], p[stops[s + 1]], i / 100);
        for (const [name, bg] of backgrounds) {
          const value = ratio(fg, bg);
          if (value < worst.value) worst = { value, fg, name };
        }
      }
    rows.push(
      `${theme} ${worst.value.toFixed(2).padStart(5)}:1 (min ${min}) ${stops.join("→")}, worst ${worst.fg} on ${worst.name} – ${use}`,
    );
    if (worst.value < min) r.fail(theme, `gradient ${use}: worst ${worst.value.toFixed(2)}:1 < ${min}:1`);
  }
}

if (process.argv.includes("--table")) {
  console.log(rows.join("\n"));
  for (const [token, rem] of largeSizes) console.log(`large text: --${token} min ${rem}rem = ${rem * 16}px`);
}
r.done(`${rows.length} colour pairs (incl. sampled gradients) in paper + vault meet WCAG 2.2 AA`);
