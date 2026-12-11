// deploy/goldbug-publish.sh is the one command the SSH user may run as root
// without a password (R7 §9.2). This check runs a copy of it against scratch
// directories, with a stub in place of publish-on-server.sh that records how
// it was called, and feeds it hostile archives and arguments.
//
// The copy differs from the script only in its constants (LIB, WORKBASE and,
// for three cases, a smaller limit), checked below by a diff. Run as root it
// is otherwise byte-identical; as a normal user (CI) the three root-only
// lines (EUID check, root ownership, install -o root) are patched too, and
// the unpatched script must refuse to run at all.
//
// Usage: node tools/check-goldbug-publish.mjs [<dist>]   (default: dist)
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { reporter } from "./lib.mjs";

const r = reporter("goldbug-publish helper");
const SCRIPT = "deploy/goldbug-publish.sh";
const SUDOERS = "deploy/goldbug-publish.sudoers.in";
const dist = process.argv[2] ?? "dist";
const source = readFileSync(SCRIPT, "utf8");
const root = process.getuid?.() === 0;
const tmp = resolve(".cache", "goldbug-publish");
rmSync(tmp, { recursive: true, force: true });
mkdirSync(tmp, { recursive: true });
const LIB = join(tmp, "lib");
const WORK = join(tmp, "work");
const LOG = join(tmp, "stub.log");
const ID = "20261211T120000Z-0123456789ab";
let cases = 0;

// --- the copy --------------------------------------------------------------------
function variant(name, overrides = {}) {
  let text = source.replace(/^LIB=.*$/m, `LIB=${LIB}`).replace(/^WORKBASE=.*$/m, `WORKBASE=${WORK}`);
  for (const [key, value] of Object.entries(overrides)) {
    const re = new RegExp(`^${key}=.*$`, "m");
    if (!re.test(text)) r.fail(SCRIPT, `constant ${key} not found`);
    text = text.replace(re, `${key}=${value}`);
  }
  if (!root) {
    text = text
      .replace(`[[ \${EUID} -eq 0 ]] || die`, `[[ \${EUID} -ne 0 ]] || die`)
      .replaceAll(`"$(stat -c '%u' "\${LIB}/\${f}")" == 0`, `"$(stat -c '%u' "\${LIB}/\${f}")" == "$(id -u)"`)
      .replaceAll(`"$(stat -c '%u' "\${WORKBASE}")" == 0`, `"$(stat -c '%u' "\${WORKBASE}")" == "$(id -u)"`)
      .replaceAll("install -o root -g root -m 600", "install -m 600");
  }
  const changed = diffLines(source, text);
  const allowed = 2 + Object.keys(overrides).length + (root ? 0 : 6);
  if (changed > allowed)
    r.fail(SCRIPT, `the test copy "${name}" differs in ${changed} lines (at most ${allowed} expected)`);
  const path = join(tmp, `helper-${name}.sh`);
  writeFileSync(path, text);
  return path;
}
function diffLines(a, b) {
  const x = a.split("\n");
  const y = b.split("\n");
  if (x.length !== y.length) return Number.POSITIVE_INFINITY;
  return x.filter((line, i) => line !== y[i]).length;
}

// --- the stub of publish-on-server.sh ----------------------------------------------
// It records its arguments, its directory's mode and files, and whether the
// checksums the helper wrote verify; it exits with $STUB_EXIT.
function installLib() {
  rmSync(LIB, { recursive: true, force: true });
  mkdirSync(LIB, { recursive: true });
  writeFileSync(
    join(LIB, "publish-on-server.sh"),
    [
      "#!/usr/bin/env bash",
      `here="$(cd "$(dirname "\${BASH_SOURCE[0]}")" && pwd)"`,
      `{`,
      `  echo "args: $*"`,
      `  echo "dir: $(basename "\${here}") $(stat -c '%a' "\${here}")"`,
      `  echo "files: $(cd "\${here}" && ls | tr '\\n' ' ')"`,
      `  if [[ -f "\${here}/PUBLISH.SHA256SUMS" ]]; then (cd "\${here}" && sha256sum --quiet -c PUBLISH.SHA256SUMS && echo "sums: ok"); fi`,
      `  echo "path: \${PATH}"`,
      `} >>"${LOG}"`,
      `exit "\${STUB_EXIT:-0}"`,
      "",
    ].join("\n"),
  );
  writeFileSync(join(LIB, "expected-headers.tsv"), "/\tx-test\tok\n");
}

function run(script, args, { input, env = {} } = {}) {
  rmSync(LOG, { force: true });
  const res = spawnSync("bash", [script, ...args], {
    input: input ?? Buffer.alloc(0),
    env: { PATH: process.env.PATH, LANG: "C", ...env },
    timeout: 120_000,
    maxBuffer: 1 << 24,
  });
  const log = existsSync(LOG) ? readFileSync(LOG, "utf8") : "";
  return { code: res.status, out: `${res.stdout}${res.stderr}`, log };
}

function expect(name, result, { code, match, called = false, args }) {
  cases++;
  const where = `${SCRIPT} [${name}]`;
  if (code !== undefined && result.code !== code)
    r.fail(
      where,
      `exit ${result.code}, expected ${code}: ${result.out.trim().split("\n").slice(-2).join(" | ")}`,
    );
  if (match && !match.test(result.out)) r.fail(where, `output does not match ${match}: ${result.out.trim()}`);
  if (!called && result.log)
    r.fail(where, "publish-on-server.sh was run although the helper should have refused");
  if (called && !result.log) r.fail(where, "publish-on-server.sh was not run");
  if (args && !result.log.includes(`args: ${args}\n`))
    r.fail(where, `stub not called with "${args}": ${result.log}`);
}

// --- archives ----------------------------------------------------------------------
// Python's tarfile writes exactly the entries we ask for, including the ones
// GNU tar would refuse to create.
function tarball(name, entries) {
  const path = join(tmp, `${name}.tar.gz`);
  const code = `
import io, json, sys, tarfile
entries = json.loads(sys.argv[2])
with tarfile.open(sys.argv[1], "w:gz", format=tarfile.GNU_FORMAT) as t:
    for e in entries:
        info = tarfile.TarInfo(e["name"])
        info.mtime = 1765450000
        kind = e.get("type", "file")
        data = e.get("data", "").encode() * e.get("repeat", 1)
        if kind == "dir":
            info.type = tarfile.DIRTYPE; info.mode = 0o755
            t.addfile(info)
        elif kind == "file":
            info.size = len(data); info.mode = 0o644
            t.addfile(info, io.BytesIO(data))
        else:
            info.type = {"symlink": tarfile.SYMTYPE, "hardlink": tarfile.LNKTYPE,
                         "fifo": tarfile.FIFOTYPE, "chardev": tarfile.CHRTYPE}[kind]
            info.linkname = e.get("link", "")
            t.addfile(info)
`;
  const res = spawnSync("python3", ["-I", "-c", code, path, JSON.stringify(entries)], { encoding: "utf8" });
  if (res.status !== 0) throw new Error(`could not build ${name}: ${res.stderr}`);
  return readFileSync(path);
}
const base = [
  { name: "./", type: "dir" },
  { name: "./index.html", data: "<!doctype html>" },
];

// --- cases -------------------------------------------------------------------------
installLib();
const helper = variant("default");

// Arguments.
for (const [name, args] of [
  ["no arguments", []],
  ["unknown command", ["publish", ID]],
  ["apply without id", ["apply"]],
  ["id with a path", ["apply", `../${ID}`]],
  ["id with an option", ["apply", "--help"]],
  ["id in the wrong format", ["apply", "20261211-0123456"]],
  ["id with a newline", ["apply", `${ID}\nx`]],
  ["apply with an extra argument", ["apply", ID, "--keep"]],
  ["rollback with an argument", ["rollback", "--keep"]],
])
  expect(name, run(helper, args), { code: 2, match: /usage:/ });

// Not root: the unpatched script refuses (only meaningful as a normal user).
if (!root) expect("not root", run(SCRIPT, ["rollback"]), { code: 1, match: /run through sudo/ });

// Its own files: missing, a symlink.
rmSync(join(LIB, "expected-headers.tsv"));
expect("library file missing", run(helper, ["rollback"]), {
  code: 1,
  match: /expected-headers\.tsv missing/,
});
symlinkSync("/etc/hostname", join(LIB, "expected-headers.tsv"));
expect("library file is a symlink", run(helper, ["rollback"]), {
  code: 1,
  match: /expected-headers\.tsv missing/,
});
installLib();

// Hostile environment: a PATH with a fake tar first. The helper sets its own.
const evil = join(tmp, "evil-bin");
mkdirSync(evil, { recursive: true });
writeFileSync(join(evil, "tar"), `#!/bin/sh\ntouch ${join(tmp, "evil-ran")}\nexit 0\n`);
chmodSync(join(evil, "tar"), 0o755);
const evilRun = run(helper, ["apply", ID], {
  input: tarball("valid", base),
  env: { PATH: `${evil}:${process.env.PATH}` },
});
expect("hostile PATH", evilRun, { code: 0, called: true, args: "--apply --keep 5" });
if (existsSync(join(tmp, "evil-ran"))) r.fail(SCRIPT, "a tar from the caller's PATH ran");
if (!/^path: \/usr\/local\/sbin:/m.test(evilRun.log))
  r.fail(SCRIPT, `PATH not fixed for publish-on-server.sh: ${evilRun.log}`);

// The valid case in detail.
const ok = run(helper, ["apply", ID], { input: tarball("valid", base) });
expect("valid archive", ok, { code: 0, called: true, args: "--apply --keep 5" });
if (!ok.log.includes(`dir: ${ID} 700\n`))
  r.fail(SCRIPT, `staging directory not named after the id with mode 700: ${ok.log}`);
if (!ok.log.includes("sums: ok")) r.fail(SCRIPT, "PUBLISH.SHA256SUMS missing or not matching");
for (const f of [
  "site.tar.gz",
  "expected-headers.tsv",
  "check-urls.txt",
  "publish-on-server.sh",
  "PUBLISH.SHA256SUMS",
])
  if (!ok.log.includes(` ${f} `)) r.fail(SCRIPT, `${f} not staged: ${ok.log}`);
if (ok.log.includes(" listing ")) r.fail(SCRIPT, "the listing was left in the staging directory");
if (existsSync(join(WORK, ID))) r.fail(SCRIPT, "the staging directory was not removed afterwards");
if ((statSync(WORK).mode & 0o777) !== 0o700) r.fail(SCRIPT, `${WORK} is not mode 700`);

// The stub's verdict passes through.
expect(
  "publish-on-server.sh fails",
  run(helper, ["apply", ID], { input: tarball("valid", base), env: { STUB_EXIT: "3" } }),
  {
    code: 3,
    called: true,
  },
);
expect("rollback", run(helper, ["rollback"]), { code: 0, called: true, args: "--rollback --keep 5" });

// Archives that must be refused before publish-on-server.sh runs.
const hostile = [
  ["empty stdin", Buffer.alloc(0), /no archive on stdin/],
  ["not gzip", Buffer.from("this is not an archive\n".repeat(20)), /not a readable gzip tar archive/],
  [
    "symlink entry",
    tarball("symlink", [...base, { name: "./passwd", type: "symlink", link: "/etc/passwd" }]),
    /not a file or directory/,
  ],
  [
    "hard link entry",
    tarball("hardlink", [...base, { name: "./x", type: "hardlink", link: "./index.html" }]),
    /not a file or directory/,
  ],
  ["fifo entry", tarball("fifo", [...base, { name: "./pipe", type: "fifo" }]), /not a file or directory/],
  [
    "device entry",
    tarball("chardev", [...base, { name: "./null", type: "chardev" }]),
    /not a file or directory/,
  ],
  ["dot-dot path", tarball("dotdot", [...base, { name: "./a/../../etc/cron.d/x", data: "x" }]), /\.\./],
  ["leading dot-dot", tarball("dotdot2", [...base, { name: "../x", data: "x" }]), /unexpected path|\.\./],
  ["absolute path", tarball("absolute", [...base, { name: "/etc/cron.d/x", data: "x" }]), /unexpected path/],
  ["path without ./", tarball("bare", [...base, { name: "x.html", data: "x" }]), /unexpected path/],
  [
    "space in a name",
    tarball("space", [...base, { name: "./a b.html", data: "x" }]),
    /space|unexpected path/,
  ],
  ["newline in a name", tarball("newline", [...base, { name: "./a\nb.html", data: "x" }]), /unexpected path/],
  ["non-ASCII name", tarball("unicode", [...base, { name: "./ä.html", data: "x" }]), /unexpected path/],
  ["arrow in a name", tarball("arrow", [...base, { name: "./a -> b", data: "x" }]), /space|unexpected path/],
];
for (const [name, input, match] of hostile)
  expect(name, run(helper, ["apply", ID], { input }), { code: 1, match });

// Limits, with smaller constants in a copy.
const small = variant("small", { MAX_ARCHIVE: "2048", MAX_ENTRIES: "5", MAX_UNPACKED: "1000" });
const random = Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 7919) % 251));
expect("archive too large", run(small, ["apply", ID], { input: random }), {
  code: 1,
  match: /archive larger than 2048/,
});
const many = tarball("many", [
  ...base,
  ...Array.from({ length: 8 }, (_, i) => ({ name: `./f${i}.html`, data: "x" })),
]);
expect("too many entries", run(small, ["apply", ID], { input: many }), {
  code: 1,
  match: /more than 5 entries/,
});
const bomb = tarball("bomb", [...base, { name: "./zeros.bin", data: "0", repeat: 5000 }]);
expect("too many bytes unpacked", run(small, ["apply", ID], { input: bomb }), {
  code: 1,
  match: /more than 1000 bytes unpacked/,
});
expect("within the small limits", run(small, ["apply", ID], { input: tarball("valid", base) }), {
  code: 0,
  called: true,
});

// A second publish while one runs.
mkdirSync(WORK, { recursive: true });
const holder = spawnSync(
  "bash",
  ["-c", `exec 9>"${join(WORK, ".lock")}"; flock 9; bash "${helper}" rollback`],
  {
    encoding: "utf8",
    env: { PATH: process.env.PATH },
  },
);
cases++;
if (holder.status !== 1 || !/another publish is running/.test(holder.stderr))
  r.fail(SCRIPT, `a second run while the lock is held was not refused: ${holder.status} ${holder.stderr}`);

// The real build: every name in it must pass, or a publish would be refused.
if (existsSync(join(dist, "index.html"))) {
  const archive = join(tmp, "dist.tar.gz");
  const made = spawnSync(
    "tar",
    ["--sort=name", "--owner=0", "--group=0", "--numeric-owner", "-C", dist, "-czf", archive, "."],
    { encoding: "utf8" },
  );
  if (made.status !== 0) r.fail(dist, `could not archive: ${made.stderr}`);
  else
    expect("the real build", run(helper, ["apply", ID], { input: readFileSync(archive) }), {
      code: 0,
      called: true,
    });
} else r.fail(dist, "no build to try (run npm run build first)");

// The sudoers template: exactly the two commands, and visudo accepts it.
const sudoers = readFileSync(SUDOERS, "utf8");
const rules = sudoers.split("\n").filter((l) => l.trim() && !l.trim().startsWith("#"));
const expected =
  "@USER@ ALL=(root) NOPASSWD: /usr/local/sbin/goldbug-publish apply *, /usr/local/sbin/goldbug-publish rollback";
cases++;
if (rules.length !== 1 || rules[0] !== expected)
  r.fail(SUDOERS, `expected exactly one rule:\n    ${expected}\n  found:\n    ${rules.join("\n    ")}`);
const visudo = ["/usr/sbin/visudo", "/usr/bin/visudo", "/sbin/visudo"].find((p) => existsSync(p));
let visudoNote = "visudo not installed here, syntax not checked";
if (visudo) {
  const file = join(tmp, "sudoers");
  writeFileSync(file, sudoers.replaceAll("@USER@", "deployer"));
  const res = spawnSync(visudo, ["-cf", file], { encoding: "utf8" });
  if (res.status !== 0) r.fail(SUDOERS, `visudo -cf: ${res.stdout}${res.stderr}`);
  visudoNote = "visudo -cf accepts the sudoers file";
}

const leftovers = existsSync(WORK) ? readdirSync(WORK).filter((f) => f !== ".lock") : [];
if (leftovers.length) r.fail(WORK, `staging directories left behind: ${leftovers.join(", ")}`);
rmSync(tmp, { recursive: true, force: true });
r.done(
  `${cases} cases (${root ? "as root" : "as a normal user, root-only lines patched"}): arguments, hostile PATH, ${hostile.length} hostile archives, 3 limits, lock, the real build; ${visudoNote}`,
);
