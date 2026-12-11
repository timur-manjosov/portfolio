// A staged release as deploy/build-release.sh + deploy/stage.sh produce it,
// checked against what deploy/apply-on-server.sh expects (R7 §9.1):
//   1. the three file lists agree: what build-release.sh copies and sums,
//      what stage.sh sums, and what apply-on-server.sh requires
//   2. a dry run on a stage built from the real build (and the fixture
//      Caddyfile) finds no problem with the staged files, the archive, the
//      units or the data path; the only problems allowed are the ones of
//      this machine (no Caddy, no systemd, no web root)
//   3. a tampered file, a file missing from SHA256SUMS, a TEST-ONLY marker,
//      an archive with a symlink and a proposal that serves no data directory
//      each make the dry run fail
//   4. the undo log of the real run: its functions, taken from the script,
//      replace and create files in a scratch directory, write revert.sh, and
//      revert.sh restores exactly the state before
// Read-only outside .cache/apply-stage.
//
// Usage: node tools/check-apply-stage.mjs [<dist>]   (default: dist)
import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { reporter } from "./lib.mjs";

const r = reporter("apply-on-server.sh stage");
const dist = process.argv[2] ?? "dist";
const APPLY = "deploy/apply-on-server.sh";
const apply = readFileSync(APPLY, "utf8");
const build = readFileSync("deploy/build-release.sh", "utf8");
const stage = readFileSync("deploy/stage.sh", "utf8");
const tmp = resolve(".cache", "apply-stage");
rmSync(tmp, { recursive: true, force: true });
mkdirSync(tmp, { recursive: true });
let cases = 0;

// --- 1. file lists -----------------------------------------------------------------
const words = (text) => text.replace(/\\\n/g, " ").split(/\s+/).filter(Boolean);
const required = words(apply.match(/^STAGED_FILES=\(([^)]*)\)/m)?.[1] ?? "");
const built = words(build.match(/^files=\(([^)]*)\)/m)?.[1] ?? "");
const copied = words(build.match(/^cp (deploy\/apply-on-server\.sh[\s\S]*?)"\$\{out\}\/"/m)?.[1] ?? "").map(
  (w) => w.split("/").at(-1),
);
const staged = words(stage.match(/sha256sum (site\.tar\.gz[^>]*)>SHA256SUMS/)?.[1] ?? "");
cases++;
if (required.length < 10) r.fail(APPLY, "STAGED_FILES not found");
for (const f of required) {
  if (!staged.includes(f)) r.fail("deploy/stage.sh", `${f} is required by apply-on-server.sh but not summed`);
  if (!f.startsWith("Caddyfile.") && !built.includes(f))
    r.fail("deploy/build-release.sh", `${f} not in files=()`);
}
for (const f of built.filter(
  (x) => x.endsWith(".sh") || x.endsWith(".in") || x.endsWith(".py") || x.endsWith(".timer"),
))
  if (!copied.includes(f))
    r.fail("deploy/build-release.sh", `${f} is summed but not copied into the release`);
for (const f of staged) if (!required.includes(f)) r.fail(APPLY, `${f} is staged but not required`);

// --- 2. a stage from the real build --------------------------------------------------
const ID = "20261211T120000Z-0123456789ab";
const dir = join(tmp, ID);
mkdirSync(dir, { recursive: true });
const sh = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...opts });
sh("tar", [
  "--sort=name",
  "--owner=0",
  "--group=0",
  "--numeric-owner",
  "-C",
  dist,
  "-czf",
  join(dir, "site.tar.gz"),
  ".",
]);
sh("node", ["tools/caddy-site-block.mjs", "smoke-data", dir]);
sh("node", [
  "tools/caddy-site-block.mjs",
  "propose",
  "tools/fixtures/Caddyfile.sample",
  join(dir, "Caddyfile.proposed"),
]);
cpSync("tools/fixtures/Caddyfile.sample", join(dir, "Caddyfile.at-staging"));
for (const f of copied) {
  const src = ["deploy", "deploy/systemd", "server"].map((d) => join(d, f)).find((p) => existsSync(p));
  if (src) cpSync(src, join(dir, f));
  else r.fail("deploy/build-release.sh", `${f} not found in deploy/, deploy/systemd/ or server/`);
}
const sums = () => sh("bash", ["-c", `cd "${dir}" && sha256sum ${staged.join(" ")} >SHA256SUMS`]);
sums();

// Problems this machine causes by itself (no Caddy, no systemd, no web root).
const ENVIRONMENT = [
  /^missing tool: (caddy|systemctl|visudo|sudo|useradd|runuser|flock|timeout|curl)\b/,
  /^caddy service is not active$/,
  /^\/etc\/caddy\/Caddyfile (not readable|changed since staging)/,
  /^web root \S+ does not exist$/,
  /^no usable SSH user for the sudo rule/,
];
function dryRun(stageDir) {
  const res = spawnSync(
    "bash",
    [join(stageDir, "apply-on-server.sh"), "--dry-run", "--stage-dir", stageDir],
    {
      encoding: "utf8",
      env: { PATH: process.env.PATH, LANG: "C", SUDO_USER: "deployer" },
      timeout: 120_000,
    },
  );
  const out = `${res.stdout}\n${res.stderr}`;
  const problems = [...out.matchAll(/^ {2}PROBLEM: (.*)$/gm)].map((m) => m[1]);
  return {
    code: res.status,
    out,
    problems,
    unexpected: problems.filter((p) => !ENVIRONMENT.some((re) => re.test(p))),
  };
}
const clean = dryRun(dir);
cases++;
if (clean.unexpected.length) r.fail(APPLY, `dry run on a correct stage: ${clean.unexpected.join(" | ")}`);
// The web root of the fixture Caddyfile, as the dry run must report it.
const fixtureRoot = readFileSync("tools/fixtures/Caddyfile.sample", "utf8").match(
  /root \* (\S+)\/current$/m,
)?.[1];
for (const want of [
  `web root (from Caddyfile.proposed): ${fixtureRoot}`,
  `data directory ${fixtureRoot}/data (goldbug, 755)`,
  "install /usr/local/sbin/goldbug-publish and /etc/sudoers.d/goldbug-publish for deployer",
  `write /var/backups/goldbug/${ID}/revert.sh`,
]) {
  if (!clean.out.includes(want)) r.fail(APPLY, `dry run does not say "${want}"`);
}
if (clean.code === 0 && clean.problems.length) r.fail(APPLY, "dry run exits 0 despite problems");

// --- 3. broken stages ------------------------------------------------------------------
function broken(name, mutate, expected) {
  cases++;
  const copy = join(tmp, name, ID);
  mkdirSync(join(tmp, name), { recursive: true });
  cpSync(dir, copy, { recursive: true });
  mutate(copy);
  const res = dryRun(copy);
  if (res.code === 0) r.fail(APPLY, `[${name}] dry run passed`);
  if (!res.unexpected.some((p) => expected.test(p)))
    r.fail(APPLY, `[${name}] no problem matching ${expected}: ${res.unexpected.join(" | ") || "(none)"}`);
}
broken(
  "tampered",
  (d) => writeFileSync(join(d, "refresh_github.py"), "print('pwned')\n", { flag: "a" }),
  /checksum mismatch/,
);
broken(
  "unsummed",
  (d) => {
    const lines = readFileSync(join(d, "SHA256SUMS"), "utf8").split("\n");
    writeFileSync(join(d, "SHA256SUMS"), lines.filter((l) => !l.endsWith(" goldbug-publish.sh")).join("\n"));
  },
  /goldbug-publish\.sh is not covered/,
);
broken("test-only", (d) => writeFileSync(join(d, "TEST-ONLY"), "x\n"), /TEST-ONLY release/);
broken(
  "symlink in archive",
  (d) => {
    const src = join(tmp, "symlink-src");
    cpSync(dist, src, { recursive: true });
    sh("ln", ["-s", "/etc/passwd", join(src, "passwd")]);
    sh("tar", ["-C", src, "-czf", join(d, "site.tar.gz"), "."]);
    sh("bash", ["-c", `cd "${d}" && sha256sum ${staged.join(" ")} >SHA256SUMS`]);
  },
  /not files or directories/,
);
broken(
  "no data directory",
  (d) => {
    const p = join(d, "Caddyfile.proposed");
    writeFileSync(p, readFileSync(p, "utf8").replace(/root \* (\S+)\/data$/m, "root * $1/elsewhere"));
    sh("bash", ["-c", `cd "${d}" && sha256sum ${staged.join(" ")} >SHA256SUMS`]);
  },
  /does not serve \S+\/data/,
);
broken(
  "unit syntax",
  (d) => {
    writeFileSync(join(d, "goldbug-refresh.timer"), "[Timer]\nOnCalendarX=nonsense\n");
    sh("bash", ["-c", `cd "${d}" && sha256sum ${staged.join(" ")} >SHA256SUMS`]);
  },
  /systemd-analyze verify/,
);

// --- 4. the undo log ---------------------------------------------------------------------
// The functions between "UNDO=()" and "DONE=0", run against a scratch tree.
const undoBlock = apply.slice(apply.indexOf("UNDO=()"), apply.indexOf("\nDONE=0"));
cases++;
if (!undoBlock.includes("write_revert()") || !undoBlock.includes("put_file()"))
  r.fail(APPLY, "undo log functions not found");
else {
  const box = join(tmp, "undo");
  mkdirSync(join(box, "etc"), { recursive: true });
  writeFileSync(join(box, "etc", "kept.conf"), "old\n", { mode: 0o640 });
  writeFileSync(join(box, "etc", "removed.conf"), "remove me\n", { mode: 0o600 });
  writeFileSync(join(box, "new-src"), "new\n");
  const snapshot = () =>
    sh("bash", [
      "-c",
      `cd "${box}/etc" && find . -printf '%p %m %s\\n' | sort && cat kept.conf; cat removed.conf 2>/dev/null; true`,
    ]);
  const before = snapshot();
  const script = `
set -euo pipefail
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
EUID_OK=1
SYS_BACKUP="${box}/backup"; ID=${ID}; STAMP=test
mkdir -m 700 "$SYS_BACKUP"
owner="$(id -un):$(id -gn)"
${undoBlock}
put_file "${box}/new-src" "${box}/etc/kept.conf" 644 "$owner"
put_file "${box}/new-src" "${box}/etc/created.conf" 600 "$owner"
put_file "" "${box}/etc/removed.conf" 600
mkdir "${box}/etc/newdir"; undo rm -rf -- "${box}/etc/newdir"
undo true "it's a 'quoted' \\$(argument) with spaces"
write_revert
# The revert script, without the parts that need systemd and root.
sed -e '/systemctl/d' -e '/EUID/d' "$SYS_BACKUP/revert.sh" >"$SYS_BACKUP/revert-test.sh"
`;
  const res = spawnSync("bash", ["-c", script], { encoding: "utf8" });
  if (res.status !== 0) r.fail(APPLY, `undo log functions failed: ${res.stderr}`);
  else {
    const changed = snapshot();
    if (changed === before) r.fail(APPLY, "put_file changed nothing");
    if (readFileSync(join(box, "etc", "kept.conf"), "utf8") !== "new\n")
      r.fail(APPLY, "put_file did not replace the file");
    if (existsSync(join(box, "etc", "removed.conf")))
      r.fail(APPLY, "put_file with no source did not remove the file");
    if (readdirSync(join(box, "etc")).some((f) => f.endsWith(".goldbug-new")))
      r.fail(APPLY, "a temporary file was left");
    const revertFile = join(box, "backup", "revert.sh");
    if ((statSync(revertFile).mode & 0o777) !== 0o700) r.fail(APPLY, "revert.sh is not mode 700");
    const text = readFileSync(revertFile, "utf8");
    if (!/step systemctl daemon-reload\nstep systemctl reload caddy\n/.test(text))
      r.fail(APPLY, "revert.sh does not reload");
    if (text.indexOf("newdir") > text.indexOf("created.conf"))
      r.fail(APPLY, "revert.sh does not undo in reverse order");
    const rev = spawnSync("bash", [join(box, "backup", "revert-test.sh")], { encoding: "utf8" });
    if (rev.status !== 0) r.fail(APPLY, `revert.sh failed: ${rev.stdout}${rev.stderr}`);
    const after = snapshot();
    if (after !== before)
      r.fail(APPLY, `revert.sh did not restore the state:\n--- before\n${before}--- after\n${after}`);
  }
}

rmSync(tmp, { recursive: true, force: true });
r.done(
  `${cases} cases: file lists of build-release/stage/apply agree (${required.length} files); dry run on a stage from the real build clean except this machine's ${clean.problems.length} environment problem(s); 6 broken stages refused; undo log restores replaced, created and removed files`,
);
