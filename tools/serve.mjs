// Minimal static server that mimics the production Caddy setup closely
// enough for tests: same security headers (incl. the CSP), same redirects
// (exact paths and `/prefix/*` globs, as Caddy's path matcher), the GitHub
// data path, directory index, trailing-slash redirect for directories, and
// the 404 page. Node built-ins only.
//
//   node tools/serve.mjs [dist] [port] [--gzip] [--data <dir>]
//   --data <dir>: serve /data/github.json from <dir>/github.json, like the
//   data directory next to the releases on the server; without it the copy
//   in the build (the snapshot) is served.
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { createGzip } from "node:zlib";

const config = JSON.parse(readFileSync(new URL("../deploy/site-config.json", import.meta.url), "utf8"));

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".asc": "text/plain; charset=utf-8",
  // Markdown twins. What Caddy sends for .md depends on the server's MIME
  // table and is only visible live (verify:live warns if it is not text/*).
  ".md": "text/markdown; charset=utf-8",
  ".webmanifest": "application/manifest+json",
};

// Compressible types, like Caddy's `encode zstd gzip` (tools/caddy-site-block.mjs).
const COMPRESSIBLE = /^(text\/|application\/(json|xml|rss\+xml)|image\/svg\+xml)/;

/**
 * `compress`: gzip text responses when the client accepts it, the way the
 * production server does. Off by default so the HTTP tests see the plain
 * bodies; Lighthouse runs (tools/lighthouse.mjs) switch it on.
 */
export function startServer(dist = "dist", port = 0, { compress = false, dataDir = null } = {}) {
  const redirects = new Map(config.redirects.filter((r) => !r.from.endsWith("*")).map((r) => [r.from, r]));
  const globs = config.redirects
    .filter((r) => r.from.endsWith("*"))
    .map((r) => ({ prefix: r.from.slice(0, -1), r }))
    .sort((a, b) => b.prefix.length - a.prefix.length);
  const dataPath = config.githubData.path;
  const server = createServer((req, res) => {
    for (const [name, value] of Object.entries(config.headers)) {
      // HSTS is meaningless (and ignored) over plain http on localhost.
      if (name !== "Strict-Transport-Security") res.setHeader(name, value);
    }
    const url = new URL(req.url ?? "/", "http://localhost");
    const pathname = decodeURIComponent(url.pathname);

    const redirect = redirects.get(pathname) ?? globs.find((g) => pathname.startsWith(g.prefix))?.r;
    if (redirect) {
      res.writeHead(redirect.status, { Location: redirect.to });
      return res.end();
    }

    const safe = normalize(pathname).replace(/^(\.\.[/\\])+/, "");
    let file = dataDir && pathname === dataPath ? join(dataDir, "github.json") : join(dist, safe);
    if (existsSync(file) && statSync(file).isDirectory()) {
      if (!pathname.endsWith("/")) {
        res.writeHead(308, { Location: `${pathname}/${url.search}` });
        return res.end();
      }
      file = join(file, "index.html");
    }
    let status = 200;
    if (!existsSync(file) || !statSync(file).isFile()) {
      status = 404;
      file = join(dist, "404.html");
    }
    // Same caching as the Caddy block (tools/caddy-site-block.mjs): hashed
    // Astro assets forever, everything else revalidated.
    const cache = pathname.startsWith("/_astro/")
      ? "public, max-age=31536000, immutable"
      : pathname === dataPath && status === 200
        ? config.githubData.cacheControl
        : "public, max-age=0, must-revalidate";
    const type = TYPES[extname(file)] ?? "application/octet-stream";
    const gzip = compress && COMPRESSIBLE.test(type) && /\bgzip\b/.test(req.headers["accept-encoding"] ?? "");
    res.writeHead(status, {
      "Content-Type": type,
      "Cache-Control": status === 404 ? "no-store" : cache,
      ...(gzip ? { "Content-Encoding": "gzip", Vary: "Accept-Encoding" } : {}),
    });
    if (req.method === "HEAD") return res.end();
    if (gzip) createReadStream(file).pipe(createGzip()).pipe(res);
    else createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => {
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const compress = args.includes("--gzip");
  const di = args.indexOf("--data");
  const dataDir = di === -1 ? null : args[di + 1];
  const [dist = "dist", port = "4321"] = args.filter(
    (a, i) => !a.startsWith("--") && (di === -1 || i !== di + 1),
  );
  const server = await startServer(dist, Number(port), { compress, dataDir });
  console.log(`Serving ${dist} on http://127.0.0.1:${server.address().port}/`);
}
