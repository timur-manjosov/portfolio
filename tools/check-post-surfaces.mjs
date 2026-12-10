// Every public article shows up everywhere it should (brief R5 §2.2, quality
// pass 3; Gold-Bug surfaces, R7), checked on the production build dist/:
//
//   node tools/check-post-surfaces.mjs
//
// For each article in src/content/blog that is neither a draft nor
// scheduled: its page with JSON-LD BlogPosting, /writing/, its topic page,
// the home page (the three newest), the site feed and its topic's feed, the
// sitemap, the search index, llms.txt and the ledger. For articles listed in
// TEXT_ONLY, the metadata surfaces name the topic only.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse as parseYaml } from "yaml";
import { isScheduled, resolveBuildDay } from "../src/lib/schedule.ts";
import { reporter } from "./lib.mjs";

const r = reporter("public posts on every surface");
let checks = 0;
const expect = (cond, where, msg) => {
  checks++;
  if (!cond) r.fail(where, msg);
};
const SITE = "https://timurmanjosov.com";
const D = "dist";
const read = (p) => (existsSync(join(D, p)) ? readFileSync(join(D, p), "utf8") : "");
const today = resolveBuildDay();
const posts = [];
for (const f of readdirSync("src/content/blog").filter((n) => n.endsWith(".md"))) {
  const fm = parseYaml(readFileSync(`src/content/blog/${f}`, "utf8").match(/^---\n([\s\S]*?)\n---/)[1]);
  if (fm.draft || isScheduled(new Date(fm.date), today)) continue;
  posts.push({ slug: f.slice(0, -3), ...fm, date: new Date(fm.date) });
}
posts.sort((a, b) => b.date - a.date || (a.slug < b.slug ? 1 : a.slug > b.slug ? -1 : 0));

const sitemap = read("sitemap.xml");
const llms = read("llms.txt");
const search = JSON.parse(read("search-index.json") || "[]");
const ledgerJson = JSON.parse(read("ledger.json") || "{}");
const blocks = ledgerJson.blocks ?? [];
posts.forEach((p, i) => {
  const url = `/writing/${p.slug}/`;
  const where = p.slug;
  const page = read(`${url}index.html`);
  expect(page.includes("<h1"), where, "article page missing");
  expect(/"@type":"BlogPosting"/.test(page), where, "no JSON-LD BlogPosting");
  for (const list of ["/writing/", `/writing/${p.topic}/`])
    expect(read(`${list}index.html`).includes(`href="${url}"`), where, `not listed on ${list}`);
  if (i < 3) expect(read("index.html").includes(`href="${url}"`), where, "one of the three newest, not on /");
  expect(read("feed.xml").includes(`${SITE}${url}`), where, "not in /feed.xml");
  expect(read(`writing/${p.topic}/feed.xml`).includes(`${SITE}${url}`), where, "not in its topic feed");
  expect(sitemap.includes(`<loc>${SITE}${url}</loc>`), where, "not in the sitemap");
  expect(llms.includes(`${SITE}${url}`), where, "not in llms.txt");
  expect(
    search.some((e) => e.u === url),
    where,
    "not in the search index",
  );
  expect(
    blocks.some((b) => b.url === `${SITE}${url}`),
    where,
    "not in ledger.json",
  );
});
expect(blocks.length === posts.length, "ledger.json", `${blocks.length} blocks for ${posts.length} articles`);

// Text only, never metadata (brief R6 §2.6): the Bitcoin post states the
// author's own investment rules in its text. Title, description, Open Graph,
// Twitter card, JSON-LD, the feed's item head, the llms.txt entry, the
// search index's title/description and the Markdown twin's head name the
// topic only. Full-text outputs (the page body, content:encoded, the twin's
// body, llms-full.txt, the search index's text field) show the text as
// published. The words below mark the personal part; none may appear on a
// metadata surface of these posts.
const TEXT_ONLY = {
  "bitcoin-what-gets-decided-in-the-coming-decades": [
    "world ETF",
    "savings rate",
    "allocation",
    "rebalanc",
    "portfolio",
    "wealth",
  ],
};
const metaSurfaces = (p, url) => {
  const page = read(`${url}index.html`);
  const out = [];
  out.push(page.match(/<title>([^<]*)<\/title>/)?.[1] ?? "");
  for (const m of page.matchAll(/<meta (?:name|property)="([^"]+)" content="([^"]*)"/g))
    if (/^(description|og:|twitter:|article:)/.test(m[1])) out.push(m[2]);
  for (const m of page.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) out.push(m[1]);
  for (const feedFile of ["feed.xml", `writing/${p.topic}/feed.xml`]) {
    const item =
      read(feedFile)
        .split("<item>")
        .find((s) => s.includes(`${SITE}${url}<`)) ?? "";
    out.push(item.replace(/<content:encoded>[\s\S]*?<\/content:encoded>/, ""));
  }
  out.push(llms.split("\n").find((l) => l.includes(`${SITE}${url})`)) ?? "");
  const entry = search.find((e) => e.u === url);
  out.push(`${entry?.t ?? ""} ${entry?.d ?? ""}`);
  out.push(read(`${url}index.md`).split(/\n# /)[0]);
  out.push(JSON.stringify(blocks.find((b) => b.url === `${SITE}${url}`) ?? {}));
  return out.join("\n");
};
for (const p of posts) {
  const words = TEXT_ONLY[p.slug];
  if (!words) continue;
  const url = `/writing/${p.slug}/`;
  const meta = metaSurfaces(p, url).toLowerCase();
  for (const w of words) expect(!meta.includes(w.toLowerCase()), p.slug, `metadata names "${w}" (text only)`);
  // The check must see real surfaces, not empty strings.
  expect(meta.includes(p.title.toLowerCase()), p.slug, "metadata surfaces not found");
}
for (const slug of Object.keys(TEXT_ONLY))
  expect(
    posts.some((p) => p.slug === slug),
    slug,
    "TEXT_ONLY names an article that is not public",
  );

r.done(
  `${posts.length} public article(s), ${checks} checks: page + JSON-LD, /writing/, topic, home, feeds, sitemap, search, llms.txt, ledger; text-only topics absent from metadata`,
);
