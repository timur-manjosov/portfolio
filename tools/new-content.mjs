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
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { TOPIC_IDS } from "../src/lib/content-schemas.ts";
import { berlinDay } from "../src/lib/schedule.ts";
import { scaffold, writeNew } from "./content-lib.mjs";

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

try {
  const type = await ask("Type", positionals[0], ["post", "project"]);
  if (!["post", "project"].includes(type)) throw new Error(`Unknown type "${type}" (post or project).`);
  const title = (await ask("Title", values.title)).trim();
  if (!title) throw new Error("The title is empty.");
  const topic = type === "post" ? await ask("Topic", values.topic, [...TOPIC_IDS], TOPIC_IDS[0]) : undefined;
  const repo = type === "project" ? await ask("Repository (owner/name)", values.repo) : undefined;
  rl?.close();
  const file = writeNew(".", scaffold({ type, title, topic, repo, slug: values.slug }, today));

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
