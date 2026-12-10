import { SITE_URL } from "../data/site";
import { isoDate } from "../lib/format";
import { allRoutes } from "../lib/routes";

const xmlEscape = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Sitemap of every indexable URL with its last change. */
export async function GET() {
  const routes = (await allRoutes()).filter((r) => !r.noindex);
  const abs = (path: string) => xmlEscape(new URL(path, SITE_URL).href);
  const urls = routes.map((r) => {
    const lastmod = r.lastmod ? `<lastmod>${isoDate(r.lastmod)}</lastmod>` : "";
    return `<url><loc>${abs(r.url)}</loc>${lastmod}</url>`;
  });
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
  return new Response(xml, { headers: { "Content-Type": "application/xml; charset=utf-8" } });
}
