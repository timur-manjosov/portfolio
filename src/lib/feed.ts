import { render } from "astro:content";
import rss from "@astrojs/rss";
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { SITE_URL } from "../data/site";
import { topicOf } from "../data/topics";
import { type Post, postUrl } from "./content";

interface FeedOptions {
  title: string;
  description: string;
  /** Path of the feed itself, for the atom:self link. */
  selfPath: string;
  /** Page the channel links to. */
  sitePath: string;
  posts: Post[];
}

let container: AstroContainer | undefined;

/**
 * Full text of an article for <content:encoded>: the rendered body,
 * standalone outside the site. Heading anchors and the written "scroll the
 * table" hints go (feed readers neither scroll nor need them), site-relative
 * URLs become absolute, focusable scroll boxes lose tabindex.
 */
export function feedHtml(html: string): string {
  return html
    .replace(/<a class="heading-anchor"[^>]*>[\s\S]*?<\/a>/g, "")
    .replace(/<p class="table-hint"[^>]*>[\s\S]*?<\/p>/g, "")
    .replace(/ tabindex="0"/g, "")
    .replace(/ (href|src)="\/(?!\/)/g, ` $1="${SITE_URL}/`);
}

async function fullText(p: Post): Promise<string> {
  container ??= await AstroContainer.create();
  const { Content } = await render(p);
  return feedHtml(await container.renderToString(Content));
}

/** RSS 2.0 feed with full text. */
export async function writingFeed(o: FeedOptions): Promise<Response> {
  const content = await Promise.all(o.posts.map(fullText));
  const self = new URL(o.selfPath, SITE_URL).href;
  return rss({
    title: o.title,
    description: o.description,
    site: `${SITE_URL}${o.sitePath}`,
    trailingSlash: true,
    xmlns: { atom: "http://www.w3.org/2005/Atom", dc: "http://purl.org/dc/elements/1.1/" },
    customData: [
      "<language>en</language>",
      `<atom:link href="${self}" rel="self" type="application/rss+xml"/>`,
    ].join(""),
    items: o.posts.map((p, i) => ({
      title: p.data.title,
      link: postUrl(p),
      pubDate: p.data.date,
      description: p.data.description,
      content: content[i],
      categories: [topicOf(p.data.topic).label],
      // RSS <author> must be an e-mail address; dc:creator takes a name.
      customData: "<dc:creator>Timur Manjosov</dc:creator>",
    })),
  });
}
