/**
 * /ledger.json: the whole article chain (src/lib/ledger.ts), so anyone can
 * recompute it from the twins (tests/ledger/verify_ledger.py does).
 */
import { SITE_URL } from "../data/site";
import { GENESIS, ledger } from "../lib/ledger";

export async function GET() {
  const blocks = await ledger();
  const body = {
    version: 1,
    algorithm:
      "h_i = SHA-256(h_{i-1} || d_i), d_i = SHA-256(twin bytes), h_-1 = 32 zero bytes, order (date, slug)",
    genesis: GENESIS,
    head: blocks.at(-1)?.hash ?? GENESIS,
    blocks: blocks.map((b) => ({
      index: b.index,
      slug: b.slug,
      title: b.title,
      date: b.date,
      url: `${SITE_URL}${b.url}`,
      twin: `${SITE_URL}${b.twin}`,
      digest: b.digest,
      prev: b.prev,
      hash: b.hash,
      ots: b.ots ? { url: `${SITE_URL}${b.ots.url}`, status: b.ots.status } : null,
    })),
  };
  return new Response(`${JSON.stringify(body, null, 1)}\n`, {
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}
