import { type CollectionEntry, getCollection } from "astro:content";
import { RESERVED_SLUGS, SLUG_RE } from "./content-schemas";
import { isScheduled, resolveBuildDay } from "./schedule";

/**
 * Drafts (`draft: true`) are visible in `astro dev` and in
 * `npm run build:drafts` (SHOW_DRAFTS=1), never in the production build.
 * The same goes for scheduled posts (date after the build day).
 */
export const SHOW_DRAFTS = import.meta.env.DEV || process.env.SHOW_DRAFTS === "1";

/** Calendar day of this build in Europe/Berlin (BUILD_DATE overrides it in tests). */
export const BUILD_DAY = resolveBuildDay();

export type Post = CollectionEntry<"blog"> & { slug: string; scheduled: boolean };
export type Project = CollectionEntry<"projects"> & { slug: string };
export type Page = CollectionEntry<"pages"> & { slug: string };

function checkSlug(collection: string, id: string): string {
  if (!SLUG_RE.test(id))
    throw new Error(
      `Content file "${collection}/${id}" has an invalid name: use lowercase letters, digits and dashes (src/content/${collection}/<slug>.md).`,
    );
  if (collection === "blog" && (RESERVED_SLUGS as readonly string[]).includes(id))
    throw new Error(
      `Article slug "${id}" is reserved (a topic or a site path under /writing/); rename src/content/blog/${id}.md.`,
    );
  return id;
}

/** Not public in a production build: a draft or a scheduled post. */
export function isHidden(p: { data: { draft: boolean }; scheduled?: boolean }): boolean {
  return p.data.draft || Boolean(p.scheduled);
}

/** Every article, newest first (drafts and scheduled ones only in draft builds). */
export async function allPosts(): Promise<Post[]> {
  const all = await getCollection("blog");
  return all
    .map((e) => ({
      ...e,
      slug: checkSlug("blog", e.id),
      scheduled: isScheduled(e.data.date, BUILD_DAY),
    }))
    .filter((p) => SHOW_DRAFTS || !isHidden(p))
    .sort(
      // Newest first: exactly the reverse of the ledger order (date, slug),
      // slugs compared by code point (src/lib/ledger.ts).
      (a, b) =>
        b.data.date.valueOf() - a.data.date.valueOf() || (a.slug < b.slug ? 1 : a.slug > b.slug ? -1 : 0),
    );
}

/** Published project texts (drafts only in draft builds). */
export async function allProjects(): Promise<Project[]> {
  const all = await getCollection("projects");
  return all
    .map((e) => ({ ...e, slug: checkSlug("projects", e.id) }))
    .filter((p) => SHOW_DRAFTS || !p.data.draft);
}

export async function allPages(): Promise<Page[]> {
  const all = await getCollection("pages");
  return all
    .map((e) => ({ ...e, slug: checkSlug("pages", e.id) }))
    .filter((p) => SHOW_DRAFTS || !p.data.draft);
}

export async function page(name: string): Promise<Page | undefined> {
  return (await allPages()).find((p) => p.slug === name);
}

/** Words of a Markdown body (code and math count as words). */
export function wordCount(body: string | undefined): number {
  return (body ?? "")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/\]\([^)\s]*\)/g, "]")
    .split(/\s+/)
    .filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

/** Reading time in minutes at ~220 words per minute. */
export function readingTime(body: string | undefined): number {
  return Math.max(1, Math.round(wordCount(body) / 220));
}

export const postUrl = (p: { slug: string }): string => `/writing/${p.slug}/`;
export const projectUrl = (p: { slug: string }): string => `/work/${p.slug}/`;
export const topicUrl = (id: string): string => `/writing/${id}/`;
