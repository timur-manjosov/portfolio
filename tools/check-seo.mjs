// Structural SEO / machine-readability checks on the built HTML:
//   - exactly one <h1>, <html lang="en"> everywhere (English only, R7-D2),
//     no hreflang alternates left over from the bilingual site
//   - title, meta description, canonical (unless noindex) pointing at itself
//   - JSON-LD parses, carries Person + WebSite, BlogPosting on articles,
//     SoftwareSourceCode on project pages; Person.sameAs == rel="me" links on /contact/
//   - sitemap.xml lists exactly the indexable pages; robots.txt points to it
//   - every feed linked via autodiscovery exists and carries full text
//   - unique <title> and meta description per indexable page, description
//     ≤ 160 characters, Open Graph/Twitter tags with absolute URLs and an
//     image that exists, og:type article on articles and website elsewhere,
//     article:* times and tags on articles, meta author, noindex only where
//     intended (404 pages; drafts and scheduled posts in test builds)
//   Structured data in depth: tools/check-jsonld.mjs (same npm script).
import { existsSync } from "node:fs";
import { join } from "node:path";
import { TOPICS } from "../src/data/topics.ts";
import { t } from "../src/text.ts";
import { htmlFiles, read, rel, reporter } from "./lib.mjs";

const dist = process.argv[2] ?? "dist";
const SITE = "https://timurmanjosov.com";
const r = reporter("SEO / structured data");

const attr = (tag, name) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];
const urlOf = (file) => rel(dist, file).replace(/index\.html$/, "");

const pages = new Map();
for (const file of htmlFiles(dist)) {
  const html = read(file);
  const url = urlOf(file);
  const links = [...html.matchAll(/<link\b[^>]*>/g)].map((m) => m[0]);
  const alternates = Object.fromEntries(
    links
      .filter((l) => attr(l, "rel") === "alternate" && attr(l, "hreflang"))
      .map((l) => [attr(l, "hreflang"), attr(l, "href")]),
  );
  const ld = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) =>
    JSON.parse(m[1]),
  );
  pages.set(url, {
    html,
    lang: html.match(/<html\b[^>]*\slang="([^"]+)"/)?.[1],
    noindex: /<meta name="robots" content="[^"]*noindex/.test(html),
    canonical: attr(links.find((l) => attr(l, "rel") === "canonical") ?? "", "href"),
    alternates,
    feeds: links.filter((l) => attr(l, "type") === "application/rss+xml").map((l) => attr(l, "href")),
    graph: ld.flatMap((d) => d["@graph"] ?? [d]),
  });
}

const types = (graph) => new Set(graph.map((n) => n["@type"]));
const metaOf = (html, key) =>
  html.match(new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)"`))?.[1];
const TOPIC_IDS = new Set(TOPICS.map((x) => x.id));
const isPost = (url) => {
  const slug = url.match(/^\/writing\/([^/]+)\/$/)?.[1];
  return Boolean(slug) && !TOPIC_IDS.has(slug);
};
const HIDDEN_BADGES = [t["article.draft"], t["article.scheduled"]];
const seenTitle = new Map();
const seenDesc = new Map();

const checkedFeeds = new Set();
for (const [url, p] of pages) {
  const h1s = (p.html.match(/<h1\b/g) ?? []).length;
  if (h1s !== 1) r.fail(url, `${h1s} <h1> elements (expected 1)`);
  if (p.lang !== "en") r.fail(url, `<html lang="${p.lang}"> (expected en)`);
  if (!/<title>[^<]+<\/title>/.test(p.html)) r.fail(url, "missing <title>");
  const desc = p.html.match(/<meta name="description" content="([^"]*)"/)?.[1] ?? "";
  if (desc.length < 20) r.fail(url, "meta description missing or shorter than 20 chars");
  if (!/<main\b/.test(p.html)) r.fail(url, "no <main> landmark");
  if (Object.keys(p.alternates).length)
    r.fail(url, `hreflang alternates on an English-only site: ${Object.keys(p.alternates).join(", ")}`);

  if (!p.noindex) {
    if (p.canonical !== `${SITE}${url}`)
      r.fail(url, `canonical ${p.canonical} does not point at the page itself`);
  }

  // Meta tags (R6); 404.html is an error document, not a page.
  if (!url.endsWith(".html")) {
    const title = p.html.match(/<title>([^<]*)<\/title>/)?.[1] ?? "";
    if (desc.length > 160) r.fail(url, `meta description has ${desc.length} characters (max 160)`);
    if (!p.noindex) {
      const tk = title;
      const dk = desc;
      if (seenTitle.has(tk)) r.fail(url, `<title> also used by ${seenTitle.get(tk)}`);
      if (seenDesc.has(dk)) r.fail(url, `meta description also used by ${seenDesc.get(dk)}`);
      seenTitle.set(tk, url);
      seenDesc.set(dk, url);
      if (metaOf(p.html, "og:url") !== p.canonical) r.fail(url, "og:url ≠ canonical");
    }
    for (const key of [
      "og:title",
      "og:description",
      "og:image",
      "og:image:alt",
      "og:locale",
      "twitter:card",
      "author",
    ]) {
      if (!metaOf(p.html, key)) r.fail(url, `missing <meta> ${key}`);
    }
    const image = metaOf(p.html, "og:image") ?? "";
    if (!image.startsWith(`${SITE}/`)) r.fail(url, `og:image is not an absolute URL of this site: ${image}`);
    else if (!existsSync(join(dist, image.slice(SITE.length))))
      r.fail(url, `og:image ${image} is not in the build`);
    if (metaOf(p.html, "twitter:image") !== image) r.fail(url, "twitter:image ≠ og:image");
    const ogType = metaOf(p.html, "og:type");
    if (isPost(url)) {
      if (ogType !== "article") r.fail(url, `og:type ${ogType} on a post (expected article)`);
      for (const key of ["article:published_time", "article:modified_time", "article:section"])
        if (!metaOf(p.html, key)) r.fail(url, `post without ${key}`);
    } else if (ogType !== "website") r.fail(url, `og:type ${ogType} (expected website)`);
  }
  // noindex only where intended: 404 pages, draft and scheduled articles,
  // draft project texts (test builds only; production builds have none).
  if (
    p.noindex &&
    !/\b404\b/.test(url) &&
    !HIDDEN_BADGES.some((b) => p.html.includes(`<span class="badge">${b}</span>`)) &&
    !/^\/work\/[^/]+\/$/.test(url)
  )
    r.fail(url, "noindex on a page that is neither a 404 nor a draft or scheduled post");

  const ty = types(p.graph);
  if (!ty.has("Person") || !ty.has("WebSite")) r.fail(url, "JSON-LD lacks Person or WebSite");
  if (isPost(url) && !ty.has("BlogPosting")) r.fail(url, "article without BlogPosting JSON-LD");
  if (/^\/work\/[^/]+\/$/.test(url) && !ty.has("SoftwareSourceCode") && !ty.has("CreativeWork")) {
    r.fail(url, "project page without SoftwareSourceCode/CreativeWork JSON-LD");
  }

  for (const feed of p.feeds) {
    if (!existsSync(join(dist, feed))) r.fail(url, `autodiscovered feed missing: ${feed}`);
    else if (!checkedFeeds.has(feed)) {
      checkedFeeds.add(feed);
      const xml = read(join(dist, feed));
      const items = (xml.match(/<item>/g) ?? []).length;
      const full = (xml.match(/<content:encoded>/g) ?? []).length;
      if (full !== items) r.fail(feed, `${items} items but ${full} with full text (content:encoded)`);
    }
  }
}

// sameAs (JSON-LD) must equal the rel="me" links on /contact/ (brief §3.6).
const contact = pages.get("/contact/");
if (!contact) r.fail("/contact/", "page missing");
else {
  // A set: the same profile may be linked more than once (list + footer).
  const relMe = [
    ...new Set(
      [...contact.html.matchAll(/<a\b[^>]*>/g)]
        .map((m) => m[0])
        .filter((a) => /\srel="[^"]*\bme\b/.test(a))
        .map((a) => attr(a, "href")),
    ),
  ].sort();
  const person = contact.graph.find((n) => n["@type"] === "Person");
  const sameAs = [...(person?.sameAs ?? [])].sort();
  if (JSON.stringify(relMe) !== JSON.stringify(sameAs))
    r.fail("/contact/", `rel="me" ${JSON.stringify(relMe)} != JSON-LD sameAs ${JSON.stringify(sameAs)}`);
}

// Sitemap: exactly the indexable HTML pages (404 pages and noindex excluded).
const sitemapPath = join(dist, "sitemap.xml");
if (existsSync(sitemapPath)) {
  const locs = new Set(
    [...read(sitemapPath).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].slice(SITE.length)),
  );
  for (const [url, p] of pages) {
    if (url.endsWith(".html")) continue; // 404.html
    if (p.noindex && locs.has(url)) r.fail("/sitemap.xml", `lists noindex page ${url}`);
    if (!p.noindex && !locs.has(url)) r.fail("/sitemap.xml", `misses indexable page ${url}`);
  }
}
const robots = existsSync(join(dist, "robots.txt")) ? read(join(dist, "robots.txt")) : "";
if (!robots.includes(`Sitemap: ${SITE}/sitemap.xml`)) r.fail("/robots.txt", "no Sitemap line");
if (!existsSync(join(dist, "llms.txt"))) r.fail("/llms.txt", "missing");

r.done(`${pages.size} pages: one h1, lang en, canonical, meta tags, JSON-LD, sitemap coverage`);
