// Shared by the terminal tools (new-content, edit-content) and the Gold-Bug
// Studio (tools/studio/): how a new content file looks, and how a changed
// page or project gets its `updated` day. Pure functions plus one
// write-if-absent; every result is validated with the schemas Astro uses.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { RESERVED_SLUGS, repoSlug, SLUG_RE, TOPIC_IDS } from "../src/lib/content-schemas.ts";
import { validateText } from "./content-validate.mjs";

/** A slug from a title: lower case, ASCII, words joined by "-", at most 80 characters. */
export function slugify(value) {
  return value
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/, "");
}

const yamlString = (s) => JSON.stringify(s);

/**
 * Text of a new post or project (draft: true, dated `today`). Throws with a
 * message for the user on a bad title, slug, topic or repository.
 * @param {{ type: "post" | "project", title: string, topic?: string, repo?: string, slug?: string }} input
 * @param {string} today Berlin calendar day (YYYY-MM-DD)
 * @returns {{ collection: "blog" | "projects", slug: string, text: string }}
 */
export function scaffold(input, today) {
  const { type } = input;
  if (type !== "post" && type !== "project") throw new Error(`Unknown type "${type}" (post or project).`);
  const title = (input.title ?? "").trim();
  if (!title) throw new Error("The title is empty.");
  if (title.length > 120) throw new Error("The title is longer than 120 characters.");
  const slug = input.slug || slugify(title);
  if (!SLUG_RE.test(slug))
    throw new Error(`Could not derive a usable slug from the title ("${slug}"); pass a slug.`);
  if (type === "post" && RESERVED_SLUGS.includes(slug))
    throw new Error(`"${slug}" is reserved (a topic or a path of the site); pass another slug.`);
  const topic = type === "post" ? (input.topic ?? TOPIC_IDS[0]) : undefined;
  if (topic && !TOPIC_IDS.includes(topic))
    throw new Error(`Unknown topic "${topic}". Known: ${TOPIC_IDS.join(", ")} (src/data/topics.ts)`);
  const repo = type === "project" ? input.repo : undefined;
  if (type === "project" && (!repo || !repoSlug.safeParse(repo).success))
    throw new Error(`"${repo ?? ""}" is not owner/name.`);

  const collection = type === "post" ? "blog" : "projects";
  const todo = "TODO: description (20–160 characters)";
  const lines =
    type === "post"
      ? [
          `title: ${yamlString(title)}`,
          `description: ${yamlString(todo)}`,
          `date: ${today}`,
          `topic: ${topic}`,
          "draft: true",
        ]
      : [
          `title: ${yamlString(title)}`,
          `summary: ${yamlString("TODO: one line for the portfolio table")}`,
          `repo: ${repo}`,
          "stack: []",
          `started: ${today}`,
          `updated: ${today}`,
          "draft: true",
        ];
  const body =
    type === "post"
      ? "Introduction.\n\n## Section\n\nText. Maths inline with $a^2 + b^2 = c^2$ or as a block:\n\n$$\n\\sum_{k=1}^{n} k = \\frac{n(n+1)}{2}\n$$\n"
      : "## What it is about\n\nWhich problem does the project solve?\n\n## Status\n\nWhat works, what is missing.\n";
  const text = `---\n${lines.join("\n")}\n---\n\n${body}`;
  const problems = validateText(collection, slug, text);
  if (problems.length) throw new Error(`the new file would not pass the schema:\n  ${problems.join("\n  ")}`);
  return { collection, slug, text };
}

/**
 * Writes a scaffolded file below `root` (the repository) unless a post or
 * project with that slug exists there or among the test fixtures.
 * @returns {string} the path written
 */
export function writeNew(root, { collection, slug, text }) {
  const roots = [
    join(root, "src/content", collection),
    ...(collection === "blog" ? [join(root, "tests/fixtures/blog")] : []),
  ];
  for (const dir of roots) {
    const file = join(dir, `${slug}.md`);
    if (existsSync(file)) throw new Error(`${file} already exists; nothing written. Pass another slug.`);
  }
  const file = join(root, "src/content", collection, `${slug}.md`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text, { flag: "wx" });
  return file;
}

/**
 * For pages and projects: `updated: <today>` when the text changed (the day
 * /about/ and the project pages show). Posts keep their dates.
 */
export function touchUpdated(collection, before, after, today) {
  if (collection === "blog" || before === after) return after;
  const fm = after.match(/^---\n([\s\S]*?)\n---/);
  if (!fm) return after;
  const yaml = /^updated:.*$/m.test(fm[1])
    ? fm[1].replace(/^updated:.*$/m, `updated: ${today}`)
    : `${fm[1]}\nupdated: ${today}`;
  return `---\n${yaml}\n---${after.slice(fm[0].length)}`;
}
