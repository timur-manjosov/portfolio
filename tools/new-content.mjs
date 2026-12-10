// Scaffold a new article or project text (docs/PUBLISHING.md). The Gold-Bug
// Studio (npm run studio) does the same in a browser; this is the terminal way.
//
//   npm run new:post -- --title "My article" [--topic mathematics] [--slug …]
//   npm run new:project -- --title "My project" --repo owner/name [--slug …]
//   npm run new                                  interactive (asks type, title …)
//
// Defaults without a terminal to ask on: --topic mathematics (the first
// topic). The date is today in Europe/Berlin, the same day the
// scheduled-post logic uses (src/lib/schedule.ts).
//
// New files start as `draft: true`: visible in `npm run dev` and
// `npm run build:drafts`, never in production until the flag is false.
// The script writes only the new file; it opens nothing and changes nothing
// else. It refuses (and writes nothing) if a file with that slug exists, or
// the slug is reserved (a topic name or a path of the site).
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { RESERVED_SLUGS, repoSlug, SLUG_RE, TOPIC_IDS } from "../src/lib/content-schemas.ts";
import { berlinDay } from "../src/lib/schedule.ts";
import { validateText } from "./content-validate.mjs";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    title: { type: "string" },
    topic: { type: "string" },
    repo: { type: "string" },
    slug: { type: "string" },
  },
});

const today = berlinDay(new Date());
const rl = process.stdin.isTTY ? createInterface({ input: process.stdin, output: process.stdout }) : null;
/** The flag if given; else ask on a terminal; else the default (or fail). */
async function ask(question, given, allowed, fallback) {
  if (given) return given;
  if (!rl) {
    if (fallback) return fallback;
    throw new Error(`Missing value for "${question}" (no terminal to ask on). Pass it as a flag.`);
  }
  for (;;) {
    const hint = allowed ? ` [${allowed.join("/")}]` : "";
    const answer = (await rl.question(`${question}${hint}: `)).trim();
    if (answer && (!allowed || allowed.includes(answer))) return answer;
  }
}

function slugify(value) {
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

try {
  const type = await ask("Type", positionals[0], ["post", "project"]);
  if (!["post", "project"].includes(type)) throw new Error(`Unknown type "${type}" (post or project).`);
  const title = (await ask("Title", values.title)).trim();
  if (!title) throw new Error("The title is empty.");
  const slug = values.slug ?? slugify(title);
  if (!SLUG_RE.test(slug))
    throw new Error(`Could not derive a usable slug from the title ("${slug}"); pass --slug.`);
  if (type === "post" && RESERVED_SLUGS.includes(slug))
    throw new Error(`"${slug}" is reserved (a topic or a path of the site); pass another --slug.`);
  const topic = type === "post" ? await ask("Topic", values.topic, [...TOPIC_IDS], TOPIC_IDS[0]) : undefined;
  if (topic && !TOPIC_IDS.includes(topic))
    throw new Error(`Unknown topic "${topic}". Known: ${TOPIC_IDS.join(", ")} (src/data/topics.ts)`);
  const repo = type === "project" ? await ask("Repository (owner/name)", values.repo) : undefined;
  if (repo && !repoSlug.safeParse(repo).success) throw new Error(`"${repo}" is not owner/name.`);
  rl?.close();

  const dir = type === "post" ? "blog" : "projects";
  const roots = [join("src/content", dir), ...(type === "post" ? ["tests/fixtures/blog"] : [])];
  for (const root of roots) {
    const file = join(root, `${slug}.md`);
    if (existsSync(file)) throw new Error(`${file} already exists; nothing written. Pass another --slug.`);
  }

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
  const problems = validateText(dir, slug, text);
  if (problems.length) throw new Error(`the new file would not pass the schema:\n  ${problems.join("\n  ")}`);
  const file = join("src/content", dir, `${slug}.md`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text, { flag: "wx" });

  console.log(`Created (draft: true, date ${today}):\n  ${file}`);
  if (type === "post" && !values.topic) console.log(`Topic: ${topic} (change it in the frontmatter).`);
  console.log(
    "Preview with `npm run dev`. Set `draft: false`, commit, then `npm run publish` (docs/PUBLISHING.md).",
  );
} catch (e) {
  rl?.close();
  console.error(`error: ${e.message}`);
  process.exitCode = 1;
}
