// Brand images (R4-D7, gold since R7): the Open Graph default image and the
// favicons, in the vault palette of src/styles/tokens.css, rendered locally
// by Chromium with the self-hosted fonts. No third party, no new dependency.
// Run after a palette change and commit the results:
//
//   node tools/brand-assets.mjs [--chromium <path>]   (default /usr/bin/chromium)
//
// Writes public/images/og-default.png (1200×630, the home card of
// tools/og-images.mjs), public/favicon.svg, public/images/favicon-16.png,
// favicon-32.png, icon-192.png, icon-512.png, public/apple-touch-icon.png and
// public/manifest.webmanifest.
//
// The mark is the double dagger ‡ of the Gold-Bug cipher, drawn as paths (an
// icon cannot rely on a font): a vertical stem with two crossbars, gold on
// the vault background.
import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { template } from "./og-images.mjs";

const args = process.argv.slice(2);
const i = args.indexOf("--chromium");
const executablePath = i >= 0 ? args[i + 1] : "/usr/bin/chromium";

// Vault palette: the [data-theme="dark"] block of tokens.css, colour tokens only.
const tokens = readFileSync("src/styles/tokens.css", "utf8");
const vault = tokens.match(/^:root\[data-theme="dark"\] \{([\s\S]*?)\n\}/m)[1];
const c = Object.fromEntries(
  [...vault.matchAll(/--color-([\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map((m) => [m[1], m[2].toLowerCase()]),
);

/** The ‡ mark on a 64×64 grid: stem, two tapered crossbars, gold gradient. */
const markSvg = (rounded) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${c["grad-1"]}" />
      <stop offset="0.55" stop-color="${c["grad-2"]}" />
      <stop offset="1" stop-color="${c["grad-3"]}" />
    </linearGradient>
  </defs>
  <rect width="64" height="64"${rounded ? ' rx="14"' : ""} fill="${c.bg}" />
  <g fill="url(#g)">
    <path d="M29 8h6l-0.6 48h-4.8z" />
    <path d="M17 19.5q7.5 -2.2 15 -2.2t15 2.2v4q-7.5 -2.2 -15 -2.2t-15 2.2z" />
    <path d="M17 40.5q7.5 -2.2 15 -2.2t15 2.2v4q-7.5 -2.2 -15 -2.2t-15 2.2z" />
  </g>
</svg>
`;

const browser = await chromium.launch({ executablePath });
async function render(html, width, height, path, transparent = false) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  await page.setContent(html);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path, omitBackground: transparent });
  await page.close();
  console.log(`wrote ${path}`);
}
const iconHtml = (size, rounded) =>
  `<!doctype html><html><head><style>*{margin:0}body{width:${size}px;height:${size}px;overflow:hidden;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style></head><body>${markSvg(rounded)}</body></html>`;

await render(
  template({ path: "/images/og-default.png", kind: "page", home: true, title: "", section: "", date: "" }),
  1200,
  630,
  "public/images/og-default.png",
);
await render(iconHtml(16, true), 16, 16, "public/images/favicon-16.png", true);
await render(iconHtml(32, true), 32, 32, "public/images/favicon-32.png", true);
// Android/Chromium home-screen and bookmark sizes, and Apple's touch icon:
// opaque squares (the systems round the corners themselves).
for (const size of [192, 512])
  await render(iconHtml(size, false), size, size, `public/images/icon-${size}.png`);
await render(iconHtml(180, false), 180, 180, "public/apple-touch-icon.png");
await browser.close();

writeFileSync("public/favicon.svg", markSvg(true));
console.log("wrote public/favicon.svg");

writeFileSync(
  "public/manifest.webmanifest",
  `${JSON.stringify(
    {
      name: "Timur Manjosov",
      short_name: "Timur M.",
      start_url: "/",
      display: "browser",
      background_color: c.bg,
      theme_color: c.bg,
      icons: [
        { src: "/images/icon-192.png", sizes: "192x192", type: "image/png" },
        { src: "/images/icon-512.png", sizes: "512x512", type: "image/png" },
        { src: "/favicon.svg", sizes: "any", type: "image/svg+xml" },
      ],
    },
    null,
    2,
  )}\n`,
);
console.log("wrote public/manifest.webmanifest");
