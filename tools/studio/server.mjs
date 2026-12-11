// The Gold-Bug Studio server (R7 §8): a local writing app for this site.
// Started by tools/studio.mjs (npm run studio); tested by
// tools/check-studio.mjs. Node built-ins only.
//
// What it can do, and nothing else:
//   - list and edit posts (src/content/blog), projects (src/content/projects)
//     and the now page (src/content/pages/now.md); every save is validated
//     with the schemas Astro uses, an invalid file is not written
//   - create a post or project (draft: true), with the scaffold of new:post
//   - add an image to a post: PNG, JPEG, WebP or AVIF by magic bytes, at most
//     5 MB, never SVG, alt text required; it returns the Markdown line
//   - commit the content (git add/commit of src/content and timestamps only)
//   - run tools/publish.mjs (dry run, or publish with --yes) and show its log
//
// Security (a local server still faces every web page open in the browser):
//   - listens on 127.0.0.1 only, random port
//   - session: the start URL carries a random token; it is exchanged for an
//     HttpOnly SameSite=Strict cookie, and every API call also needs the
//     per-session CSRF token from the page (header X-Studio-Token)
//   - Host must be exactly 127.0.0.1:<port> (DNS rebinding); state-changing
//     requests need Origin http://127.0.0.1:<port>
//   - slugs [a-z0-9-] only, collections from a fixed list, every path
//     resolved and checked to stay inside src/content/, symlinks refused
//   - request bodies are size-capped; uploads are checked by content
//   - child processes get argument lists, never a shell; the SSH target
//     comes from private/studio.env, never from a request
//   - strict CSP on every response, no third-party anything
import { spawn } from "node:child_process";
import { randomBytes, timingSafeEqual } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { join, resolve, sep } from "node:path";
import { parse as parseYaml } from "yaml";
import { SLUG_RE, TOPIC_IDS } from "../../src/lib/content-schemas.ts";
import { berlinDay } from "../../src/lib/schedule.ts";
import { scaffold, slugify, touchUpdated, writeNew } from "../content-lib.mjs";
import { splitFrontmatter, validateText } from "../content-validate.mjs";

export const MAX_JSON = 1024 * 1024;
export const MAX_IMAGE = 5 * 1024 * 1024;
const MAX_LOG = 1024 * 1024;
export const TARGET_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$/;
const COLLECTIONS = { blog: "posts", projects: "projects", pages: "pages" };
/** Pages the studio edits (brief: now only; the rest is legal or rarely changed text). */
const PAGES = ["now"];
const UI = resolve(import.meta.dirname, "ui");
const FAVICON = resolve(import.meta.dirname, "../../public/favicon.svg");
const UI_FILES = { "/studio.js": "text/javascript", "/studio.css": "text/css" };

const SECURITY_HEADERS = {
  "Content-Security-Policy":
    "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; " +
    "form-action 'none'; frame-ancestors 'none'; base-uri 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Cache-Control": "no-store",
};

/** Image type by its first bytes; null for anything else (SVG and HTML included). */
export function imageType(buf) {
  if (
    buf.length >= 8 &&
    buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  )
    return "png";
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpg";
  if (buf.length >= 12 && buf.toString("latin1", 0, 4) === "RIFF" && buf.toString("latin1", 8, 12) === "WEBP")
    return "webp";
  if (
    buf.length >= 12 &&
    buf.toString("latin1", 4, 8) === "ftyp" &&
    /^avi[fs]$/.test(buf.toString("latin1", 8, 12))
  )
    return "avif";
  return null;
}

const same = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/**
 * @param {{ root: string, port?: number, token?: string, publishTarget?: string | null,
 *           previewUrl?: string | null, today?: () => string }} options
 */
export function startStudio(options) {
  const root = realpathSync(resolve(options.root));
  const contentRoot = join(root, "src", "content");
  const token = options.token ?? randomBytes(32).toString("hex");
  const session = randomBytes(32).toString("hex");
  const csrf = randomBytes(32).toString("hex");
  const today = options.today ?? (() => berlinDay(new Date()));
  const target = options.publishTarget ?? null;
  if (target !== null && !TARGET_RE.test(target))
    throw new Error(`PUBLISH_SSH_TARGET "${target}" is not an SSH alias`);
  let port = 0;
  let job = null; // { kind, running, code, log }

  /** The file of a collection entry, checked to stay inside src/content/. */
  function entryPath(collection, slug) {
    if (!Object.hasOwn(COLLECTIONS, collection)) throw new HttpError(400, "unknown collection");
    if (typeof slug !== "string" || !SLUG_RE.test(slug) || slug.length > 100)
      throw new HttpError(400, "bad slug");
    if (collection === "pages" && !PAGES.includes(slug))
      throw new HttpError(403, "this page is not edited here");
    const file = resolve(contentRoot, collection, `${slug}.md`);
    if (!file.startsWith(contentRoot + sep)) throw new HttpError(400, "path outside src/content");
    if (existsSync(file)) {
      if (lstatSync(file).isSymbolicLink()) throw new HttpError(403, "symlinks are not edited");
      if (!realpathSync(file).startsWith(contentRoot + sep))
        throw new HttpError(403, "path outside src/content");
    }
    return file;
  }

  function list() {
    const out = {};
    for (const [collection, label] of Object.entries(COLLECTIONS)) {
      const dir = join(contentRoot, collection);
      out[label] = existsSync(dir)
        ? readdirSync(dir)
            .filter((f) => f.endsWith(".md") && SLUG_RE.test(f.slice(0, -3)))
            .map((f) => f.slice(0, -3))
            .filter((slug) => collection !== "pages" || PAGES.includes(slug))
            .map((slug) => {
              let data = {};
              try {
                data = parseYaml(splitFrontmatter(readFileSync(join(dir, `${slug}.md`), "utf8")).yaml) ?? {};
              } catch {
                // an unparsable file still shows up, so it can be fixed
              }
              return {
                collection,
                slug,
                title: typeof data.title === "string" ? data.title : slug,
                date: String(data.date ?? data.updated ?? ""),
                draft: data.draft === true,
                status: typeof data.status === "string" ? data.status : null,
              };
            })
            .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.slug < b.slug ? -1 : 1))
        : [];
    }
    return out;
  }

  function save(collection, slug, text) {
    if (typeof text !== "string") throw new HttpError(400, "text missing");
    const file = entryPath(collection, slug);
    if (!existsSync(file)) throw new HttpError(404, "no such file (create it first)");
    const before = readFileSync(file, "utf8");
    const after = touchUpdated(collection, before, text.replace(/\r\n/g, "\n"), today());
    const problems = validateText(collection, slug, after);
    if (problems.length) return { status: 422, body: { ok: false, problems } };
    const temp = `${file}.studio-${randomBytes(4).toString("hex")}`;
    writeFileSync(temp, after, { flag: "wx" });
    renameSync(temp, file);
    return { status: 200, body: { ok: true, text: after } };
  }

  function addImage(query, bytes) {
    const slug = query.get("slug") ?? "";
    entryPath("blog", slug);
    if (!existsSync(join(contentRoot, "blog", `${slug}.md`))) throw new HttpError(404, "no such post");
    const alt = (query.get("alt") ?? "").trim();
    if (!alt) throw new HttpError(422, "alt text is required");
    if (alt.length > 250 || /[\n\r\][\\]/.test(alt))
      throw new HttpError(422, "alt text: one line, at most 250 characters, no [ ] or \\");
    const name = slugify(query.get("name") ?? "").slice(0, 60);
    if (!name || !SLUG_RE.test(name)) throw new HttpError(422, "bad file name");
    const type = imageType(bytes);
    if (!type) throw new HttpError(415, "only PNG, JPEG, WebP or AVIF (checked by content; never SVG)");
    const dir = resolve(contentRoot, "blog", slug);
    if (!dir.startsWith(contentRoot + sep)) throw new HttpError(400, "path outside src/content");
    if (existsSync(dir) && lstatSync(dir).isSymbolicLink())
      throw new HttpError(403, "symlinks are not edited");
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `${name}.${type}`);
    if (existsSync(file)) throw new HttpError(409, `${slug}/${name}.${type} exists; choose another name`);
    writeFileSync(file, bytes, { flag: "wx" });
    return {
      markdown: `![${alt}](./${slug}/${name}.${type})`,
      file: `src/content/blog/${slug}/${name}.${type}`,
    };
  }

  function run(kind, cmd, args) {
    if (job?.running) throw new HttpError(409, `${job.kind} is still running`);
    job = {
      kind,
      running: true,
      code: null,
      log: `$ ${[cmd === process.execPath ? "node" : cmd, ...args].join(" ")}\n`,
    };
    const current = job;
    const child = spawn(cmd, args, {
      cwd: root,
      shell: false,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, FORCE_COLOR: "0" },
    });
    const append = (chunk) => {
      current.log = (current.log + chunk.toString()).slice(-MAX_LOG);
    };
    child.stdout.on("data", append);
    child.stderr.on("data", append);
    child.on("error", (error) => {
      append(`\n${error.message}\n`);
      current.running = false;
      current.code = -1;
    });
    child.on("close", (code) => {
      current.running = false;
      current.code = code;
      append(`\n[exit ${code}]\n`);
    });
    return { started: kind };
  }

  function publish(body) {
    if (!target) throw new HttpError(409, "PUBLISH_SSH_TARGET is not set in private/studio.env");
    const mode = body?.mode;
    if (mode !== "dry-run" && mode !== "publish") throw new HttpError(400, "mode: dry-run or publish");
    const args = [join(root, "tools", "publish.mjs"), "--target", target];
    args.push(mode === "dry-run" ? "--dry-run" : "--yes");
    return run(mode === "dry-run" ? "dry run" : "publish", process.execPath, args);
  }

  function commit(body) {
    const message = typeof body?.message === "string" ? body.message.trim() : "";
    if (!message || message.length > 100 || /[\r\n]/.test(message))
      throw new HttpError(422, "commit message: one line, 1–100 characters");
    const paths = ["src/content", "timestamps"].filter((p) => existsSync(join(root, p)));
    if (job?.running) throw new HttpError(409, `${job.kind} is still running`);
    // Two steps without a shell: add (new files too), then commit exactly these
    // paths. The pre-commit hook (leak check, .githooks/) runs as usual.
    job = { kind: "commit", running: true, code: null, log: "" };
    const current = job;
    const add = spawn("git", ["add", "--", ...paths], { cwd: root, shell: false });
    add.on("error", (e) => Object.assign(current, { running: false, code: -1, log: e.message }));
    add.on("close", (code) => {
      if (code !== 0)
        return Object.assign(current, { running: false, code, log: `git add failed (${code})` });
      job = null;
      run("commit", "git", ["commit", "-m", `content: ${message}`, "--", ...paths]);
    });
    return { started: "commit" };
  }

  async function readBody(req, limit) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > limit) throw new HttpError(413, `request larger than ${limit} bytes`);
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }

  async function json(req) {
    const type = req.headers["content-type"] ?? "";
    if (!type.startsWith("application/json")) throw new HttpError(415, "JSON expected");
    try {
      return JSON.parse((await readBody(req, MAX_JSON)).toString("utf8"));
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(400, "invalid JSON");
    }
  }

  function send(res, status, body, type = "application/json; charset=utf-8", extra = {}) {
    res.writeHead(status, { ...SECURITY_HEADERS, "Content-Type": type, ...extra });
    res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  }

  const cookieName = () => `goldbug_studio_${port}`;
  const hasSession = (req) =>
    (req.headers.cookie ?? "")
      .split(";")
      .map((c) => c.trim().split("="))
      .some(([k, v]) => k === cookieName() && v !== undefined && same(v, session));

  async function handle(req, res) {
    const origin = `http://127.0.0.1:${port}`;
    if (req.headers.host !== `127.0.0.1:${port}`) throw new HttpError(421, "wrong host");
    const url = new URL(req.url ?? "/", origin);
    const unsafe = !["GET", "HEAD"].includes(req.method ?? "");
    if (unsafe && req.headers.origin !== origin) throw new HttpError(403, "wrong origin");
    const site = req.headers["sec-fetch-site"];
    if (site && site !== "same-origin" && site !== "none") throw new HttpError(403, "cross-site request");

    // Session start: /?token=… → cookie → clean URL.
    if (url.pathname === "/" && url.searchParams.has("token")) {
      if (req.method !== "GET" || !same(url.searchParams.get("token"), token))
        throw new HttpError(403, "bad token");
      return send(res, 303, "", "text/plain", {
        Location: "/",
        "Set-Cookie": `${cookieName()}=${session}; HttpOnly; SameSite=Strict; Path=/`,
      });
    }
    if (!hasSession(req)) throw new HttpError(403, "open the studio with the link from the terminal");

    if (req.method === "GET" && url.pathname === "/") {
      const html = readFileSync(join(UI, "index.html"), "utf8")
        .replace("__CSRF__", csrf)
        .replace("__PREVIEW__", options.previewUrl ?? "")
        .replace("__TARGET__", target ?? "");
      return send(res, 200, html, "text/html; charset=utf-8");
    }
    if (req.method === "GET" && url.pathname === "/favicon.svg")
      return send(res, 200, readFileSync(FAVICON), "image/svg+xml");
    if (req.method === "GET" && Object.hasOwn(UI_FILES, url.pathname))
      return send(res, 200, readFileSync(join(UI, url.pathname.slice(1))), UI_FILES[url.pathname]);

    if (!url.pathname.startsWith("/api/")) throw new HttpError(404, "not found");
    if (!same(req.headers["x-studio-token"] ?? "", csrf)) throw new HttpError(403, "missing CSRF token");
    const route = `${req.method} ${url.pathname}`;
    switch (route) {
      case "GET /api/list":
        return send(res, 200, { ...list(), topics: TOPIC_IDS, target, preview: options.previewUrl ?? null });
      case "GET /api/file": {
        const file = entryPath(url.searchParams.get("collection") ?? "", url.searchParams.get("slug") ?? "");
        if (!existsSync(file)) throw new HttpError(404, "no such file");
        return send(res, 200, { text: readFileSync(file, "utf8") });
      }
      case "PUT /api/file": {
        const body = await json(req);
        const r = save(body?.collection, body?.slug, body?.text);
        return send(res, r.status, r.body);
      }
      case "POST /api/new": {
        const body = await json(req);
        let made;
        try {
          made = scaffold(
            {
              type: body?.type,
              title: String(body?.title ?? ""),
              topic: body?.topic || undefined,
              repo: body?.repo || undefined,
              slug: body?.slug || undefined,
            },
            today(),
          );
          entryPath(made.collection, made.slug);
          writeNew(root, made);
        } catch (error) {
          if (error instanceof HttpError) throw error;
          throw new HttpError(422, error.message.replace(root + sep, ""));
        }
        return send(res, 201, { collection: made.collection, slug: made.slug });
      }
      case "POST /api/image": {
        const type = req.headers["content-type"] ?? "";
        if (type !== "application/octet-stream")
          throw new HttpError(415, "send the file as application/octet-stream");
        const bytes = await readBody(req, MAX_IMAGE);
        return send(res, 201, addImage(url.searchParams, bytes));
      }
      case "POST /api/commit":
        return send(res, 202, commit(await json(req)));
      case "POST /api/publish":
        return send(res, 202, publish(await json(req)));
      case "GET /api/job":
        return send(res, 200, job ?? { kind: null, running: false, code: null, log: "" });
      default:
        throw new HttpError(404, "not found");
    }
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((error) => {
      const status = error instanceof HttpError ? error.status : 500;
      if (status === 500) console.error(error);
      if (!res.headersSent)
        send(res, status, { ok: false, error: status === 500 ? "internal error" : error.message });
      // Stop reading an oversized or refused body.
      req.resume();
    });
  });
  return new Promise((done, fail) => {
    server.once("error", fail);
    server.listen(options.port ?? 0, "127.0.0.1", () => {
      port = server.address().port;
      done({
        server,
        port,
        token,
        url: `http://127.0.0.1:${port}/?token=${token}`,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}
