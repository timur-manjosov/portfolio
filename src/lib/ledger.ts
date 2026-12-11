/**
 * The article ledger (R7 §7). Every published article is a block:
 *
 *   d_i = SHA-256(bytes of its Markdown twin, exactly as served)
 *   h_-1 = 32 zero bytes
 *   h_i = SHA-256(h_{i-1} ‖ d_i)      (raw bytes, 64 in, 32 out)
 *
 * in order of (date, slug) ascending. The site shows the first 8 hex
 * characters of h_i; /ledger.json lists all of it, and
 * tests/ledger/verify_ledger.py recomputes it from dist/ independently.
 *
 * What it shows: text and hashes belong together and the order is fixed.
 * Whoever controls the server could recompute the chain; the OpenTimestamps
 * proof of d_i (timestamps/) is what anchors a text in time.
 */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { allTwins } from "./markdown-twin";

/** Code-point comparison (deterministic, like Python's sorted()). */
const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export const GENESIS = "0".repeat(64);

export interface Block {
  index: number;
  slug: string;
  title: string;
  date: string;
  url: string;
  twin: string;
  /** SHA-256 of the twin bytes (hex). */
  digest: string;
  prev: string;
  hash: string;
  ots: { url: string; status: "pending" | "confirmed"; stamped: string } | null;
}

const sha256 = (data: Buffer | string) => createHash("sha256").update(data).digest();

/** One chain step over raw bytes. */
export function chain(prevHex: string, digestHex: string): string {
  return sha256(Buffer.concat([Buffer.from(prevHex, "hex"), Buffer.from(digestHex, "hex")])).toString("hex");
}

export const digestOf = (markdown: string): string => sha256(Buffer.from(markdown, "utf8")).toString("hex");

/** timestamps/ of the repository; LEDGER_TIMESTAMPS points test builds elsewhere (a release refuses it). */
export const TIMESTAMPS = resolve(process.cwd(), process.env.LEDGER_TIMESTAMPS || "timestamps");

interface StampInfo {
  stamped: string;
  status: "pending" | "confirmed";
}

/** timestamps/stamps.json, written by tools/ots.mjs: "<slug>/<file>" → stamp day and status. */
function stamps(): Record<string, StampInfo> {
  const file = join(TIMESTAMPS, "stamps.json");
  if (!existsSync(file)) return {};
  const raw = JSON.parse(readFileSync(file, "utf8")) as Record<string, StampInfo>;
  for (const [key, v] of Object.entries(raw)) {
    if (!/^[a-z0-9-]+\/[0-9a-f]{16}\.md\.ots$/.test(key))
      throw new Error(`timestamps/stamps.json: bad key ${key}`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v.stamped) || (v.status !== "pending" && v.status !== "confirmed"))
      throw new Error(`timestamps/stamps.json: bad entry for ${key}`);
  }
  return raw;
}

/**
 * The OpenTimestamps proof for exactly this text, if one exists:
 * timestamps/<slug>/<first 16 hex of d>.md.ots, with its stamp day and
 * status (pending until `ots upgrade` found the Bitcoin attestation).
 */
function proofFor(slug: string, digest: string): Block["ots"] {
  const name = `${digest.slice(0, 16)}.md.ots`;
  if (!existsSync(join(TIMESTAMPS, slug, name))) return null;
  const info = stamps()[`${slug}/${name}`];
  if (!info) throw new Error(`timestamps/${slug}/${name} has no entry in timestamps/stamps.json`);
  return { url: `/timestamps/${slug}/${name}`, status: info.status, stamped: info.stamped };
}

let cached: Promise<Block[]> | undefined;

export function ledger(): Promise<Block[]> {
  cached ??= (async () => {
    const posts = (await allTwins())
      .filter((t) => t.kind === "post" && t.date)
      // Code-point order, not localeCompare: ICU collation ignores "-" and
      // differs between machines; the Python verifier sorts the same way.
      .sort((a, b) => cmp(a.date ?? "", b.date ?? "") || cmp(a.slug, b.slug));
    let prev = GENESIS;
    return posts.map((t, index) => {
      const digest = digestOf(t.markdown);
      const hash = chain(prev, digest);
      const block: Block = {
        index,
        slug: t.slug,
        title: t.title,
        date: t.date ?? "",
        url: t.url,
        twin: `${t.url}index.md`,
        digest,
        prev,
        hash,
        ots: proofFor(t.slug, digest),
      };
      prev = hash;
      return block;
    });
  })();
  return cached;
}

/** Proof files that exist in timestamps/ (all of them are published; only the current one is linked). */
export function proofFiles(): { slug: string; name: string }[] {
  if (!existsSync(TIMESTAMPS)) return [];
  return readdirSync(TIMESTAMPS, { withFileTypes: true })
    .filter((d) => d.isDirectory() && /^[a-z0-9-]+$/.test(d.name))
    .flatMap((d) =>
      readdirSync(join(TIMESTAMPS, d.name))
        .filter((f) => /^[0-9a-f]{16}\.md\.ots$/.test(f))
        .map((name) => ({ slug: d.name, name })),
    );
}

export const short = (hex: string): string => hex.slice(0, 8);
