// HTTP-level checks against tools/serve.mjs (no browser needed):
//   - every page of the sitemap, the feeds, robots.txt, llms.txt, the
//     search index, ledger.json and /data/github.json answer 200
//   - "/" answers 200 directly, whatever Accept-Language says (no language
//     door since R7-D2)
//   - every redirect of the table: 301, Location, target answers 200
//     (glob sources are tested with a made-up path below them)
//   - unknown paths: 404 with the "Ciphertext not found." page, no-store
//   - security headers from deploy/site-config.json on pages, 404s and the
//     GitHub data; that path gets its own short Cache-Control
//
//   node tools/check-http.mjs [dist]
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { reporter } from "./lib.mjs";
import { startServer } from "./serve.mjs";

const dist = process.argv[2] ?? "dist";
const r = reporter("HTTP (local server)");
const config = JSON.parse(readFileSync(new URL("../deploy/site-config.json", import.meta.url), "utf8"));
const server = await startServer(dist, 0);
const origin = `http://127.0.0.1:${server.address().port}`;
const get = (path, init) => fetch(origin + path, { redirect: "manual", ...init });

let checks = 0;
const sitemap = await (await get("/sitemap.xml")).text();
const pages = [...sitemap.matchAll(/<loc>https:\/\/timurmanjosov\.com([^<]+)<\/loc>/g)].map((m) => m[1]);
if (pages.length < 10) r.fail("/sitemap.xml", `only ${pages.length} URLs`);

for (const path of [
  ...pages,
  "/robots.txt",
  "/llms.txt",
  "/llms-full.txt",
  "/feed.xml",
  "/writing/mathematics/feed.xml",
  "/search-index.json",
  "/ledger.json",
  config.githubData.path,
]) {
  const res = await get(path);
  checks++;
  if (res.status !== 200) r.fail(path, `HTTP ${res.status}`);
}

for (const al of [undefined, "de-DE,de;q=0.9", "en-US", "fr"]) {
  const res = await get("/", al ? { headers: { "Accept-Language": al } } : {});
  checks++;
  if (res.status !== 200) r.fail(`/ [Accept-Language: ${al ?? "-"}]`, `HTTP ${res.status}, expected 200`);
}

// /imprint/ exists only in builds with the private file (check:legacy-urls
// tests the redirects against such a build); the public build skips it.
const hasImprint = existsSync(join(dist, "imprint/index.html"));
for (const rd of config.redirects) {
  if (rd.to === "/imprint/" && !hasImprint) continue;
  const from = rd.from.endsWith("*") ? `${rd.from.slice(0, -1)}some-old-tag/` : rd.from;
  const res = await get(from);
  checks++;
  if (res.status !== 301 || res.headers.get("location") !== rd.to) {
    r.fail(from, `expected 301 → ${rd.to}, got ${res.status} → ${res.headers.get("location")}`);
  } else if ((await get(rd.to.replace(/#.*$/, ""))).status !== 200) {
    r.fail(from, `target ${rd.to} is not 200`);
  }
}

for (const path of ["/does-not-exist/", "/writing/does-not-exist/", "/de/does-not-exist"]) {
  const res = await get(path);
  const body = await res.text();
  checks++;
  if (res.status !== 404) r.fail(path, `HTTP ${res.status}, expected 404`);
  if (!body.includes("Ciphertext not found.")) r.fail(path, "404 body lacks the 404 page");
  if (res.headers.get("cache-control") !== "no-store") r.fail(path, "404 is cacheable");
}

for (const path of ["/", "/does-not-exist/", config.githubData.path]) {
  const res = await get(path);
  for (const [name, value] of Object.entries(config.headers)) {
    if (name === "Strict-Transport-Security") continue; // https only
    checks++;
    if (res.headers.get(name) !== value) r.fail(path, `header ${name} missing or different`);
  }
}
const data = await get(config.githubData.path);
checks++;
if (data.headers.get("cache-control") !== config.githubData.cacheControl)
  r.fail(config.githubData.path, `Cache-Control ${data.headers.get("cache-control")}`);

server.close();
r.done(
  `${checks} checks: ${pages.length} pages and the data files 200, "/" without language door, ${config.redirects.length} redirects (301 → 200), 404s, headers`,
);
