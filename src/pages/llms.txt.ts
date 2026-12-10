/**
 * llms.txt after the llmstxt.org format (read 2026-11-17): H1 with the name,
 * a blockquote with the summary, free text without headings, then H2
 * sections of links with one sentence each; "Optional" holds what can be
 * skipped. Every value comes from the content or from src/data/site.ts;
 * drafts and scheduled articles never appear (routes filter them).
 */
import { accounts, person, profile, SITE_URL } from "../data/site";
import { allRoutes, type RouteEntry } from "../lib/routes";

export async function GET() {
  const routes = (await allRoutes()).filter((r) => !r.noindex);
  const abs = (p: string) => new URL(p, SITE_URL).href;
  const entry = (r: RouteEntry) => `- [${r.title}](${abs(r.url)}): ${r.description}`;
  const of = (kind: RouteEntry["kind"]) => routes.filter((r) => r.kind === kind);
  const at = (url: string) => routes.filter((r) => r.url === url).map(entry);
  const section = (heading: string, items: string[]) => (items.length ? [heading, "", ...items, ""] : []);

  const lines = [
    `# ${person.name}`,
    "",
    `> ${profile.summary}`,
    "",
    `${profile.role}. The site is in English. Every article, every project page and the About page are also available as Markdown: append \`index.md\` to the page URL. Articles form a hash chain (${abs("/ledger.json")}).`,
    "",
    `- Studies: ${profile.study}, ${person.university.name}; ${profile.focus}`,
    `- Programming languages, most used first: ${person.programmingLanguages.join(", ")}`,
    ...accounts.map((a) => `- ${a.label}: ${a.url}`),
    "",
    ...section("## About", [...at("/about/"), ...at("/contact/")]),
    ...section("## Projects", of("project").map(entry)),
    ...section("## Articles", of("post").map(entry)),
    ...section("## Optional", [
      `- [All articles in full](${abs("/llms-full.txt")}): every published article as Markdown in one file`,
      `- [Writing](${abs("/writing/")}): all articles by topic, with RSS at ${abs("/feed.xml")}`,
      `- [Work](${abs("/work/")}): every project with its commit activity of the last 26 weeks`,
      `- [Sitemap](${abs("/sitemap.xml")}): every public URL with its last change`,
    ]),
  ];
  return new Response(`${lines.join("\n").trimEnd()}\n`, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
