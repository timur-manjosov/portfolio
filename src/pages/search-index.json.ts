/**
 * Search index of the command palette. Built at build time; the browser
 * fetches it from this origin only when someone opens the palette and types.
 * Short keys keep it small.
 */
import { allRoutes, plainText } from "../lib/routes";

export async function GET() {
  const routes = (await allRoutes()).filter(
    (r) => !r.noindex && (r.kind === "post" || r.kind === "project" || r.kind === "page"),
  );
  const docs = routes.map((r) => ({
    u: r.url,
    k: r.kind,
    t: r.title,
    d: r.description,
    x: plainText(r.body),
  }));
  return new Response(JSON.stringify(docs), {
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}
