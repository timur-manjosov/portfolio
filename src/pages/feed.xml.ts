import { allPosts, isHidden } from "../lib/content";
import { writingFeed } from "../lib/feed";
import { t } from "../text";

/** Full-text RSS of every published article. */
export async function GET() {
  const posts = (await allPosts()).filter((p) => !isHidden(p));
  return writingFeed({
    title: `Timur Manjosov – ${t["writing.pageTitle"]}`,
    description: t["writing.description"],
    selfPath: "/feed.xml",
    sitePath: "/writing/",
    posts,
  });
}
