// ./go-live.sh, run against stubs (R7 §9.3): gh, git, ssh, scp, npm and the
// two deploy scripts are replaced by small scripts that log their arguments,
// in a scratch copy, so nothing real is merged, built or contacted. Checks
// the order of the steps, that it stops before merging on every failed
// precondition or a "no", that a merged pull request is not merged again
// (rerun), that a failed dry run stops before sudo, and that the revert
// command is printed.
//
// Usage: node tools/check-go-live.mjs
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { reporter } from "./lib.mjs";

const r = reporter("go-live.sh");
const tmp = resolve(".cache", "go-live");
const repo = join(tmp, "repo");
const bin = join(tmp, "bin");
const LOG = join(tmp, "calls.log");
const ID = "20261211T120000Z-0123456789ab";
let cases = 0;

function setup() {
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(join(repo, "deploy"), { recursive: true });
  mkdirSync(join(repo, "private"), { recursive: true });
  mkdirSync(bin, { recursive: true });
  cpSync("go-live.sh", join(repo, "go-live.sh"));
  writeFileSync(join(repo, "private", "site.private.yaml"), "x: 1\n");
  // One stub for every command: logs "name args", behaves by STUB_* env.
  const stub = (name, body = "") => {
    const file = name.includes("/") ? join(repo, name) : join(bin, name);
    writeFileSync(file, `#!/usr/bin/env bash\necho "${name} $*" >>"${LOG}"\n${body}\nexit 0\n`);
    chmodSync(file, 0o755);
  };
  stub(
    "gh",
    `case "$*" in
  "auth status") exit "\${STUB_GH_AUTH:-0}" ;;
  *"--jq .state"*) [[ -n "\${STUB_PR_STATE:-}" ]] || exit 1; echo "\${STUB_PR_STATE}"; exit 0 ;;
  *"--jq .url"*) echo "https://github.com/example/repo/pull/1"; exit 0 ;;
esac`,
  );
  stub(
    "git",
    `case "$1" in
  status) [[ "$*" == *timestamps* ]] || echo "\${STUB_DIRTY:-}"; exit 0 ;;
  check-ignore) exit 0 ;;
esac`,
  );
  stub(
    "ssh",
    `case "$*" in
  *" true") exit "\${STUB_SSH:-0}" ;;
  *"--dry-run") exit "\${STUB_DRY:-0}" ;;
  *"sudo bash"*) exit "\${STUB_APPLY:-0}" ;;
esac`,
  );
  stub("npm", `exit "\${STUB_VERIFY:-0}"`);
  for (const tool of ["node", "scp", "python3", "tar", "sha256sum"]) stub(tool);
  stub("deploy/build-release.sh", `mkdir -p release; echo ${ID} >release/LATEST`);
  stub("deploy/stage.sh");
}

function goLive(args, { answer = "y\n", env = {} } = {}) {
  setup();
  const res = spawnSync("bash", [join(repo, "go-live.sh"), ...args], {
    input: answer,
    encoding: "utf8",
    env: { PATH: `${bin}:/usr/bin:/bin`, HOME: tmp, LANG: "C", ...env },
    timeout: 30_000,
  });
  const calls = existsSync(LOG) ? readFileSync(LOG, "utf8").trim().split("\n") : [];
  return { code: res.status, out: `${res.stdout}${res.stderr}`, calls };
}

function expect(name, res, { code, match, has = [], hasNot = [] }) {
  cases++;
  const where = `go-live.sh [${name}]`;
  if (res.code !== code)
    r.fail(where, `exit ${res.code}, expected ${code}: ${res.out.trim().split("\n").slice(-3).join(" | ")}`);
  if (match && !match.test(res.out)) r.fail(where, `output does not match ${match}`);
  for (const c of has) if (!res.calls.some((l) => l.startsWith(c))) r.fail(where, `"${c}" was not called`);
  for (const c of hasNot) if (res.calls.some((l) => l.startsWith(c))) r.fail(where, `"${c}" was called`);
}

const MERGE = "gh pr merge";
const SUDO = "ssh -t host sudo bash";

// The full run, in order.
const full = goLive(["host"], { env: { STUB_PR_STATE: "OPEN" } });
expect("full run", full, {
  code: 0,
  match: /ssh -t host sudo bash \/var\/backups\/goldbug\/20261211T120000Z-0123456789ab\/revert\.sh/,
});
const order = [
  "gh auth status",
  "ssh -o BatchMode=yes -o ConnectTimeout=15 host true",
  "gh pr merge redesign-gold-bug --merge",
  "git fetch origin main",
  "git checkout main",
  "git merge --ff-only FETCH_HEAD",
  "deploy/build-release.sh --private private/site.private.yaml",
  `deploy/stage.sh host ${ID}`,
  `ssh host bash deploy-staging/${ID}/apply-on-server.sh --dry-run`,
  `ssh -t host sudo bash deploy-staging/${ID}/apply-on-server.sh`,
  "npm run -s verify:live",
];
let at = -1;
for (const step of order) {
  const i = full.calls.findIndex((l, n) => n > at && l === step);
  if (i < 0)
    r.fail(
      "go-live.sh [full run]",
      `step missing or out of order: ${step}\n    calls: ${full.calls.join(" ; ")}`,
    );
  else at = i;
}
if (full.calls.some((l) => /^git (push|tag)/.test(l))) r.fail("go-live.sh [full run]", "pushes or tags");
if (!readFileSync(join(repo, "private", "studio.env"), "utf8").includes("PUBLISH_SSH_TARGET=host\n"))
  r.fail("go-live.sh [full run]", "private/studio.env not written");

// Rerun after the merge: no second merge.
expect("pull request already merged", goLive(["host"], { env: { STUB_PR_STATE: "MERGED" } }), {
  code: 0,
  has: ["git merge --ff-only", SUDO],
  hasNot: [MERGE],
});

// Every failed precondition and a "no" stop before the merge.
const stops = [
  ["bad target", ["-oProxyCommand=x"], {}, 2],
  ["bad option", ["host", "--yes"], {}, 2],
  ["gh not logged in", ["host"], { STUB_PR_STATE: "OPEN", STUB_GH_AUTH: "1" }, 1],
  ["dirty tree", ["host"], { STUB_PR_STATE: "OPEN", STUB_DIRTY: " M src/x.ts" }, 1],
  ["no pull request", ["host"], {}, 1],
  ["closed pull request", ["host"], { STUB_PR_STATE: "CLOSED" }, 1],
  ["ssh needs a password", ["host"], { STUB_PR_STATE: "OPEN", STUB_SSH: "255" }, 1],
];
for (const [name, args, env, code] of stops)
  expect(name, goLive(args, { env }), { code, hasNot: [MERGE, "deploy/build-release.sh", SUDO] });
expect("answer no", goLive(["host"], { answer: "n\n", env: { STUB_PR_STATE: "OPEN" } }), {
  code: 1,
  match: /Nothing changed/,
  hasNot: [MERGE, "git checkout", SUDO],
});

// A failed dry run stops before sudo; a failed apply and a failed verify
// are reported with exit 1.
expect("dry run fails", goLive(["host"], { env: { STUB_PR_STATE: "OPEN", STUB_DRY: "1" } }), {
  code: 1,
  match: /dry run found problems/,
  hasNot: [SUDO, "npm run"],
});
expect("apply fails", goLive(["host"], { env: { STUB_PR_STATE: "OPEN", STUB_APPLY: "1" } }), {
  code: 1,
  match: /rolled back/,
  hasNot: ["npm run"],
});
expect("verify fails", goLive(["host"], { env: { STUB_PR_STATE: "OPEN", STUB_VERIFY: "1" } }), {
  code: 1,
  match: /revert\.sh[\s\S]*verify:live reported errors/,
});

rmSync(tmp, { recursive: true, force: true });
r.done(
  `${cases} cases: full run in order (${order.length} steps, no push, no tag), rerun after the merge, 8 stops before the merge, dry run/apply/verify failures`,
);
