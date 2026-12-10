/**
 * One registry of every public URL. Used by sitemap.xml, llms.txt and the
 * search index, so they cannot disagree with each other or with the pages.
 * A new page type needs an entry here.
 */
import { profile } from "../data/site";
import { TOPICS } from "../data/topics";
import { t } from "../text";
import { allPosts, allProjects, isHidden, page, postUrl, projectUrl, topicUrl } from "./content";

export type RouteKind = "home" | "listing" | "page" | "post" | "project";

export interface RouteEntry {
  url: string;
  kind: RouteKind;
  title: string;
  description: string;
  lastmod?: Date | undefined;
  noindex?: boolean;
  /** Raw Markdown body, for the search index. */
  body?: string | undefined;
}

const newest = (dates: (Date | undefined)[]) => {
  const ds = dates.filter((d): d is Date => Boolean(d));
  return ds.length ? new Date(Math.max(...ds.map((d) => d.valueOf()))) : undefined;
};

export async function allRoutes(): Promise<RouteEntry[]> {
  const [posts, projects, about, now, contact, privacy] = await Promise.all([
    allPosts(),
    allProjects(),
    page("about"),
    page("now"),
    page("contact"),
    page("privacy"),
  ]);
  const postDates = posts.filter((p) => !isHidden(p)).map((p) => p.data.updated ?? p.data.date);
  const projectDates = projects.map((p) => p.data.updated);
  const routes: RouteEntry[] = [
    {
      url: "/",
      kind: "home",
      title: t["site.homeTitle"],
      description: profile.summary,
      lastmod: newest([...postDates, ...projectDates, now?.data.updated]),
    },
    {
      url: "/work/",
      kind: "listing",
      title: t["work.pageTitle"],
      description: t["work.description"],
      lastmod: newest(projectDates),
    },
    {
      url: "/writing/",
      kind: "listing",
      title: t["writing.pageTitle"],
      description: t["writing.description"],
      lastmod: newest(postDates),
    },
  ];
  for (const topic of TOPICS) {
    const inTopic = posts.filter((p) => p.data.topic === topic.id && !isHidden(p));
    routes.push({
      url: topicUrl(topic.id),
      kind: "listing",
      title: `${topic.label} · ${t["writing.pageTitle"]}`,
      description: topic.description,
      lastmod: newest(inTopic.map((p) => p.data.updated ?? p.data.date)),
    });
  }
  if (about)
    routes.push({
      url: "/about/",
      kind: "page",
      title: about.data.title,
      description: about.data.description,
      lastmod: newest([about.data.updated, now?.data.updated]),
      body: `${about.body ?? ""}\n\n${now?.body ?? ""}`,
    });
  if (contact)
    routes.push({
      url: "/contact/",
      kind: "page",
      title: contact.data.title,
      description: contact.data.description,
      lastmod: contact.data.updated,
      body: contact.body,
    });
  if (privacy)
    routes.push({
      url: "/privacy/",
      kind: "page",
      title: privacy.data.title,
      description: privacy.data.description,
      lastmod: privacy.data.updated,
      body: privacy.body,
    });
  for (const p of projects) {
    routes.push({
      url: projectUrl(p),
      kind: "project",
      title: p.data.title,
      description: p.data.summary,
      lastmod: p.data.updated,
      noindex: p.data.draft,
      body: p.body,
    });
  }
  for (const p of posts) {
    routes.push({
      url: postUrl(p),
      kind: "post",
      title: p.data.title,
      description: p.data.description,
      lastmod: p.data.updated ?? p.data.date,
      noindex: isHidden(p),
      body: p.body,
    });
  }
  return routes;
}

/** Markdown → rough plain text for the search index and llms.txt. */
export function plainText(markdown: string | undefined): string {
  return (markdown ?? "")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/```[^\n]*\n/g, " ")
    .replace(/```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[\^\d+\]:?/g, " ")
    .replace(/[#>*_`|~]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
