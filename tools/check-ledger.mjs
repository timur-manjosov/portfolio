// The article ledger and its OpenTimestamps proofs (R7 §7).
//
//   node tools/check-ledger.mjs [dist]
//
// 1. The independent Python verifier (tests/ledger/verify_ledger.py)
//    recomputes dist/ledger.json from the twins; /writing/ shows every
//    block's short hash and ends at "genesis · 00000000".
// 2. Tampering is caught: the verifier fails on a changed twin byte,
//    swapped blocks, a wrong head, a wrong prev, a twin on another origin, a
//    path out of the build and a proof for another text.
// 3. tools/ots.mjs against an offline stand-in for the `ots` client
//    (tests/fixtures/fake-ots.mjs): stamp writes one proof per article and
//    is idempotent; upgrade keeps pending proofs pending and marks confirmed
//    ones; calendar failures and wrong proofs write nothing and exit 0.
// 4. Determinism and proofs in the build: a second build (with the proofs of
//    step 3, LEDGER_TIMESTAMPS) gives byte-identical twins and the same
//    chain; its ledger.json links the proofs, which are served byte for byte
//    and pass the verifier.
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { reporter } from "./lib.mjs";

const r = reporter("ledger");
const dist = process.argv[2] ?? "dist";
const CACHE = resolve(".cache/ledger");
const VERIFY = "tests/ledger/verify_ledger.py";
const FAKE = resolve("tests/fixtures/fake-ots.mjs");
let cases = 0;

const verify = (dir) => spawnSync("python3", ["-I", VERIFY, "--dist", dir], { encoding: "utf8" });

// ---- 1. the build ---------------------------------------------------------------
const ledger = JSON.parse(readFileSync(join(dist, "ledger.json"), "utf8"));
const ok = verify(dist);
if (ok.status !== 0) r.fail(`${dist}/ledger.json`, (ok.stderr || ok.stdout).trim());
const writing = readFileSync(join(dist, "writing/index.html"), "utf8");
for (const b of ledger.blocks)
  if (!writing.includes(b.hash.slice(0, 8))) r.fail("writing/index.html", `short hash of ${b.slug} missing`);
if (!/genesis[^<]*<\/?[^>]*>?[^<]*00000000|genesis · 00000000/.test(writing.replace(/\s+/g, " ")))
  r.fail("writing/index.html", "the chain does not end at genesis · 00000000");

// ---- 2. tampering ----------------------------------------------------------------
rmSync(CACHE, { recursive: true, force: true });
const base = join(CACHE, "tamper-base");
mkdirSync(base, { recursive: true });
writeFileSync(join(base, "ledger.json"), JSON.stringify(ledger));
// Twins and, once articles are stamped, their proofs: without the proofs the
// verifier rejects every variant, so no tamper case would test anything.
for (const b of ledger.blocks) {
  for (const url of [b.twin, b.ots?.url].filter(Boolean)) {
    const path = new URL(url).pathname;
    mkdirSync(join(base, dirname(path)), { recursive: true });
    cpSync(join(dist, path), join(base, path));
  }
}
const ORIGIN = new URL(ledger.blocks[0]?.url ?? "https://timurmanjosov.com/").origin;
const variant = (name, change) => {
  const dir = join(CACHE, `tamper-${name}`);
  cpSync(base, dir, { recursive: true });
  const l = JSON.parse(readFileSync(join(dir, "ledger.json"), "utf8"));
  change(l, dir);
  writeFileSync(join(dir, "ledger.json"), JSON.stringify(l));
  return dir;
};
const fakeProof = (digest) =>
  Buffer.from(
    `004f70656e54696d657374616d7073000050726f6f6600bf89e2e884e892940108${digest}0083dfe30d2ef90c8e0100`,
    "hex",
  );
const withProof = (l, dir, digest) => {
  const b = l.blocks[0];
  const url = `/timestamps/${b.slug}/${b.digest.slice(0, 16)}.md.ots`;
  mkdirSync(join(dir, dirname(url)), { recursive: true });
  writeFileSync(join(dir, url), fakeProof(digest));
  b.ots = { url: `${ORIGIN}${url}`, status: "pending" };
};
const tamper = [
  ["intact", () => {}, true],
  ["proof for this text", (l, dir) => withProof(l, dir, l.blocks[0].digest), true],
  [
    "changed twin byte",
    (l, dir) => {
      const p = join(dir, new URL(l.blocks[1].twin).pathname);
      const bytes = readFileSync(p);
      bytes[bytes.length - 2] ^= 1;
      writeFileSync(p, bytes);
    },
    false,
  ],
  ["swapped blocks", (l) => l.blocks.reverse(), false],
  ["wrong head", (l) => (l.head = "f".repeat(64)), false],
  ["wrong prev", (l) => (l.blocks[1].prev = "0".repeat(64)), false],
  [
    "twin on another origin",
    (l) => (l.blocks[0].twin = l.blocks[0].twin.replace(ORIGIN, "https://evil.example")),
    false,
  ],
  ["path out of the build", (l) => (l.blocks[0].twin = `${ORIGIN}/../../../../etc/hostname`), false],
  ["proof for another text", (l, dir) => withProof(l, dir, "ab".repeat(32)), false],
];
for (const [name, change, pass] of tamper) {
  const res = verify(variant(name.replaceAll(" ", "-"), change));
  if ((res.status === 0) !== pass)
    r.fail(`verifier [${name}]`, pass ? `rejected: ${res.stderr.trim()}` : "accepted a tampered ledger");
  cases++;
}

// ---- 3. tools/ots.mjs with the stand-in client -------------------------------
const ts = join(CACHE, "timestamps");
const ots = (args, mode = "ok") =>
  spawnSync("node", ["tools/ots.mjs", ...args, "--dist", dist, "--timestamps", ts], {
    encoding: "utf8",
    env: { ...process.env, OTS_BIN: FAKE, FAKE_OTS: mode },
  });
const stampsOf = () =>
  existsSync(join(ts, "stamps.json")) ? JSON.parse(readFileSync(join(ts, "stamps.json"))) : {};
const expectOts = (label, res, test) => {
  cases++;
  if (res.status !== 0) return r.fail(`ots [${label}]`, `exit ${res.status}: ${res.stderr.trim()}`);
  const problem = test(stampsOf(), res);
  if (problem) r.fail(`ots [${label}]`, problem);
};
const n = ledger.blocks.length;
expectOts("calendar unreachable", ots(["stamp"], "fail"), (s, res) =>
  Object.keys(s).length || existsSync(join(ts, ledger.blocks[0].slug))
    ? "wrote something"
    : res.stderr.includes("not stamped")
      ? null
      : "no warning",
);
expectOts("wrong proof", ots(["stamp"], "wrong"), (s) =>
  Object.keys(s).length ? "kept a proof for other bytes" : null,
);
expectOts("stamp", ots(["stamp"]), (s) =>
  Object.keys(s).length !== n || Object.values(s).some((v) => v.status !== "pending")
    ? `${Object.keys(s).length} entries, expected ${n} pending`
    : null,
);
expectOts("stamp again", ots(["stamp"]), (_, res) =>
  res.stdout.includes("0 new proof") ? null : res.stdout.trim(),
);
expectOts("upgrade, still pending", ots(["upgrade"]), (s) =>
  Object.values(s).some((v) => v.status !== "pending") ? "a pending proof became confirmed" : null,
);
expectOts("upgrade, calendar down", ots(["upgrade"], "fail"), (s) =>
  Object.values(s).some((v) => v.status !== "pending") ? "changed a proof" : null,
);
expectOts("upgrade, confirmed", ots(["upgrade"], "confirm"), (s) =>
  Object.values(s).some((v) => v.status !== "confirmed") ? "not all confirmed" : null,
);
expectOts("status", ots(["status"]), (_, res) =>
  res.stdout.split("\n").filter((l) => l.includes("confirmed")).length === n ? null : res.stdout,
);
if (execFileSync("find", [ts, "-name", "*.bak"], { encoding: "utf8" }).trim())
  r.fail("ots", "left a .bak file");
const usage = spawnSync("node", ["tools/ots.mjs", "publish"], { encoding: "utf8" });
cases++;
if (usage.status !== 2) r.fail("ots [usage]", `exit ${usage.status}, expected 2`);

// ---- 4. second build: determinism and proofs ------------------------------------
const second = join(CACHE, "build");
execFileSync("node", ["tools/build.mjs", "--out-dir", second], {
  stdio: ["ignore", "ignore", "inherit"],
  env: { ...process.env, LEDGER_TIMESTAMPS: ts },
});
const again = JSON.parse(readFileSync(join(second, "ledger.json"), "utf8"));
const strip = (l) => JSON.stringify({ ...l, blocks: l.blocks.map((b) => ({ ...b, ots: null })) });
if (strip(again) !== strip(ledger)) r.fail("second build", "ledger.json differs (apart from the proofs)");
for (const b of ledger.blocks) {
  const path = new URL(b.twin).pathname;
  if (!readFileSync(join(dist, path)).equals(readFileSync(join(second, path))))
    r.fail("second build", `${path} differs`);
}
for (const b of again.blocks) {
  if (b.ots?.status !== "confirmed") {
    r.fail("second build", `${b.slug} does not link its confirmed proof`);
    continue;
  }
  const path = new URL(b.ots.url).pathname;
  const served = readFileSync(join(second, path));
  if (!served.equals(readFileSync(join(ts, path.replace(/^\/timestamps\//, "")))))
    r.fail("second build", `${path} is not the proof byte for byte`);
}
const proofs = verify(second);
if (proofs.status !== 0) r.fail("second build", `verifier: ${proofs.stderr.trim()}`);
const first = again.blocks[0];
const article = readFileSync(join(second, new URL(first.url).pathname, "index.html"), "utf8");
if (!first.ots || !article.includes(new URL(first.ots.url).pathname))
  r.fail("second build", `${first.slug}: the article does not link its proof`);
cases += 3;

r.done(
  `${n} blocks verified by the Python verifier, ${cases} cases (tampering, ots stamp/upgrade offline, second build identical, proofs served)`,
);
