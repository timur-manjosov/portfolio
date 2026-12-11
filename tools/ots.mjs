// OpenTimestamps proofs for the article ledger (R7 §7).
//
//   node tools/ots.mjs status  [--dist dist]   which article has which proof
//   node tools/ots.mjs stamp   [--dist dist]   stamp every article whose current text has no proof
//   node tools/ots.mjs upgrade                 upgrade pending proofs; mark those with a
//                                              Bitcoin attestation as confirmed
//
// A proof is for the exact bytes of an article's Markdown twin (d_i of the
// ledger), stored as timestamps/<slug>/<first 16 hex of d_i>.md.ots and
// listed in timestamps/stamps.json ("<slug>/<file>" → stamp day, status).
// The build publishes every proof and links the one that matches the current
// text (src/lib/ledger.ts). `stamp` reads the twins from a build, so build
// first (npm run build).
//
// Needs the `ots` client (pip install opentimestamps-client; OTS_BIN
// overrides the command) and network access to the public calendars.
// Errors never block: `stamp` and `upgrade` print a warning per article and
// exit 0, so publishing goes on without a proof (brief §7). Only usage
// errors and a twin that does not match its ledger digest exit non-zero.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs, promisify } from "node:util";
import { berlinDay } from "../src/lib/schedule.ts";

const run = promisify(execFile);
const OTS = process.env.OTS_BIN || "ots";
const MAGIC = Buffer.from("004f70656e54696d657374616d7073000050726f6f6600bf89e2e884e89294", "hex");
/** Attestation tag of a Bitcoin block header (opentimestamps/core/notary.py). */
const BITCOIN_TAG = Buffer.from("0588960d73d71901", "hex");
const KEY_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*\/[0-9a-f]{16}\.md\.ots$/;

/** The SHA-256 a detached proof commits to, or null if it is not a v1 SHA-256 proof. */
export function proofDigest(bytes) {
  if (bytes.length < MAGIC.length + 34 || !bytes.subarray(0, MAGIC.length).equals(MAGIC)) return null;
  if (bytes[MAGIC.length] !== 1 || bytes[MAGIC.length + 1] !== 0x08) return null;
  return bytes.subarray(MAGIC.length + 2, MAGIC.length + 34).toString("hex");
}

/** Whether a proof carries a Bitcoin block header attestation (= confirmed). */
export const isConfirmed = (bytes) => bytes.includes(BITCOIN_TAG);

function readStamps(dir) {
  const file = join(dir, "stamps.json");
  if (!existsSync(file)) return {};
  const raw = JSON.parse(readFileSync(file, "utf8"));
  for (const key of Object.keys(raw)) if (!KEY_RE.test(key)) throw new Error(`${file}: bad key ${key}`);
  return raw;
}

function writeStamps(dir, stamps) {
  const sorted = Object.fromEntries(
    Object.keys(stamps)
      .sort()
      .map((k) => [k, stamps[k]]),
  );
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "stamps.json"), `${JSON.stringify(sorted, null, 2)}\n`);
}

/** Ledger blocks of a build with their twin bytes, each checked against its digest. */
function blocks(dist) {
  const file = join(dist, "ledger.json");
  if (!existsSync(file)) throw new Error(`${file} not found: build first (npm run build)`);
  const ledger = JSON.parse(readFileSync(file, "utf8"));
  return ledger.blocks.map((b) => {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(b.slug) || !/^[0-9a-f]{64}$/.test(b.digest))
      throw new Error(`${file}: bad block ${b.index}`);
    const twin = readFileSync(join(dist, new URL(b.twin).pathname));
    const digest = createHash("sha256").update(twin).digest("hex");
    if (digest !== b.digest) throw new Error(`${b.slug}: twin in ${dist} does not match its ledger digest`);
    const name = `${digest.slice(0, 16)}.md.ots`;
    return { slug: b.slug, digest, twin, name, key: `${b.slug}/${name}` };
  });
}

async function stamp(dist, dir) {
  const stamps = readStamps(dir);
  let made = 0;
  let failed = 0;
  for (const b of blocks(dist)) {
    const target = join(dir, b.slug, b.name);
    if (existsSync(target)) continue;
    const work = mkdtempSync(join(tmpdir(), "ots-"));
    try {
      const md = join(work, b.name.replace(/\.ots$/, ""));
      writeFileSync(md, b.twin);
      await run(OTS, ["stamp", md], { timeout: 120_000 });
      const proof = readFileSync(`${md}.ots`);
      if (proofDigest(proof) !== b.digest) throw new Error("the proof is not for this text");
      mkdirSync(join(dir, b.slug), { recursive: true });
      writeFileSync(target, proof);
      stamps[b.key] = {
        stamped: berlinDay(new Date()),
        status: isConfirmed(proof) ? "confirmed" : "pending",
      };
      writeStamps(dir, stamps);
      console.log(`  stamped ${b.key}`);
      made++;
    } catch (error) {
      console.warn(
        `  warning: ${b.slug} not stamped: ${(error.stderr || error.message || error).toString().trim()}`,
      );
      failed++;
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  }
  console.log(
    `ots stamp: ${made} new proof(s)${failed ? `, ${failed} failed (publishing goes on without them)` : ""}`,
  );
}

async function upgrade(dir) {
  const stamps = readStamps(dir);
  let confirmed = 0;
  let pending = 0;
  for (const [key, info] of Object.entries(stamps)) {
    if (info.status !== "pending") continue;
    const file = join(dir, key);
    if (!existsSync(file)) {
      console.warn(`  warning: ${key} is listed but missing`);
      continue;
    }
    // Upgrade a copy: `ots upgrade` leaves FILE.bak behind, and a failed run
    // must not touch the proof that is already published.
    const work = mkdtempSync(join(tmpdir(), "ots-"));
    try {
      const copy = join(work, "proof.ots");
      copyFileSync(file, copy);
      const before = proofDigest(readFileSync(file));
      try {
        await run(OTS, ["upgrade", copy], { timeout: 120_000 });
      } catch (error) {
        // Still pending is no error worth more than a note; the copy decides.
        if (!existsSync(copy)) throw error;
      }
      const after = readFileSync(copy);
      if (proofDigest(after) !== before) throw new Error("the upgraded proof is for another text");
      if (isConfirmed(after)) {
        writeFileSync(file, after);
        stamps[key] = { ...info, status: "confirmed" };
        writeStamps(dir, stamps);
        console.log(`  confirmed ${key}`);
        confirmed++;
      } else pending++;
    } catch (error) {
      console.warn(
        `  warning: ${key} not upgraded: ${(error.stderr || error.message || error).toString().trim()}`,
      );
      pending++;
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  }
  console.log(`ots upgrade: ${confirmed} confirmed, ${pending} still pending`);
}

function status(dist, dir) {
  const stamps = readStamps(dir);
  for (const b of blocks(dist)) {
    const info = stamps[b.key];
    const state = existsSync(join(dir, b.slug, b.name)) ? (info?.status ?? "unlisted") : "no proof";
    console.log(`  ${b.digest.slice(0, 8)}  ${state.padEnd(9)}  ${b.slug}`);
  }
}

async function main() {
  const { values, positionals } = parseArgs({
    options: {
      dist: { type: "string", default: "dist" },
      timestamps: { type: "string", default: "timestamps" },
    },
    allowPositionals: true,
    strict: true,
  });
  const [command, ...rest] = positionals;
  if (rest.length || !["status", "stamp", "upgrade"].includes(command ?? "")) {
    console.error("usage: node tools/ots.mjs status|stamp|upgrade [--dist dist] [--timestamps timestamps]");
    process.exit(2);
  }
  if (command === "status") status(values.dist, values.timestamps);
  else if (command === "stamp") await stamp(values.dist, values.timestamps);
  else await upgrade(values.timestamps);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(`✗ ots: ${error.message}`);
    process.exit(1);
  });
}
