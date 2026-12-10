// Every URL of the site before the Gold-Bug relaunch keeps working
// (brief §2): each URL in tests/fixtures/legacy-urls.txt (the old sitemap,
// feeds, Markdown twins, imprint, root) and each old redirect source in
// tests/fixtures/legacy-redirects.txt answers either 200, or exactly one 301
// whose target answers 200 (no chains, no 302, no other host). A target with
// a fragment (/about/#now) must have that id on its page.
//
// Tested against tools/serve.mjs (the production headers and redirects of
// deploy/site-config.json) on a build with the example private file, so the
// imprint and security.txt exist as they do live.
//
//   node tools/check-legacy-urls.mjs
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { reporter } from "./lib.mjs";
import { startServer } from "./serve.mjs";

const r = reporter("legacy URLs (200 or one 301 to a 200)");
const OUT = ".cache/legacy-urls";
const b = spawnSync("node", ["tools/build.mjs", "--private", "site.private.example.yaml", "--out-dir", OUT], {
  encoding: "utf8",
});
if (b.status !== 0) {
  r.fail("build", `${b.stdout}\n${b.stderr}`.slice(-800));
  r.done("");
}

const list = (file) =>
  readFileSync(file, "utf8")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));
const urls = [
  ...new Set([...list("tests/fixtures/legacy-urls.txt"), ...list("tests/fixtures/legacy-redirects.txt")]),
];
if (urls.length < 150) r.fail("fixtures", `only ${urls.length} legacy URLs (expected the full list)`);

const server = await startServer(OUT, 0);
const origin = `http://127.0.0.1:${server.address().port}`;
const get = (path) => fetch(origin + path, { redirect: "manual" });

let direct = 0;
let moved = 0;
for (const url of urls) {
  // Old glob sources ("/de/blog/tags/*") are probed with a made-up name below them.
  const path = url.endsWith("*") ? `${url.slice(0, -1)}some-old-tag/` : url;
  const res = await get(path);
  await res.arrayBuffer();
  if (res.status === 200) {
    direct++;
    continue;
  }
  if (res.status !== 301) {
    r.fail(path, `HTTP ${res.status} (expected 200 or 301)`);
    continue;
  }
  const location = res.headers.get("location") ?? "";
  if (!location.startsWith("/") || location.startsWith("//")) {
    r.fail(path, `301 to "${location}", not a path of this site`);
    continue;
  }
  const [target, fragment] = location.split("#");
  const next = await get(target);
  const body = await next.text();
  if (next.status !== 200) {
    r.fail(path, `301 → ${location} answers ${next.status} (one 301 to a 200 required)`);
    continue;
  }
  if (fragment && !body.includes(`id="${fragment}"`))
    r.fail(path, `301 → ${location}: no element with id="${fragment}" on ${target}`);
  moved++;
}
server.close();

r.done(`${urls.length} legacy URLs: ${direct} answer 200, ${moved} one 301 to a 200`);
