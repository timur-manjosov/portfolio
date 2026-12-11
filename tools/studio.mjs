// npm run studio: the Gold-Bug Studio, a local writing app (docs/PUBLISHING.md).
//
//   npm run studio [-- --no-open] [-- --no-dev]
//
// Starts `astro dev` for the preview and the studio server, both on
// 127.0.0.1 with random ports, prints the studio link (it carries a one-time
// session token) and opens it in the browser. Ctrl+C stops both.
//
// Publishing needs private/studio.env (git-ignored) with one line:
//   PUBLISH_SSH_TARGET=<ssh alias>
// (or PUBLISH_SSH_TARGET in the environment). Without it the studio edits,
// commits and previews, but the publish buttons are off.
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { startStudio, TARGET_RE } from "./studio/server.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const { values } = parseArgs({
  options: { "no-open": { type: "boolean", default: false }, "no-dev": { type: "boolean", default: false } },
  strict: true,
});

/** KEY=VALUE lines of private/studio.env; only PUBLISH_SSH_TARGET is read. */
function studioEnv() {
  const file = join(ROOT, "private", "studio.env");
  if (!existsSync(file)) return {};
  const out = {};
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const m = line.match(/^\s*(PUBLISH_SSH_TARGET)\s*=\s*"?([^"\s]*)"?\s*$/);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

const freePort = () =>
  new Promise((done, fail) => {
    const probe = createServer();
    probe.once("error", fail);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => done(port));
    });
  });

const target = process.env.PUBLISH_SSH_TARGET || studioEnv().PUBLISH_SSH_TARGET || null;
if (target && !TARGET_RE.test(target)) {
  console.error(
    `error: PUBLISH_SSH_TARGET "${target}" is not an SSH alias ([A-Za-z0-9._-], not starting with "-")`,
  );
  process.exit(2);
}

let dev = null;
let previewUrl = null;
if (!values["no-dev"]) {
  const port = await freePort();
  previewUrl = `http://127.0.0.1:${port}/`;
  dev = spawn(
    join(ROOT, "node_modules", ".bin", "astro"),
    ["dev", "--host", "127.0.0.1", "--port", String(port)],
    {
      cwd: ROOT,
      shell: false,
      stdio: ["ignore", "ignore", "inherit"],
      env: { ...process.env, ASTRO_TELEMETRY_DISABLED: "1" },
    },
  );
  dev.on("exit", (code) => {
    if (code) console.error(`astro dev stopped (exit ${code}); the preview link no longer works`);
  });
}

const studio = await startStudio({ root: ROOT, publishTarget: target, previewUrl });
console.log("Gold-Bug Studio");
console.log(`  open: ${studio.url}`);
if (previewUrl) console.log(`  preview (astro dev): ${previewUrl}`);
console.log(`  publishing: ${target ? `to ${target}` : "off (no PUBLISH_SSH_TARGET in private/studio.env)"}`);
console.log("  Ctrl+C stops the studio and the preview.");

if (!values["no-open"]) {
  const opener = process.platform === "darwin" ? "open" : process.platform === "win32" ? null : "xdg-open";
  if (opener)
    spawn(opener, [studio.url], { shell: false, stdio: "ignore", detached: true })
      .on("error", () => {})
      .unref();
}

const stop = async () => {
  dev?.kill("SIGTERM");
  await studio.close();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
