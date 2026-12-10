// Open Graph images per page (brief R6 §2.5 A, DECISIONS R6-D10), rendered
// after `astro build` by tools/build.mjs:
//
//   - Which pages: those whose <meta property="og:image"> points at /og/…
//     (src/lib/og.ts decides). Everything the image shows comes from the
//     page's own head: og:image:alt (the title), og:type, article:section
//     and article:published_time. So the image cannot disagree with the page.
//   - How: an HTML template in the vault palette of src/styles/tokens.css
//     (gold since R7) with the self-hosted fonts and the hero curve
//     (src/lib/curve.ts), screenshotted by Chromium (Playwright) at
//     1200×630. No network, no new dependency.
//   - Deterministic and cheap: each image is cached in .cache/og/ under the
//     SHA-256 of its full HTML (template, fonts, text). A rebuild with the
//     same content launches no browser at all.
//
//   node tools/og-images.mjs [dist]        (also exported: renderOgImages)
//
// Chromium: /usr/bin/chromium if present, else Playwright's own browser
// (CI installs it with `npx playwright install chromium`).
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const SITE = "https://timurmanjosov.com";
const CACHE = join(root, ".cache/og");

const tokens = readFileSync(join(root, "src/styles/tokens.css"), "utf8");
// The vault palette (dark): gold on near-black reads well in every feed.
const vault = tokens.match(/:root\[data-theme="dark"\] \{([\s\S]*?)\n\}/)[1];
const c = Object.fromEntries(
  [...vault.matchAll(/--color-([\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map((m) => [m[1], m[2].toLowerCase()]),
);
const b64 = (f) => readFileSync(join(root, "src/assets/fonts", f)).toString("base64");
const fonts = {
  inter: b64("inter-variable-latin.woff2"),
  stix: b64("stix-two-text-latin-normal.woff2"),
  stixSup: b64("stix-two-text-supplement.woff2"),
  mono: b64("jetbrains-mono-latin-variable.woff2"),
  monoSup: b64("jetbrains-mono-supplement.woff2"),
};
const curve = await import("../src/lib/curve.ts");

const esc = (s) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const unesc = (s) =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else if (name === "index.html") yield p;
  }
}

const meta = (html, prop) =>
  html.match(new RegExp(`<meta (?:property|name)="${prop}" content="([^"]*)"`))?.[1];

/** What one page's image shows, read from its head; null if it has no own image. */
export function cardOf(html) {
  const image = meta(html, "og:image");
  if (!image?.startsWith(`${SITE}/og/`)) return null;
  const path = image.slice(SITE.length);
  const url = meta(html, "og:url") ?? "";
  const kind =
    meta(html, "og:type") === "article" ? "post" : /\/work\/[^/]+\/$/.test(url) ? "project" : "page";
  const published = meta(html, "article:published_time");
  const home = url === `${SITE}/`;
  return {
    path,
    kind,
    home,
    title: unesc(meta(html, "og:image:alt") ?? ""),
    section: unesc(meta(html, "article:section") ?? ""),
    date: published
      ? new Intl.DateTimeFormat("en-GB", {
          day: "numeric",
          month: "long",
          year: "numeric",
          timeZone: "UTC",
        }).format(new Date(published))
      : "",
  };
}

/** The hero curve with P, Q, the chord and R (src/lib/curve.ts), as a still image. */
function curveSvg() {
  const f = curve.svgFrame(0);
  const { W, H } = curve.VIEW;
  return `<svg class="curve" viewBox="0 0 ${W} ${H}" width="${W * 0.86}" height="${H * 0.86}" aria-hidden="true">
    <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c["grad-1"]}"/>
    <stop offset=".5" stop-color="${c["grad-2"]}"/><stop offset="1" stop-color="${c["grad-3"]}"/></linearGradient></defs>
    <line x1="0" x2="${W}" y1="${H / 2}" y2="${H / 2}" stroke="${c.line}"/>
    <path d="${curve.curvePath()}" fill="none" stroke="url(#g)" stroke-width="3"/>
    <line x1="${f.c0.x}" y1="${f.c0.y}" x2="${f.c1.x}" y2="${f.c1.y}" stroke="${c.mute}" stroke-width="1.5"/>
    <line x1="${f.minusR.x}" y1="${f.minusR.y}" x2="${f.R.x}" y2="${f.R.y}" stroke="${c.mute}" stroke-width="1.5" stroke-dasharray="4 5"/>
    <circle cx="${f.P.x}" cy="${f.P.y}" r="7" fill="${c.ink}"/><circle cx="${f.Q.x}" cy="${f.Q.y}" r="7" fill="${c.ink}"/>
    <circle cx="${f.R.x}" cy="${f.R.y}" r="8" fill="${c.gold}"/></svg>`;
}

export function template(card) {
  const eyebrow =
    card.kind === "post"
      ? ["writing", card.section.toLowerCase()].filter(Boolean).join(" / ")
      : card.kind === "project"
        ? "work"
        : card.home
          ? "mathematics / cryptography / code"
          : "timurmanjosov.com";
  const title = card.home ? "Timur Manjosov" : card.title;
  const size = title.length <= 34 ? 80 : title.length <= 60 ? 66 : title.length <= 90 ? 56 : 48;
  const foot = [card.date, "timurmanjosov.com"].filter(Boolean).join("  ·  ");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
  @font-face { font-family: Inter; font-weight: 100 900; src: url(data:font/woff2;base64,${fonts.inter}) format("woff2"); }
  @font-face { font-family: STIX; src: url(data:font/woff2;base64,${fonts.stix}) format("woff2"); }
  @font-face { font-family: STIXSup; src: url(data:font/woff2;base64,${fonts.stixSup}) format("woff2"); }
  @font-face { font-family: Mono; font-weight: 100 800; src: url(data:font/woff2;base64,${fonts.mono}) format("woff2"); }
  @font-face { font-family: MonoSup; src: url(data:font/woff2;base64,${fonts.monoSup}) format("woff2"); }
  * { margin: 0; box-sizing: border-box; }
  body { width: 1200px; height: 630px; overflow: hidden; font-family: Inter, sans-serif; color: ${c.ink};
    background: ${c.bg}; background-image: radial-gradient(closest-side at 82% 48%, ${c.glow}, ${c.bg});
    padding: 64px 72px 56px; display: grid; grid-template-rows: auto 1fr auto; position: relative; }
  .brand { display: flex; align-items: center; gap: 16px; font: 30px STIX, serif; }
  .mark { display: grid; place-items: center; width: 50px; height: 50px; border-radius: 50%; border: 2px solid ${c["line-strong"]};
    font: 26px STIX, STIXSup, serif; color: ${c.gold}; }
  main { align-self: center; max-width: ${card.home ? 640 : 700}px; }
  .eyebrow { font: 400 24px Mono, monospace; color: ${c.gold}; margin-bottom: 24px; }
  h1 { font: 500 ${card.home ? 92 : size}px/1.08 STIX, serif; letter-spacing: -0.015em; text-wrap: balance;
    display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; padding-bottom: 8px; }
  h1.home { background: linear-gradient(100deg, ${c["grad-1"]}, ${c["grad-2"]} 55%, ${c["grad-3"]});
    -webkit-background-clip: text; background-clip: text; color: transparent; }
  footer { display: flex; justify-content: space-between; font: 22px Mono, MonoSup, monospace; color: ${c.mute}; }
  .cipher { color: ${c.gold}; }
  .curve { position: absolute; right: 60px; top: 70px; }
</style></head><body>
  <div class="brand"><div class="mark">‡</div>Timur Manjosov</div>
  <main>
    <p class="eyebrow">${esc(eyebrow)}</p>
    <h1${card.home ? ' class="home"' : ""}>${esc(title)}</h1>
  </main>
  <footer><span>${esc(foot)}</span><span class="cipher">53‡‡†305))6*</span></footer>
  ${curveSvg()}
</body></html>`;
}

function chromiumPath() {
  return existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined;
}

/** Renders the image of every page in `dist` that asks for one. */
export async function renderOgImages(dist) {
  const cards = [];
  for (const file of walk(dist)) {
    const card = cardOf(readFileSync(file, "utf8"));
    if (card) cards.push(card);
  }
  mkdirSync(CACHE, { recursive: true });
  let browser = null;
  let page = null;
  let rendered = 0;
  try {
    for (const card of cards) {
      const html = template(card);
      const key = createHash("sha256").update(html).digest("hex").slice(0, 32);
      const cached = join(CACHE, `${key}.png`);
      if (!existsSync(cached)) {
        if (!browser) {
          const { chromium } = await import("playwright");
          try {
            browser = await chromium.launch({ executablePath: chromiumPath() });
          } catch (error) {
            throw new Error(
              `Open Graph images need Chromium (/usr/bin/chromium or \`npx playwright install chromium\`): ${error.message.split("\n")[0]}`,
            );
          }
          page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
        }
        await page.setContent(html);
        await page.evaluate(() => document.fonts.ready);
        writeFileSync(cached, await page.screenshot({ type: "png" }));
        rendered++;
      }
      const out = join(dist, card.path);
      mkdirSync(dirname(out), { recursive: true });
      copyFileSync(cached, out);
    }
  } finally {
    await browser?.close();
  }
  return { images: cards.length, rendered };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dist = resolve(process.argv[2] ?? "dist");
  const r = await renderOgImages(dist);
  console.log(`✓ Open Graph images: ${r.images} pages, ${r.rendered} newly rendered`);
}
