/**
 * OpenTimestamps proofs (R7 §7), copied from timestamps/<slug>/ into the
 * build. Every proof stays published; the article links only the one that
 * matches its current text (src/lib/ledger.ts).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { APIRoute } from "astro";
import { proofFiles } from "../../../lib/ledger";

export function getStaticPaths() {
  return proofFiles().map((f) => ({ params: { slug: f.slug, file: f.name } }));
}

export const GET: APIRoute = ({ params }) => {
  const bytes = readFileSync(join(process.cwd(), "timestamps", String(params.slug), String(params.file)));
  return new Response(bytes, { headers: { "Content-Type": "application/octet-stream" } });
};
