// Browser checks with Playwright (Chromium) against tools/serve.mjs, which
// sends the production security headers including the strict CSP
// (Gold-Bug, R7; replaces the bilingual suite of R3–R6):
//
//   1. axe-core WCAG 2.2 A/AA on every page, in light AND dark scheme;
//      no horizontal overflow at 320 / 375 / 390 / 768 / 1280 / 1440 px;
//      no request to another origin, no cookies, no console errors, no CSP
//      violations
//   2. without JavaScript: content, navigation and the still curve are
//      there; the palette and theme buttons stay hidden; nothing is hidden
//      by reveal; the hero title reads in full
//   3. theme toggle: aria-pressed in sync, choice persists, applied before paint
//   4. command palette: Ctrl+K opens a modal dialog with focus in the input,
//      typing finds an article, ↓/Enter opens it, Tab stays inside, Esc
//      closes and gives focus back; the theme command works
//   5. work table: the language filter (only where every language has ≥ 2
//      projects) hides and shows rows with aria-pressed in sync; fresh
//      /data/github.json updates the numbers; broken JSON, and valid data that
//      lacks a repository of the build, change nothing
//   6. proof box: "Verify in your browser" recomputes d_i and h_i and says ok;
//      a changed twin is reported as a mismatch
//   7. feeds are well-formed XML; a sample of old URLs redirects to pages
//      that exist
//   8. motion (R7 §3): the headline decrypts once per session in under 2 s
//      without moving anything and ends with the original markup; the curve
//      moves only while on screen and while the tab is visible, and its point
//      R stays on the curve; charts draw in once; reveal always ends visible;
//      hover lifts cards by at most 4 px, only with a hovering pointer;
//      under prefers-reduced-motion nothing moves, nothing is hidden, no
//      animation frame is requested; no layout shift (CLS 0) while loading,
//      scrolling and hovering; no animation frames at all once nothing moves
//
//   node tools/check-browser.mjs [dist] [--chromium <path>]
// --chromium: use an installed Chromium (e.g. /usr/bin/chromium) instead of
// Playwright's own build (`npx playwright install chromium`, used in CI).
import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "playwright";
import { onCurve, VIEW } from "../src/lib/curve.ts";
import { reporter } from "./lib.mjs";
import { startServer } from "./serve.mjs";

const args = process.argv.slice(2);
const chromiumAt = args.includes("--chromium") ? args[args.indexOf("--chromium") + 1] : undefined;
const dist = args[0] && !args[0].startsWith("--") ? args[0] : "dist";
const r = reporter("browser checks");
const config = JSON.parse(readFileSync(new URL("../deploy/site-config.json", import.meta.url), "utf8"));

const server = await startServer(dist, 0);
const origin = `http://127.0.0.1:${server.address().port}`;

let browser;
try {
  browser = await chromium.launch(chromiumAt ? { executablePath: chromiumAt } : {});
} catch (error) {
  console.error(`Cannot start Chromium (${error.message.split("\n")[0]}).`);
  console.error("Install it with: npx playwright install chromium, or pass --chromium <path>");
  server.close();
  process.exit(2);
}
console.log(`Chromium ${browser.version()}${chromiumAt ? ` (${chromiumAt})` : ""}`);

const sitemap = await (await fetch(`${origin}/sitemap.xml`)).text();
const pages = [
  ...new Set([
    "/",
    "/404.html",
    ...[...sitemap.matchAll(/<loc>https:\/\/timurmanjosov\.com([^<]+)<\/loc>/g)].map((m) => m[1]),
  ]),
];
const article = pages.find((p) => /^\/writing\/[^/]+\/$/.test(p) && p.includes("elliptic"));
const stats = { axe: 0, overflow: 0, noJs: 0, feeds: 0, redirects: 0, motion: 0, csp: 0 };

/** Scroll down a viewport at a time (two frames each) and back up, then let
 * reveal transitions finish (src/scripts/reveal.ts, DONE_AFTER = 800 ms). */
async function scrollThrough(page) {
  await page.evaluate(async () => {
    const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    for (let y = 0; y < document.documentElement.scrollHeight; y += window.innerHeight * 0.8) {
      window.scrollTo(0, y);
      await frame();
    }
    window.scrollTo(0, 0);
    await frame();
  });
  await page.waitForTimeout(900);
}

const cspProbe = () => {
  document.addEventListener("securitypolicyviolation", (e) => {
    console.error(`CSP violation: ${e.violatedDirective} ${e.blockedURI}`);
  });
};

function watch(page, where) {
  page.addInitScript(cspProbe);
  page.on("request", (req) => {
    const url = new URL(req.url());
    if (url.origin !== origin && !["data:", "blob:"].includes(url.protocol))
      r.fail(where, `third-party request: ${req.url()}`);
  });
  page.on("console", (msg) => {
    if (/CSP violation|Content Security Policy/.test(msg.text())) stats.csp++;
    if (msg.type() === "error" && !/404 \(Not Found\)/.test(msg.text()))
      r.fail(where, `console error: ${msg.text().slice(0, 160)}`);
  });
  page.on("pageerror", (err) => r.fail(where, `page error: ${err.message}`));
}

// ---- 1. axe in both schemes, overflow, cookies ---------------------------------
for (const scheme of ["light", "dark"]) {
  const context = await browser.newContext({ colorScheme: scheme });
  for (const path of pages) {
    const page = await context.newPage();
    watch(page, `${path} [${scheme}]`);
    await page.goto(origin + path, { waitUntil: "load" });
    await scrollThrough(page);
    const result = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
      .analyze();
    stats.axe++;
    for (const v of result.violations) {
      const targets = v.nodes
        .slice(0, 3)
        .map((n) => n.target.join(" "))
        .join(", ");
      r.fail(`${path} [${scheme}]`, `axe ${v.id} (${v.impact}): ${v.help} → ${targets}`);
    }
    if (scheme === "light") {
      for (const width of [320, 375, 390, 768, 1280, 1440]) {
        await page.setViewportSize({ width, height: 800 });
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        stats.overflow++;
        if (overflow > 0) r.fail(path, `horizontal overflow of ${overflow}px at ${width}px width`);
      }
    }
    await page.close();
  }
  const cookies = await context.cookies();
  if (cookies.length) r.fail(scheme, `cookies set: ${cookies.map((c) => c.name).join(", ")}`);
  await context.close();
}

// ---- 2. without JavaScript ------------------------------------------------------
{
  const context = await browser.newContext({ javaScriptEnabled: false });
  for (const path of pages) {
    const page = await context.newPage();
    await page.goto(origin + path);
    stats.noJs++;
    const s = await page.evaluate(() => ({
      main: (document.querySelector("main")?.textContent ?? "").trim().length,
      nav: [...document.querySelectorAll(".site-nav a")].map((a) => a.getAttribute("href")),
      paletteShown: [...document.querySelectorAll("[data-palette-open]")].some((b) => !b.hidden),
      themeShown: [...document.querySelectorAll("[data-theme-toggle]")].some((b) => !b.hidden),
      revealHidden: document.querySelectorAll("[data-reveal]").length,
      invisible: [...document.querySelectorAll("main h1, main h2, main p, main li, main td")].filter(
        (el) => getComputedStyle(el).visibility === "hidden" || Number(getComputedStyle(el).opacity) === 0,
      ).length,
    }));
    if (s.main < 40) r.fail(`${path} [no JS]`, "main content missing");
    if (s.nav.join() !== "/work/,/writing/,/about/,/contact/")
      r.fail(`${path} [no JS]`, `navigation ${s.nav.join()}`);
    if (s.paletteShown || s.themeShown) r.fail(`${path} [no JS]`, "a JS-only button is visible");
    if (s.revealHidden || s.invisible)
      r.fail(`${path} [no JS]`, `${s.revealHidden + s.invisible} hidden element(s)`);
    if (path === "/") {
      const hero = await page.evaluate(() => ({
        title: document.querySelector("h1")?.textContent?.replace(/\s+/g, " ").trim(),
        curve: document.querySelector("[data-curve] [data-point='R'] circle")?.getAttribute("cx"),
      }));
      if (hero.title !== "I understand things by building them.")
        r.fail("/ [no JS]", `hero title "${hero.title}"`);
      if (!hero.curve) r.fail("/ [no JS]", "the still image of the curve is missing");
    }
    await page.close();
  }
  await context.close();
}

// ---- 3. theme toggle ------------------------------------------------------------
{
  const context = await browser.newContext({ colorScheme: "light" });
  const page = await context.newPage();
  watch(page, "theme");
  await page.goto(`${origin}/`);
  const toggle = page.locator("[data-theme-toggle]");
  if (!(await toggle.isVisible())) r.fail("theme", "toggle not revealed with JS");
  const state = () =>
    page.evaluate(() => ({
      theme: document.documentElement.dataset.theme ?? "",
      pressed: document.querySelector("[data-theme-toggle]")?.getAttribute("aria-pressed"),
    }));
  const before = await state();
  await toggle.click();
  await page.waitForTimeout(100);
  const after = await state();
  if (after.theme !== "dark" || after.pressed !== "true")
    r.fail("theme", `after click: ${JSON.stringify(after)} (before ${JSON.stringify(before)})`);
  // Persisted and applied by the blocking /theme-init.js before first paint.
  // Recorded the moment <body> is parsed: before the first paint.
  await page.addInitScript(() => {
    new MutationObserver((_, obs) => {
      if (!document.body) return;
      window.__themeAtStart = document.documentElement.dataset.theme ?? "";
      obs.disconnect();
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto(`${origin}/writing/`);
  const early = await page.evaluate(() => window.__themeAtStart);
  if (early !== "dark") r.fail("theme", `not applied before first paint on the next page (${early})`);
  await toggle.click();
  await page.waitForTimeout(100);
  const back = await state();
  if (back.theme !== "light" || back.pressed !== "false")
    r.fail("theme", `toggle back: ${JSON.stringify(back)}`);
  await context.close();
}

// ---- 4. command palette ------------------------------------------------------------
{
  const context = await browser.newContext();
  const page = await context.newPage();
  watch(page, "palette");
  await page.goto(`${origin}/work/`);
  const opener = page.locator("[data-palette-open]");
  if (!(await opener.isVisible())) r.fail("palette", "button not revealed with JS");
  await page.locator("main").click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("Control+k");
  await page.waitForTimeout(100);
  let s = await page.evaluate(() => ({
    open: document.querySelector("[data-palette]")?.open,
    modal: document.querySelector("[data-palette]")?.matches(":modal"),
    focus: document.activeElement?.matches("[data-palette-input]"),
  }));
  if (!s.open || !s.modal || !s.focus) r.fail("palette", `Ctrl+K: ${JSON.stringify(s)}`);
  await page.keyboard.type("group law");
  await page
    .waitForFunction(
      () => document.querySelectorAll("[data-palette-list] [data-kind='result']").length > 0,
      null,
      { timeout: 3000 },
    )
    .catch(() => r.fail("palette", "no result for 'group law'"));
  const first = await page.evaluate(() => {
    const opt = document.querySelector("[data-palette-list] [role='option'][aria-selected='true']");
    return {
      href: opt?.dataset.href,
      active:
        document.querySelector("[data-palette-input]")?.getAttribute("aria-activedescendant") === opt?.id,
    };
  });
  if (first.href !== "/writing/elliptic-curve-group-law/" || !first.active)
    r.fail("palette", `first result ${JSON.stringify(first)}`);
  // Tab stays inside the dialog.
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press("Tab");
    const inside = await page.evaluate(() => Boolean(document.activeElement?.closest("[data-palette]")));
    if (!inside) {
      r.fail("palette", "Tab left the dialog");
      break;
    }
  }
  await page.locator("[data-palette-input]").focus();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(100);
  s = await page.evaluate(() => ({ open: document.querySelector("[data-palette]")?.open }));
  if (s.open) r.fail("palette", "Esc did not close it");
  // Opened with the button: Esc gives focus back to the button.
  await opener.click();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(100);
  if (!(await page.evaluate(() => document.activeElement?.matches("[data-palette-open]"))))
    r.fail("palette", "focus did not return to the opener");
  // Enter opens the active result.
  await page.keyboard.press("Control+k");
  await page.keyboard.type("subset sum");
  await page.waitForFunction(() => document.querySelector("[data-palette-list] [data-kind='result']"));
  await Promise.all([page.waitForURL(/\/writing\/subset-sum/), page.keyboard.press("Enter")]);
  // The theme command.
  await page.keyboard.press("Control+k");
  await page.keyboard.type("theme");
  await page.waitForTimeout(50);
  const before = await page.evaluate(() => document.documentElement.dataset.theme ?? "auto");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(100);
  const after = await page.evaluate(() => document.documentElement.dataset.theme ?? "auto");
  if (before === after) r.fail("palette", "the theme command changed nothing");
  await context.close();
}

// ---- 5. work table: filter and live data ---------------------------------------------
{
  const context = await browser.newContext();
  const page = await context.newPage();
  watch(page, "work");
  await page.goto(`${origin}/work/`);
  const chips = page.locator("[data-filter] [data-filter-value]");
  const n = await chips.count();
  const langs = await page.evaluate(() =>
    [...document.querySelectorAll("tr[data-repo]")].map((tr) => tr.dataset.language ?? ""),
  );
  const counts = {};
  for (const l of langs) counts[l] = (counts[l] ?? 0) + 1;
  const filterable = Object.values(counts).every((c) => c >= 2) && !counts[""];
  if (filterable !== n > 0)
    r.fail("work", `filter shown: ${n > 0}, expected ${filterable} (${JSON.stringify(counts)})`);
  if (n > 0) {
    if (!(await chips.first().isVisible())) r.fail("work", "filter chips not visible with JS");
    const lang = Object.keys(counts)[0];
    await page.locator(`[data-filter-value="${lang}"]`).click();
    const visible = await page.evaluate(() =>
      [...document.querySelectorAll("tr[data-repo]")]
        .filter((tr) => !tr.hidden)
        .map((tr) => tr.dataset.language),
    );
    if (visible.length !== counts[lang] || visible.some((l) => l !== lang))
      r.fail("work", `filter ${lang}: visible ${visible.join(",")}`);
    const pressed = await page.locator(`[data-filter-value="${lang}"]`).getAttribute("aria-pressed");
    if (pressed !== "true") r.fail("work", "aria-pressed not in sync");
    await page.locator('[data-filter-value=""]').click();
    const all = await page.evaluate(
      () => [...document.querySelectorAll("tr[data-repo]")].filter((tr) => !tr.hidden).length,
    );
    if (all !== langs.length) r.fail("work", `"all" shows ${all} of ${langs.length}`);
  }
  await context.close();

  // Live data: a fresh /data/github.json changes the numbers on the page.
  const fresh = JSON.parse(readFileSync(`${dist}/data/github.json`, "utf8"));
  fresh.repos[0].commits += 1000;
  fresh.repos[0].weekly[25] += 1000;
  const total = fresh.repos.reduce((s, x) => s + x.commits, 0);
  // Valid data that lacks a repository of the build (a showcase topic removed
  // by mistake) must be ignored as a whole.
  const shrunk = { ...fresh, repos: fresh.repos.slice(1) };
  // A repository tagged after the build gets a new row; markup in its
  // description must arrive as text.
  const hostile = {
    ...fresh,
    repos: [
      ...fresh.repos,
      {
        ...fresh.repos[0],
        name: "tagged-later",
        url: fresh.repos[0].url.replace(/[^/]+$/, "tagged-later"),
        description: '<img src=x onerror="document.title=1"> & <b>bold</b>',
      },
    ],
  };
  for (const [label, body, expectChange] of [
    ["fresh data", JSON.stringify(fresh), true],
    ["data without a built repository", JSON.stringify(shrunk), false],
    ["markup in a new repository", JSON.stringify(hostile), "hostile"],
    ["broken data", '{"schema":1,"repos":[{"name":"<img src=x onerror=alert(1)>"}]}', false],
    ["not JSON", "<html>", false],
  ]) {
    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    watch(p, `work [${label}]`);
    await p.route("**/data/github.json", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body }),
    );
    const original = await (await fetch(`${origin}/work/`)).text();
    const shownBefore = original.match(/data-metric="commits">([^<]+)</)?.[1];
    await p.goto(`${origin}/work/`);
    await p.waitForTimeout(400);
    const shown = await p.evaluate(() =>
      document.querySelector("[data-metric='commits']")?.textContent?.trim(),
    );
    const hostileTotal = hostile.repos.reduce((sum, x) => sum + x.commits, 0);
    const want =
      expectChange === "hostile"
        ? hostileTotal.toLocaleString("en-GB")
        : expectChange
          ? total.toLocaleString("en-GB")
          : shownBefore;
    if (shown !== want) r.fail(`work [${label}]`, `commits metric "${shown}", expected "${want}"`);
    if (await p.evaluate(() => document.querySelector("img[src='x'], .projects__desc b") !== null))
      r.fail(`work [${label}]`, "markup from the data was rendered");
    if (expectChange === "hostile") {
      const desc = await p.evaluate(
        () => document.querySelector("tr[data-repo='tagged-later'] .projects__desc")?.textContent,
      );
      if (desc !== hostile.repos.at(-1).description)
        r.fail(`work [${label}]`, `new row missing or description altered: ${desc}`);
    }
    await ctx.close();
  }
}

// ---- 6. proof box -------------------------------------------------------------------
if (article) {
  for (const [label, tamper] of [
    ["intact", false],
    ["tampered twin", true],
  ]) {
    const context = await browser.newContext();
    const page = await context.newPage();
    watch(page, `proof [${label}]`);
    if (tamper)
      await page.route("**/index.md", async (route) => {
        const res = await route.fetch();
        route.fulfill({ response: res, body: `${await res.text()}\nchanged` });
      });
    await page.goto(origin + article);
    const button = page.locator("[data-proof-verify]");
    if (!(await button.isVisible())) {
      r.fail(`proof [${label}]`, "verify button not revealed with JS");
      await context.close();
      continue;
    }
    await button.click();
    await page
      .waitForFunction(
        () => /^(ok|fail)$/.test(document.querySelector("[data-proof-result]")?.dataset.state ?? ""),
        null,
        {
          timeout: 5000,
        },
      )
      .catch(() => {});
    const state = await page.evaluate(() => document.querySelector("[data-proof-result]")?.dataset.state);
    if (state !== (tamper ? "fail" : "ok")) r.fail(`proof [${label}]`, `state ${state}`);
    await context.close();
  }
}

// ---- 7. feeds and old URLs -------------------------------------------------------------
{
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`${origin}/`);
  const feeds = [
    "/feed.xml",
    ...pages.filter((p) => /^\/writing\/[^/]+\/$/.test(p)).map((p) => `${p}feed.xml`),
  ];
  for (const feed of feeds) {
    const res = await fetch(origin + feed);
    if (res.status === 404) continue; // articles have no feed
    const xml = await res.text();
    stats.feeds++;
    const ok = await page.evaluate((x) => {
      const doc = new DOMParser().parseFromString(x, "application/xml");
      return !doc.querySelector("parsererror") && doc.querySelectorAll("item").length > 0;
    }, xml);
    if (!ok) r.fail(feed, "not well-formed RSS with items");
  }
  const sample = config.redirects.filter((_, i) => i % 9 === 0);
  for (const rd of sample) {
    const from = rd.from.endsWith("*") ? `${rd.from.slice(0, -1)}some-old-tag/` : rd.from;
    const res = await page.goto(origin + from);
    stats.redirects++;
    const url = new URL(page.url());
    if (res?.status() !== 200 || `${url.pathname}${url.hash}` !== rd.to)
      r.fail(from, `landed on ${url.pathname}${url.hash} (${res?.status()}), expected ${rd.to}`);
  }
  await context.close();
}

// ---- 8. motion ---------------------------------------------------------------------------
/** Counts requestAnimationFrame calls from page scripts. */
const rafCounter = () => {
  window.__raf = 0;
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => {
    window.__raf++;
    return raf(cb);
  };
};
/** Layout shifts as PerformanceObserver reports them (without recent input). */
const clsProbe = () => {
  window.__cls = 0;
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) if (!e.hadRecentInput) window.__cls += e.value;
  }).observe({ type: "layout-shift", buffered: true });
};

{
  // (a) decrypt: once per session, < 2 s, nothing moves, original markup back.
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  watch(page, "decrypt");
  await page.addInitScript(clsProbe);
  const html = await (await fetch(`${origin}/`)).text();
  const markup = html.match(/<h1[^>]*data-decrypt[^>]*>([\s\S]*?)<\/h1>/)?.[1]?.trim();
  await page.goto(`${origin}/`);
  const box0 = await page.locator("h1").boundingBox();
  const running = await page.evaluate(() => Boolean(document.querySelector("h1 .decrypt")));
  if (!running) r.fail("decrypt", "did not run on the first visit");
  const t0 = Date.now();
  await page
    .waitForFunction(() => !document.querySelector("h1 .decrypt"), null, { timeout: 2500 })
    .catch(() => {});
  const took = Date.now() - t0;
  stats.motion++;
  if (took >= 2000) r.fail("decrypt", `took ${took} ms (limit 2 s)`);
  const box1 = await page.locator("h1").boundingBox();
  if (JSON.stringify(box0) !== JSON.stringify(box1))
    r.fail("decrypt", `headline box changed ${JSON.stringify([box0, box1])}`);
  const after = await page.evaluate(() => document.querySelector("h1")?.innerHTML.trim());
  if (after !== markup) r.fail("decrypt", "the headline is not restored to its original markup");
  const cls = await page.evaluate(() => window.__cls);
  if (cls > 0) r.fail("decrypt", `layout shift ${cls}`);
  await page.goto(`${origin}/work/`);
  await page.goto(`${origin}/`);
  if (await page.evaluate(() => Boolean(document.querySelector("h1 .decrypt"))))
    r.fail("decrypt", "ran a second time in the same session");
  await context.close();
}
{
  // (b) curve: moves on screen, stops off screen and in a hidden tab; R on the curve.
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  watch(page, "curve");
  await page.addInitScript(rafCounter);
  await page.goto(`${origin}/`);
  await page.waitForTimeout(2200); // decrypt over
  const pos = () =>
    page.evaluate(() => {
      const c = (n) => document.querySelector(`[data-curve] [data-point='${n}'] circle`);
      return {
        P: [Number(c("P")?.getAttribute("cx")), Number(c("P")?.getAttribute("cy"))],
        R: [Number(c("R")?.getAttribute("cx")), Number(c("R")?.getAttribute("cy"))],
      };
    });
  const a = await pos();
  await page.waitForTimeout(500);
  const b = await pos();
  stats.motion++;
  if (a.P[0] === b.P[0]) r.fail("curve", "P does not move while on screen");
  // R from the screen back to curve coordinates must satisfy y² = x³ − x + 1.
  for (const s of [a, b]) {
    const x = VIEW.X0 + (s.R[0] / VIEW.W) * (VIEW.X1 - VIEW.X0);
    const y = VIEW.Y - (s.R[1] / VIEW.H) * (2 * VIEW.Y);
    if (!onCurve(x, y, 1e-2)) r.fail("curve", `R = (${x.toFixed(3)}, ${y.toFixed(3)}) is not on the curve`);
  }
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(300);
  const off0 = await page.evaluate(() => window.__raf);
  await page.waitForTimeout(600);
  const off1 = await page.evaluate(() => window.__raf);
  if (off1 !== off0) r.fail("curve", `${off1 - off0} animation frames while off screen`);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(200);
  // A hidden tab: Chromium reports visibilityState through a new page in front.
  const cover = await context.newPage();
  await cover.goto(`${origin}/about/`);
  await cover.bringToFront();
  await page.waitForTimeout(200);
  const hiddenState = await page.evaluate(() => document.visibilityState);
  const h0 = await page.evaluate(() => window.__raf);
  await page.waitForTimeout(600);
  const h1 = await page.evaluate(() => window.__raf);
  if (hiddenState === "hidden" && h1 !== h0) r.fail("curve", `${h1 - h0} animation frames in a hidden tab`);
  await context.close();
}
/** Top edge of the card or block around a link, in document coordinates. */
const boxTop = (loc) =>
  loc.evaluate((el) => (el.closest(".card, .block") ?? el).getBoundingClientRect().top + window.scrollY);
{
  // (c) reveal + charts + hover + CLS on every page type, at 1440 and 390.
  for (const [width, hover] of [
    [1440, true],
    [390, false],
  ]) {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      hasTouch: !hover,
      isMobile: !hover,
    });
    for (const path of ["/", "/work/", "/writing/", article, "/about/"].filter(Boolean)) {
      const page = await context.newPage();
      watch(page, `${path} motion [${width}]`);
      await page.addInitScript(clsProbe);
      await page.goto(origin + path);
      await scrollThrough(page);
      stats.motion++;
      const s = await page.evaluate(() => ({
        hidden: document.querySelectorAll("[data-reveal='hidden']").length,
        undrawn: [...document.querySelectorAll(".chart[data-draw]")].filter((c) => c.dataset.draw !== "now")
          .length,
        cls: window.__cls,
      }));
      if (s.hidden) r.fail(`${path} [${width}]`, `${s.hidden} element(s) still hidden after scrolling`);
      if (s.undrawn) r.fail(`${path} [${width}]`, `${s.undrawn} chart(s) never drawn`);
      if (s.cls > 0) r.fail(`${path} [${width}]`, `layout shift ${s.cls.toFixed(4)}`);
      // The link inside a card or ledger block: hovering it lifts the box.
      const link = page.locator("main a.card, main .card a, main .block__title a").first();
      if (await link.count()) {
        await link.scrollIntoViewIfNeeded();
        const y0 = await boxTop(link);
        await link.hover();
        await page.waitForTimeout(450);
        const y1 = await boxTop(link);
        if (hover && y0 - y1 > 4.01)
          r.fail(`${path} [${width}]`, `hover lifts by ${(y0 - y1).toFixed(1)} px (max 4)`);
        // Touch screen (hover: none): the hover rules live in @media (hover:
        // hover), so a pointer over the card must not lift it (sticky hover).
        if (!hover && Math.abs(y0 - y1) > 0.01)
          r.fail(`${path} [${width}]`, "a card lifts without a hovering pointer");
      }
      await page.close();
    }
    await context.close();
  }
}
{
  // (d) reduced motion: nothing moves, nothing hidden, no animation frames.
  const context = await browser.newContext({
    reducedMotion: "reduce",
    viewport: { width: 1440, height: 900 },
  });
  for (const path of ["/", "/work/", article].filter(Boolean)) {
    const page = await context.newPage();
    watch(page, `${path} [reduced motion]`);
    await page.addInitScript(rafCounter);
    await page.goto(origin + path);
    await page.waitForTimeout(300);
    const s = await page.evaluate(() => ({
      decrypt: Boolean(document.querySelector("h1 .decrypt")),
      hidden: document.querySelectorAll("[data-reveal]").length,
      raf: window.__raf,
      long: [...document.querySelectorAll("main *")].filter((el) => {
        const cs = getComputedStyle(el);
        const ms = (v) =>
          Math.max(...v.split(",").map((x) => Number.parseFloat(x) * (x.trim().endsWith("ms") ? 1 : 1000)));
        return (
          ms(cs.animationDuration) > 1 ||
          (/transform/.test(cs.transitionProperty) && ms(cs.transitionDuration) > 1)
        );
      }).length,
    }));
    stats.motion++;
    if (s.decrypt) r.fail(`${path} [reduced]`, "decrypt runs");
    if (s.hidden) r.fail(`${path} [reduced]`, `${s.hidden} element(s) marked for reveal`);
    if (s.raf) r.fail(`${path} [reduced]`, `${s.raf} animation frame(s) requested`);
    if (s.long) r.fail(`${path} [reduced]`, `${s.long} element(s) with movement transitions or animations`);
    await page.close();
  }
  await context.close();
}
{
  // (e) background: no animation frames on pages without the curve, once idle.
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  for (const path of ["/work/", "/writing/", article, "/about/", "/contact/"].filter(Boolean)) {
    const page = await context.newPage();
    await page.addInitScript(rafCounter);
    await page.goto(origin + path);
    await scrollThrough(page);
    const a = await page.evaluate(() => window.__raf);
    await page.waitForTimeout(1000);
    const b = await page.evaluate(() => window.__raf);
    if (b !== a) r.fail(`${path} [idle]`, `${b - a} animation frames per second while idle`);
    await page.close();
  }
  await context.close();
}

if (stats.csp) r.fail("CSP", `${stats.csp} violation(s)`);
await browser.close();
server.close();
r.done(
  `${stats.axe} axe runs (light + dark), ${stats.overflow} width checks, ${stats.noJs} pages without JS, theme, palette, work filter + live data, proof box, ${stats.feeds} feeds, ${stats.redirects} redirects, ${stats.motion} motion checks, no background frames`,
);
