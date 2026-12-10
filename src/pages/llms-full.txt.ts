/**
 * llms-full.txt: every published article in full as Markdown (the twins of
 * src/lib/markdown-twin.ts, newest first), without navigation. Drafts and
 * scheduled articles never appear (allTwins skips them).
 */
import { profile } from "../data/site";
import { allTwins } from "../lib/markdown-twin";

export async function GET() {
  const posts = (await allTwins())
    .filter((t) => t.kind === "post")
    .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "") || a.slug.localeCompare(b.slug));
  const body = [
    `# ${profile.name}: all articles in full`,
    "",
    `> ${profile.summary}`,
    "",
    `${posts.length} articles, each as published, separated by a line of five equals signs. The overview of the site is /llms.txt.`,
    "",
    ...posts.flatMap((t) => ["=====", "", t.markdown.trim(), ""]),
  ].join("\n");
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
