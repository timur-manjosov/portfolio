/**
 * Frontmatter schemas of the content collections, in one place for three
 * users: src/content.config.ts (Astro validates every file at build time),
 * the Node tools that write content (tools/new-content.mjs,
 * tools/edit-content.mjs) and the Gold-Bug Studio (tools/studio/), which
 * validate what they write with the same schemas.
 *
 * Plain TypeScript importing only `astro/zod`, so Node can load it directly.
 *
 * Layout on disk (English only since the Gold-Bug relaunch, R7-D2):
 *   src/content/blog/<slug>.md       articles   → /writing/<slug>/
 *   src/content/projects/<slug>.md   project texts → /work/<slug>/
 *   src/content/pages/<name>.md      about, now, contact, privacy
 */
import { z } from "astro/zod";

/** The four topics of /writing/<topic>/ (src/data/topics.ts has their labels). */
export const TOPIC_IDS = ["mathematics", "computer-science", "cryptography", "opinions"] as const;
export type TopicId = (typeof TOPIC_IDS)[number];

/** URL slugs that belong to the site itself: an article must not take one. */
export const RESERVED_SLUGS = [...TOPIC_IDS, "feed", "index", "page", "all"] as const;

/** Slugs: lowercase letters, digits and single dashes (also the Studio's rule). */
export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Editorial state of a text: written by the agent and awaiting Timur's review, or approved. */
const editorialStatus = z.enum(["draft-review", "ready"]).default("ready");

/** GitHub repository as owner/name. */
export const repoSlug = z
  .string()
  .regex(/^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/, "repo must look like owner/name");

export const blogSchema = z
  .object({
    title: z.string().min(1).max(120),
    description: z.string().min(20).max(300),
    date: z.coerce.date(),
    updated: z.coerce.date().optional(),
    topic: z.enum(TOPIC_IDS),
    draft: z.boolean().default(false),
    // Marks example/demo posts (test fixtures) so they are never mistaken for real ones.
    example: z.boolean().default(false),
    // Table of contents: `true`/`false` forces it, default is automatic.
    toc: z.boolean().optional(),
    status: editorialStatus,
  })
  .strict()
  .refine((d) => !d.updated || d.updated >= d.date, {
    message: "`updated` must not be earlier than `date`",
    path: ["updated"],
  });

export const projectSchema = z
  .object({
    title: z.string().min(1).max(80),
    /** One line for the portfolio table and the meta description. */
    summary: z.string().min(10).max(200),
    /** The public repository this text belongs to (joins the GitHub data). */
    repo: repoSlug,
    stack: z.array(z.string().min(1)).default([]),
    links: z
      .object({
        website: z.url().optional(),
        release: z.url().optional(),
      })
      .strict()
      .default({}),
    started: z.coerce.date().optional(),
    updated: z.coerce.date(),
    draft: z.boolean().default(false),
    status: editorialStatus,
  })
  .strict();

/** Standalone pages (about, now, contact, privacy). */
export const pageSchema = z
  .object({
    title: z.string().min(1).max(80),
    description: z.string().min(20).max(300),
    updated: z.coerce.date(),
    /** Short excerpt; the home page shows the one of /about/#now. */
    summary: z.string().optional(),
    status: editorialStatus,
    draft: z.boolean().default(false),
    noindex: z.boolean().default(false),
  })
  .strict();
