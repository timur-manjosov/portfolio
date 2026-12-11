// The Gold-Bug Studio (tools/studio/): security and function, against a
// throw-away copy of src/content/ (never the real files).
//
//   node tools/check-studio.mjs [--chromium <path>]
//
// Security: binds 127.0.0.1 only; no session → 403; wrong start token →
// 403; wrong Host (DNS rebinding) → 421; cross-origin or Origin-less writes
// → 403; cross-site fetch metadata → 403; missing or wrong CSRF header →
// 403; path tricks in collection and slug (../, /, upper case, .md, other
// pages) → 400/403; symlinked files refused; bodies over the limit → 413;
// uploads: SVG, HTML, a PNG name on SVG bytes, empty alt text, alt text that
// breaks Markdown, an existing name → refused; publish without a target →
// 409, the target never comes from the request; strict headers everywhere.
// Function: list, read, save (with `updated` for pages/projects, 422 and an
// unchanged file on schema errors), new post/project (reserved slug and
// collision refused), image upload (PNG, JPEG, WebP), commit (only
// src/content and timestamps), publish dry run and publish (argument list
// of tools/publish.mjs checked with a stub, one job at a time). Finally the
// page itself in Chromium: loads under its CSP, opens a post, saves.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { reporter } from "./lib.mjs";
import { imageType, startStudio } from "./studio/server.mjs";
import { desktopEntry } from "./studio-desktop.mjs";

const { values } = parseArgs({ options: { chromium: { type: "string" } }, strict: true });
const r = reporter("studio");
let cases = 0;
const ROOT = resolve(".cache/studio/root");
rmSync(resolve(".cache/studio"), { recursive: true, force: true });
mkdirSync(join(ROOT, "tools"), { recursive: true });
cpSync("src/content", join(ROOT, "src/content"), { recursive: true });
// Stub publish: prints its arguments, takes a moment (so "one job at a time" can be seen).
writeFileSync(
  join(ROOT, "tools/publish.mjs"),
  'console.log("ARGS " + JSON.stringify(process.argv.slice(2))); setTimeout(() => process.exit(0), 600);\n',
);
const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8" });
git("init", "-q", "-b", "main");
git("config", "user.email", "studio-test@example.invalid");
git("config", "user.name", "Studio Test");
git("add", "-A");
git("commit", "-q", "-m", "base");

function http(port, method, path, { headers = {}, body } = {}) {
  return new Promise((done, fail) => {
    const req = request(
      { host: "127.0.0.1", port, method, path, headers: { host: `127.0.0.1:${port}`, ...headers } },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let json = null;
          try {
            json = JSON.parse(text);
          } catch {}
          done({ status: res.statusCode, headers: res.headers, text, json });
        });
      },
    );
    req.on("error", (e) =>
      e.code === "EPIPE" || e.code === "ECONNRESET" ? done({ status: 413, headers: {}, text: "" }) : fail(e),
    );
    if (body !== undefined) req.write(body);
    req.end();
  });
}

const expect = (label, cond, detail = "") => {
  cases++;
  if (!cond) r.fail(label, detail);
};

const noTarget = await startStudio({ root: ROOT, today: () => "2026-12-11" });
const studio = await startStudio({ root: ROOT, publishTarget: "test-alias", today: () => "2026-12-11" });
const { port } = studio;
expect("bind", studio.server.address().address === "127.0.0.1", studio.server.address().address);

// ---- session ----------------------------------------------------------------------
expect("no session", (await http(port, "GET", "/")).status === 403);
expect("wrong token", (await http(port, "GET", "/?token=nope")).status === 403);
const start = await http(port, "GET", `/?token=${studio.token}`);
const cookie = (start.headers["set-cookie"]?.[0] ?? "").split(";")[0];
expect(
  "token → cookie",
  start.status === 303 &&
    /HttpOnly/.test(start.headers["set-cookie"]?.[0] ?? "") &&
    /SameSite=Strict/.test(start.headers["set-cookie"]?.[0] ?? ""),
);
expect("token not in the next URL", start.headers.location === "/");
const page = await http(port, "GET", "/", { headers: { cookie } });
const csrf = page.text.match(/name="studio-token" content="([0-9a-f]{64})"/)?.[1] ?? "";
expect("page with session", page.status === 200 && csrf.length === 64);
const csp = page.headers["content-security-policy"] ?? "";
expect(
  "CSP",
  csp.includes("default-src 'none'") && csp.includes("script-src 'self'") && !csp.includes("unsafe"),
  csp,
);
for (const h of ["x-content-type-options", "referrer-policy", "x-frame-options", "cache-control"])
  expect(`header ${h}`, Boolean(page.headers[h]));
expect(
  "other studio's cookie",
  (await http(noTarget.port, "GET", "/", { headers: { cookie } })).status === 403,
);

const ORIGIN = `http://127.0.0.1:${port}`;
const auth = (extra = {}) => ({ cookie, "x-studio-token": csrf, ...extra });
const write = (extra = {}) => auth({ origin: ORIGIN, "content-type": "application/json", ...extra });
const call = (method, path, body, headers) =>
  http(port, method, path, {
    headers: headers ?? (method === "GET" ? auth() : write()),
    body:
      body === undefined
        ? undefined
        : typeof body === "string" || Buffer.isBuffer(body)
          ? body
          : JSON.stringify(body),
  });

// ---- request checks ----------------------------------------------------------------
expect(
  "wrong host",
  (await http(port, "GET", "/api/list", { headers: { ...auth(), host: "evil.example" } })).status === 421,
);
expect(
  "localhost host",
  (await http(port, "GET", "/api/list", { headers: { ...auth(), host: `localhost:${port}` } })).status ===
    421,
);
expect("no CSRF header", (await http(port, "GET", "/api/list", { headers: { cookie } })).status === 403);
expect(
  "wrong CSRF header",
  (await http(port, "GET", "/api/list", { headers: { cookie, "x-studio-token": "0".repeat(64) } })).status ===
    403,
);
const post = (await call("GET", "/api/list")).json?.posts?.[0];
expect("list", Boolean(post?.slug));
const putBody = { collection: "blog", slug: post.slug, text: "x" };
expect(
  "write without Origin",
  (await call("PUT", "/api/file", putBody, auth({ "content-type": "application/json" }))).status === 403,
);
expect(
  "write from another origin",
  (await call("PUT", "/api/file", putBody, write({ origin: "http://evil.example" }))).status === 403,
);
expect(
  "cross-site fetch",
  (await call("PUT", "/api/file", putBody, write({ "sec-fetch-site": "cross-site" }))).status === 403,
);
expect(
  "JSON over the limit",
  (await call("PUT", "/api/file", `{"text":"${"x".repeat(1024 * 1024 + 10)}"}`)).status === 413,
);

// ---- paths ----------------------------------------------------------------------------
for (const [collection, slug] of [
  ["blog", "../projects/aura"],
  ["blog", "a/b"],
  ["blog", "Upper"],
  ["blog", `${post.slug}.md`],
  ["../src", "x"],
  ["__proto__", "x"],
  ["pages", "privacy"],
  ["pages", "about"],
]) {
  const res = await call("GET", `/api/file?${new URLSearchParams({ collection, slug })}`);
  expect(`path ${collection}/${slug}`, res.status === 400 || res.status === 403, String(res.status));
}
symlinkSync("/etc/hostname", join(ROOT, "src/content/blog/linked.md"));
expect("symlink", (await call("GET", "/api/file?collection=blog&slug=linked")).status === 403);
rmSync(join(ROOT, "src/content/blog/linked.md"));

// ---- read and save --------------------------------------------------------------------
const file = join(ROOT, "src/content/blog", `${post.slug}.md`);
const original = readFileSync(file, "utf8");
const read = await call("GET", `/api/file?collection=blog&slug=${post.slug}`);
expect("read", read.json?.text === original);
const broken = original.replace(/^title:.*$/m, "title: 42\nunknown_field: x");
const bad = await call("PUT", "/api/file", { collection: "blog", slug: post.slug, text: broken });
expect("schema error → 422", bad.status === 422 && bad.json?.problems?.length > 0, JSON.stringify(bad.json));
expect("schema error leaves the file", readFileSync(file, "utf8") === original);
const changed = original.replace(/\n$/, "\n\nAn added line.\n");
const ok = await call("PUT", "/api/file", {
  collection: "blog",
  slug: post.slug,
  text: changed.replace(/\n/g, "\r\n"),
});
expect("save", ok.status === 200 && readFileSync(file, "utf8") === changed, JSON.stringify(ok.json));
expect(
  "post keeps its date",
  !/^updated: 2026-12-11/m.test(readFileSync(file, "utf8")) || /^updated: 2026-12-11/m.test(original),
);
const now = join(ROOT, "src/content/pages/now.md");
const nowText = readFileSync(now, "utf8").replace(/\n$/, "\n\nMore.\n");
const nowSave = await call("PUT", "/api/file", { collection: "pages", slug: "now", text: nowText });
expect(
  "now gets updated",
  nowSave.status === 200 && /^updated: 2026-12-11$/m.test(readFileSync(now, "utf8")),
);
expect(
  "save of a missing file",
  (await call("PUT", "/api/file", { collection: "blog", slug: "does-not-exist", text: original })).status ===
    404,
);

// ---- new ---------------------------------------------------------------------------------
const created = await call("POST", "/api/new", {
  type: "post",
  title: "Studio test post",
  topic: "cryptography",
});
const newFile = join(ROOT, "src/content/blog/studio-test-post.md");
expect(
  "new post",
  created.status === 201 && existsSync(newFile) && /^draft: true$/m.test(readFileSync(newFile, "utf8")),
  JSON.stringify(created.json),
);
expect(
  "collision",
  (await call("POST", "/api/new", { type: "post", title: "Studio test post" })).status === 422,
);
expect(
  "reserved slug",
  (await call("POST", "/api/new", { type: "post", title: "Cryptography" })).status === 422,
);
expect(
  "bad slug",
  (await call("POST", "/api/new", { type: "post", title: "x", slug: "../../evil" })).status === 422,
);
const project = await call("POST", "/api/new", {
  type: "project",
  title: "Studio test project",
  repo: "timur-manjosov/example",
});
expect(
  "new project",
  project.status === 201 && existsSync(join(ROOT, "src/content/projects/studio-test-project.md")),
);
expect(
  "project needs owner/name",
  (await call("POST", "/api/new", { type: "project", title: "No repo", repo: "nope" })).status === 422,
);

// ---- images ----------------------------------------------------------------------------------
const PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a3b3d06b0000000049454e44ae426082",
  "hex",
);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBPVP8 ")]);
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>');
const upload = (bytes, q, type = "application/octet-stream") =>
  call(
    "POST",
    `/api/image?${new URLSearchParams({ slug: "studio-test-post", ...q })}`,
    bytes,
    write({ "content-type": type }),
  );
const png = await upload(PNG, { name: "Figure 1", alt: "A one-pixel test image" });
expect(
  "PNG",
  png.status === 201 && png.json?.markdown === "![A one-pixel test image](./studio-test-post/figure-1.png)",
  JSON.stringify(png.json),
);
expect("PNG on disk", existsSync(join(ROOT, "src/content/blog/studio-test-post/figure-1.png")));
expect("JPEG", (await upload(JPEG, { name: "photo", alt: "A photo" })).json?.markdown?.endsWith(".jpg)"));
expect("WebP", (await upload(WEBP, { name: "pic", alt: "A picture" })).json?.markdown?.endsWith(".webp)"));
expect("existing name", (await upload(PNG, { name: "figure-1", alt: "Again" })).status === 409);
expect("SVG", (await upload(SVG, { name: "vector", alt: "A vector" })).status === 415);
expect("SVG named .png", (await upload(SVG, { name: "vector.png", alt: "A vector" })).status === 415);
expect(
  "HTML",
  (await upload(Buffer.from("<!doctype html><script>alert(1)</script>"), { name: "page", alt: "x" }))
    .status === 415,
);
expect("no alt", (await upload(PNG, { name: "noalt", alt: "  " })).status === 422);
expect(
  "alt breaks Markdown",
  (await upload(PNG, { name: "inject", alt: "x](javascript:alert(1)) [" })).status === 422,
);
expect(
  "image for a missing post",
  (
    await call(
      "POST",
      `/api/image?slug=nope&alt=x&name=y`,
      PNG,
      write({ "content-type": "application/octet-stream" }),
    )
  ).status === 404,
);
expect(
  "image slug traversal",
  (
    await call(
      "POST",
      `/api/image?slug=..%2Fprojects&alt=x&name=y`,
      PNG,
      write({ "content-type": "application/octet-stream" }),
    )
  ).status === 400,
);
expect("image as JSON", (await upload(PNG, { name: "z", alt: "z" }, "image/svg+xml")).status === 415);
expect(
  "image over the limit",
  (await upload(Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]), { name: "big", alt: "Big" })).status ===
    413,
);
expect(
  "imageType unit",
  imageType(PNG) === "png" && imageType(SVG) === null && imageType(Buffer.alloc(0)) === null,
);

// ---- jobs: commit, publish --------------------------------------------------------------------
const waitJob = async () => {
  for (let i = 0; i < 100; i++) {
    const j = (await call("GET", "/api/job")).json;
    if (!j.running) return j;
    await new Promise((d) => setTimeout(d, 100));
  }
  return { running: true };
};
writeFileSync(join(ROOT, "outside.txt"), "not content\n");
expect("commit message required", (await call("POST", "/api/commit", { message: "" })).status === 422);
expect("commit message one line", (await call("POST", "/api/commit", { message: "a\nb" })).status === 422);
expect("commit", (await call("POST", "/api/commit", { message: "studio test" })).status === 202);
const commitJob = await waitJob();
expect("commit ran", commitJob.code === 0, commitJob.log);
const committed = git("show", "--name-only", "--format=%s", "HEAD");
expect("commit subject", committed.startsWith("content: studio test"), committed);
expect(
  "commit only content",
  !committed.includes("outside.txt") && committed.includes("src/content/blog/studio-test-post.md"),
  committed,
);
expect("publish needs a mode", (await call("POST", "/api/publish", {})).status === 400);
expect(
  "target not from the request",
  (await call("POST", "/api/publish", { mode: "dry-run", target: "-oProxyCommand=x" })).status === 202,
);
const second = await call("POST", "/api/publish", { mode: "publish" });
expect("one job at a time", second.status === 409, String(second.status));
const dry = await waitJob();
const args = JSON.parse(dry.log?.match(/ARGS (.*)/)?.[1] ?? "null");
expect(
  "dry run arguments",
  JSON.stringify(args) === JSON.stringify(["--target", "test-alias", "--dry-run"]),
  dry.log,
);
await call("POST", "/api/publish", { mode: "publish" });
const pub = await waitJob();
expect("publish arguments", pub.log?.includes('ARGS ["--target","test-alias","--yes"]'), pub.log);
const offCookie = (await http(noTarget.port, "GET", `/?token=${noTarget.token}`)).headers[
  "set-cookie"
][0].split(";")[0];
const offCsrf = (await http(noTarget.port, "GET", "/", { headers: { cookie: offCookie } })).text.match(
  /content="([0-9a-f]{64})"/,
)[1];
const off = await http(noTarget.port, "POST", "/api/publish", {
  headers: {
    cookie: offCookie,
    "x-studio-token": offCsrf,
    origin: `http://127.0.0.1:${noTarget.port}`,
    "content-type": "application/json",
  },
  body: JSON.stringify({ mode: "dry-run" }),
});
expect("publish without a target", off.status === 409);
let threw = false;
try {
  await startStudio({ root: ROOT, publishTarget: "-oProxyCommand=evil" });
} catch {
  threw = true;
}
expect("bad target refused at start", threw);

// ---- desktop entry ---------------------------------------------------------------------------
const entry = desktopEntry("/srv/example.invalid/My Repo");
expect(
  "desktop entry",
  entry.includes("Path=/srv/example.invalid/My Repo\n") && entry.includes("Exec=npm run studio\n"),
);
let rejected = false;
try {
  desktopEntry("/tmp/x\nExec=evil");
} catch {
  rejected = true;
}
expect("desktop entry refuses control characters", rejected);

// ---- the page in a browser -------------------------------------------------------------------
let browserNote = "browser part skipped (playwright not available)";
try {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch(values.chromium ? { executablePath: values.chromium } : {});
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  const errors = [];
  p.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(studio.url);
  await p.waitForSelector("#list-posts button");
  expect("browser: token gone from the address", !p.url().includes("token"));
  await p.click(`#list-posts button[data-slug="studio-test-post"]`);
  await p.waitForFunction(() => document.querySelector("#text")?.value.includes("draft: true"));
  await p.fill(
    "#text",
    (await p.inputValue("#text")).replace("Introduction.", "Introduction, edited in the browser."),
  );
  await p.click("#editor button[type=submit]");
  await p.waitForSelector("#save-state.ok");
  expect("browser: saved", readFileSync(newFile, "utf8").includes("edited in the browser"));
  expect("browser: no errors", errors.length === 0, errors.join("; "));
  await browser.close();
  browserNote = "page in Chromium: loads under its CSP, edits and saves";
} catch (error) {
  if (values.chromium) r.fail("browser", error.message);
  browserNote = `browser part skipped: ${error.message.split("\n")[0].slice(0, 120)} (npm run check:studio:system runs it with /usr/bin/chromium)`;
}

await studio.close();
await noTarget.close();
r.done(
  `${cases} cases (session, host/origin/CSRF, paths, schema, new, images, commit, publish); ${browserNote}`,
);
