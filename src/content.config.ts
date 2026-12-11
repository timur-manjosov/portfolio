/**
 * Content collections. Every Markdown file is validated at build time; a
 * missing date, an unknown topic or a typo in a field name fails
 * `astro build`. Schemas: src/lib/content-schemas.ts.
 *
 * Layout: src/content/<collection>/<slug>.md (English only, R7-D2).
 */
import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { blogSchema, pageSchema, projectSchema } from "./lib/content-schemas";

/**
 * Test fixtures (tests/fixtures/blog/<slug>.md): example posts that
 * exercise maths, code, footnotes, drafts and scheduling. They are loaded
 * only when CONTENT_FIXTURES=1, which tools/build.mjs sets for `--fixtures`
 * (test builds) and refuses in release mode. The production and release
 * builds never see them (tools/check-fixtures.mjs).
 */
const WITH_FIXTURES = process.env.CONTENT_FIXTURES === "1";
const BLOG_DIRS = ["src/content/blog", ...(WITH_FIXTURES ? ["tests/fixtures/blog"] : [])];

const blog = defineCollection({
  loader: glob({
    pattern: BLOG_DIRS.map((d) => `${d}/*.md`),
    base: ".",
    generateId: ({ entry }) => {
      const dir = BLOG_DIRS.find((d) => entry.startsWith(`${d}/`));
      if (!dir) throw new Error(`blog entry outside the content folders: ${entry}`);
      return entry.slice(dir.length + 1).replace(/\.md$/, "");
    },
  }),
  schema: blogSchema,
});

const projects = defineCollection({
  loader: glob({ pattern: "*.md", base: "./src/content/projects" }),
  schema: projectSchema,
});

/** Standalone pages (about, now, contact, privacy). */
const pages = defineCollection({
  loader: glob({ pattern: "*.md", base: "./src/content/pages" }),
  schema: pageSchema,
});

export const collections = { blog, projects, pages };
