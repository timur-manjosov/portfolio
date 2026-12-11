/**
 * Markdown twins (llmstxt.org): every content page is also published as
 * plain Markdown at `<page URL>index.md`, linked from the page with
 * `<link rel="alternate" type="text/markdown">`. Articles, project pages
 * and About have one; legal pages and contact do not (their text depends
 * on private data, and they are not content).
 *
 * The twin is the Markdown source as written, with a small header (title,
 * URL, dates, language, author), HTML comments removed and site-relative
 * links made absolute, so it stands on its own outside the site. Formulas
 * stay TeX.
 *
 * An article's twin is also what the ledger hashes (src/lib/ledger.ts): it
 * must be byte-for-byte deterministic. It depends only on the source file
 * and the constants below, never on the build time
 * (tests/ledger/test_ledger.py builds twice and compares).
 */
import { aboutExtra, person, SITE_URL } from "../data/site";
import { allPosts, allProjects, isHidden, page, postUrl, projectUrl } from "./content";
import { isoDate } from "./format";

export interface Twin {
  /** HTML page URL (path). */
  url: string;
  slug: string;
  kind: "post" | "project" | "page";
  title: string;
  /** Article date (YYYY-MM-DD), posts only. */
  date?: string | undefined;
  markdown: string;
}

/** The twin's path for a page path ending in "/". */
export const twinPath = (url: string) => `${url}index.md`;

const yaml = (s: string) => JSON.stringify(s);

/** An inline SVG figure as words: its <title> and <desc> (both are required by the image policy). */
function svgText(svg: string): string {
  const pick = (tag: string) =>
    svg
      .match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`))?.[1]
      ?.replace(/\s+/g, " ")
      .trim();
  const parts = [pick("title"), pick("desc")].filter(Boolean).join(". ");
  return `*[Figure: ${parts}]*`;
}

/** Site-relative links and images → absolute; comments and formula
 *  descriptions out; images and inline SVG figures become their text
 *  alternative, figure captions stay. */
export function standalone(body: string): string {
  return (
    body
      .replace(/\r\n?/g, "\n")
      .replace(/<!--[\s\S]*?-->\n?/g, "")
      // A formula's spoken description ("$tex %% words$", rehype-temml) is
      // for screen readers; the twin keeps plain TeX.
      .replace(/\s*(?<!\\)%%[^$\n]*(?=\$)/g, "")
      .replace(/<svg\b[\s\S]*?<\/svg>/g, (svg) => svgText(svg))
      .replace(/<figcaption[^>]*>([\s\S]*?)<\/figcaption>/g, (_, c: string) => `\n\n${c.trim()}`)
      .replace(/<\/?figure[^>]*>/g, "")
      .replace(/!\[([^\]]*)\]\((?!https?:)[^)]*\)/g, (_, alt: string) => `*[Image: ${alt}]*`)
      .replace(/\]\((\/[^)\s]*)\)/g, (_, path: string) => `](${SITE_URL}${path})`)
      .replace(/[ \t]+$/gm, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
  );
}

function render(o: {
  url: string;
  title: string;
  description: string;
  date?: Date | undefined;
  updated?: Date | undefined;
  body: string;
}): string {
  const head = [
    "---",
    `title: ${yaml(o.title)}`,
    `url: ${SITE_URL}${o.url}`,
    ...(o.date ? [`date: ${isoDate(o.date)}`] : []),
    ...(o.updated ? [`updated: ${isoDate(o.updated)}`] : []),
    "language: en",
    `author: ${yaml(person.name)}`,
    `description: ${yaml(o.description)}`,
    "---",
  ];
  return `${head.join("\n")}\n\n# ${o.title}\n\n${standalone(o.body)}\n`;
}

/** The article twin alone (the ledger and the studio use it). */
export function postTwin(p: {
  slug: string;
  data: { title: string; description: string; date: Date; updated?: Date | undefined };
  body?: string | undefined;
}): string {
  return render({
    url: postUrl(p),
    title: p.data.title,
    description: p.data.description,
    date: p.data.date,
    updated: p.data.updated,
    body: p.body ?? "",
  });
}

/** All twins of the build (hidden posts never). */
export async function allTwins(): Promise<Twin[]> {
  const [posts, projects, about, now] = await Promise.all([
    allPosts(),
    allProjects(),
    page("about"),
    page("now"),
  ]);
  const twins: Twin[] = [];
  for (const p of posts) {
    if (isHidden(p)) continue;
    twins.push({
      url: postUrl(p),
      slug: p.slug,
      kind: "post",
      title: p.data.title,
      date: isoDate(p.data.date),
      markdown: postTwin(p),
    });
  }
  for (const p of projects) {
    const url = projectUrl(p);
    twins.push({
      url,
      slug: p.slug,
      kind: "project",
      title: p.data.title,
      markdown: render({
        url,
        title: p.data.title,
        description: p.data.summary,
        updated: p.data.updated,
        body: p.body ?? "",
      }),
    });
  }
  if (about && !about.data.noindex) {
    // About carries the now section and the private addition, as on the page.
    const nowPart = now
      ? `\n\n## Now\n\n*Updated ${isoDate(now.data.updated ?? new Date(0))}.*\n\n${now.body ?? ""}`
      : "";
    const extra = aboutExtra ? `\n\n${aboutExtra}` : "";
    twins.push({
      url: "/about/",
      slug: "about",
      kind: "page",
      title: about.data.title,
      markdown: render({
        url: "/about/",
        title: about.data.title,
        description: about.data.description,
        updated: about.data.updated,
        body: `${about.body ?? ""}${extra}${nowPart}`,
      }),
    });
  }
  return twins;
}
