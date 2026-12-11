// Validates a content file with the same schemas Astro uses
// (src/lib/content-schemas.ts), for tools that write content (new-content,
// edit-content, the Gold-Bug Studio) and their tests.
//
//   import { validateContent } from "./content-validate.mjs";
//   validateContent("src/content/blog/x.md")  → [] or a list of problems
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { parse as parseYaml } from "yaml";
import {
  blogSchema,
  pageSchema,
  projectSchema,
  RESERVED_SLUGS,
  SLUG_RE,
} from "../src/lib/content-schemas.ts";

/** Splits "---\n<yaml>\n---\n<body>"; throws without frontmatter. */
export function splitFrontmatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) throw new Error("no frontmatter");
  return { yaml: m[1], body: m[2] };
}

/** Problems with a file's text for a collection, empty if valid. */
export function validateText(collection, slug, text, where = `${collection}/${slug}.md`) {
  const problems = [];
  if (!SLUG_RE.test(slug)) problems.push(`${where}: slug "${slug}" is not [a-z0-9] words joined by "-"`);
  if (collection === "blog" && RESERVED_SLUGS.includes(slug))
    problems.push(`${where}: slug "${slug}" is reserved (topic or site path)`);
  let data;
  try {
    data = parseYaml(splitFrontmatter(text).yaml) ?? {};
  } catch (e) {
    return [...problems, `${where}: ${e.message}`];
  }
  const schema = collection === "blog" ? blogSchema : collection === "projects" ? projectSchema : pageSchema;
  const result = schema.safeParse(data);
  if (!result.success)
    for (const i of result.error.issues) problems.push(`${where}: ${i.path.join(".")}: ${i.message}`);
  return problems;
}

/** Problems with the file at `path` (collection from the path), empty if valid. */
export function validateContent(path) {
  const collection = path.match(/(?:^|\/)(blog|projects|pages)\/[^/]+\.md$/)?.[1];
  if (!collection) return [`${path}: not directly below blog|projects|pages/`];
  return validateText(collection, basename(path, ".md"), readFileSync(path, "utf8"), path);
}
