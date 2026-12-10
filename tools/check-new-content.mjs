// Tests of `npm run new:post` / `new:project` (tools/new-content.mjs) and
// `npm run edit` (tools/edit-content.mjs), run in a scratch copy of the
// content folders so the real content is never touched.
//
//   node tools/check-new-content.mjs
//
// new:post / new:project: valid frontmatter (validated with the schemas
// Astro uses, src/lib/content-schemas.ts), draft: true, today's Berlin date,
// slug from the title (umlauts), collisions refuse and write nothing,
// unknown topics, reserved slugs and malformed repositories refuse.
// edit: opens $EDITOR on the right file; a page or project that was changed
// gets today's `updated`, an unchanged one keeps its date; a post keeps its
// dates; unknown targets and path-like slugs refuse. Every real content file
// survives an open/close round trip byte for byte.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { berlinDay } from "../src/lib/schedule.ts";
import { validateContent } from "./content-validate.mjs";
import { reporter } from "./lib.mjs";

const r = reporter("new:post / new:project / edit");
let cases = 0;
const expect = (cond, where, msg) => {
  cases++;
  if (!cond) r.fail(where, msg);
};
const ROOT = resolve(import.meta.dirname, "..");
const today = berlinDay(new Date());
const tmp = mkdtempSync(join(tmpdir(), "check-new-content-"));
for (const d of ["src/content", "tests/fixtures/blog"])
  cpSync(join(ROOT, d), join(tmp, d), { recursive: true });

const run = (script, args, env = {}) =>
  spawnSync("node", [join(ROOT, "tools", script), ...args], {
    cwd: tmp,
    encoding: "utf8",
    // No terminal: the scripts must use their defaults or fail, never wait.
    input: "",
    env: { ...process.env, ...env },
  });
const read = (f) => readFileSync(join(tmp, f), "utf8");
const valid = (f) => {
  const problems = validateContent(join(tmp, f));
  expect(problems.length === 0, f, problems.join("; "));
};
const listing = () =>
  ["blog", "projects", "pages"].flatMap((c) =>
    readdirSync(join(tmp, "src/content", c)).map((n) => `${c}/${n}`),
  );

try {
  // new:post, defaults
  let p = run("new-content.mjs", ["post", "--title", "Größe & Ärger: ein Test"]);
  const post = "src/content/blog/groesse-aerger-ein-test.md";
  expect(p.status === 0 && existsSync(join(tmp, post)), "new:post", `${p.status} ${p.stderr}`);
  if (existsSync(join(tmp, post))) {
    valid(post);
    expect(read(post).includes(`date: ${today}\n`), "new:post", "date is not today (Berlin)");
    expect(read(post).includes("draft: true\n"), "new:post", "not a draft");
    expect(read(post).includes("topic: mathematics\n"), "new:post", "default topic");
  }
  // the same title again: refused
  let before = listing().join();
  p = run("new-content.mjs", ["post", "--title", "Größe & Ärger: ein Test"]);
  expect(p.status === 1 && listing().join() === before, "collision", p.stderr);
  // an existing article slug
  p = run("new-content.mjs", ["post", "--title", "x", "--slug", "elliptic-curve-group-law"]);
  expect(p.status === 1 && listing().join() === before, "collision with a real article", p.stderr);
  // a fixture slug
  p = run("new-content.mjs", ["post", "--title", "x", "--slug", "fixture-published"]);
  expect(p.status === 1 && listing().join() === before, "collision with a fixture", p.stderr);
  for (const reserved of ["mathematics", "opinions", "feed"]) {
    p = run("new-content.mjs", ["post", "--title", reserved]);
    expect(
      p.status === 1 && /reserved/.test(p.stderr) && listing().join() === before,
      `reserved ${reserved}`,
      p.stderr,
    );
  }
  p = run("new-content.mjs", ["post", "--title", "x y", "--topic", "nope"]);
  expect(p.status === 1 && listing().join() === before, "unknown topic", p.stderr);
  p = run("new-content.mjs", ["post", "--title", "!!!"]);
  expect(p.status === 1 && listing().join() === before, "no usable slug", p.stderr);
  p = run("new-content.mjs", ["post", "--title", "x", "--slug", "../escape"]);
  expect(p.status === 1 && listing().join() === before, "path in --slug", p.stderr);
  p = run("new-content.mjs", ["post", "--title", "With topic", "--topic", "opinions"]);
  expect(
    p.status === 0 && read("src/content/blog/with-topic.md").includes("topic: opinions\n"),
    "--topic",
    p.stderr,
  );

  // new:project
  before = listing().join();
  p = run("new-content.mjs", ["project", "--title", "Werkzeug"]);
  expect(p.status === 1 && listing().join() === before, "project without --repo", p.stderr);
  p = run("new-content.mjs", ["project", "--title", "Werkzeug", "--repo", "not a repo"]);
  expect(p.status === 1 && listing().join() === before, "malformed --repo", p.stderr);
  p = run("new-content.mjs", ["project", "--title", "Werkzeug", "--repo", "timur-manjosov/werkzeug"]);
  expect(p.status === 0, "new:project", p.stderr);
  const proj = "src/content/projects/werkzeug.md";
  if (existsSync(join(tmp, proj))) {
    valid(proj);
    expect(read(proj).includes(`updated: ${today}\n`), "new:project", "updated is not today");
  } else expect(false, "new:project", `${proj} missing`);

  // edit: a fake editor that appends a line (EDITOR="node <script>")
  const fake = join(tmp, "fake-editor.mjs");
  writeFileSync(
    fake,
    'import { appendFileSync } from "node:fs";\nappendFileSync(process.argv[2], "\\nEdited.\\n");\n',
  );
  const noop = join(tmp, "noop-editor.mjs");
  writeFileSync(noop, "");
  const editor = { EDITOR: `node ${fake}`, VISUAL: "" };
  const now = "src/content/pages/now.md";
  const oldNow = read(now);
  const oldUpdated = oldNow.match(/^updated: (.+)$/m)?.[1];
  p = run("edit-content.mjs", ["now"], { EDITOR: `node ${noop}`, VISUAL: "" });
  expect(p.status === 0 && read(now) === oldNow, "edit unchanged", `${p.status} ${p.stderr}`);
  p = run("edit-content.mjs", ["now"], editor);
  expect(p.status === 0, "edit:now", p.stderr);
  expect(
    read(now).includes("Edited.") && read(now).includes(`updated: ${today}\n`),
    "edit:now",
    "updated not set",
  );
  expect(
    oldUpdated === today || !read(now).includes(`updated: ${oldUpdated}\n`),
    "edit:now",
    "old date kept",
  );
  valid(now);
  p = run("edit-content.mjs", ["about"], editor);
  expect(
    p.status === 0 && read("src/content/pages/about.md").includes(`updated: ${today}\n`),
    "edit about",
    p.stderr,
  );
  const launch = "src/content/blog/elliptic-curve-group-law.md";
  const launchBefore = read(launch);
  p = run("edit-content.mjs", ["post", "elliptic-curve-group-law"], editor);
  const launchAfter = read(launch);
  expect(
    p.status === 0 &&
      launchAfter.includes("Edited.") &&
      launchAfter.split("---")[1] === launchBefore.split("---")[1],
    "edit post",
    "frontmatter of a post changed",
  );
  p = run("edit-content.mjs", ["project", "werkzeug"], editor);
  expect(p.status === 0 && read(proj).includes("Edited."), "edit project", p.stderr);
  for (const args of [
    ["nothing"],
    ["post", "does-not-exist"],
    ["post"],
    ["post", "../pages/about"],
    ["now", "--lang", "de"],
  ]) {
    p = run("edit-content.mjs", args, editor);
    expect(p.status === 1, `edit ${args.join(" ")}`, `exit ${p.status}`);
  }
  // A broken field name is reported (exit 1), the file stays as saved.
  const breaker = join(tmp, "break-editor.mjs");
  writeFileSync(
    breaker,
    'import { readFileSync, writeFileSync } from "node:fs";\nconst f = process.argv[2];\nwriteFileSync(f, readFileSync(f, "utf8").replace("title:", "titel:"));\n',
  );
  p = run("edit-content.mjs", ["contact"], { EDITOR: `node ${breaker}`, VISUAL: "" });
  expect(p.status === 1 && /titel|title/.test(p.stderr), "invalid frontmatter", `exit ${p.status}`);

  // Round trip: opening and closing every real content file without a
  // change leaves it byte for byte as it was.
  let roundTrips = 0;
  for (const c of ["blog", "projects", "pages"]) {
    for (const n of readdirSync(join(ROOT, "src/content", c)).filter((x) => x.endsWith(".md"))) {
      const f = `src/content/${c}/${n}`;
      cpSync(join(ROOT, f), join(tmp, f));
      const kind =
        c === "blog"
          ? ["post", n.slice(0, -3)]
          : c === "projects"
            ? ["project", n.slice(0, -3)]
            : [n.slice(0, -3)];
      p = run("edit-content.mjs", kind, { EDITOR: `node ${noop}`, VISUAL: "" });
      expect(p.status === 0 && read(f) === readFileSync(join(ROOT, f), "utf8"), `round trip ${f}`, p.stderr);
      // ... and every real file passes the shared schema.
      valid(f);
      roundTrips++;
    }
  }
  expect(roundTrips >= 14, "round trip", `only ${roundTrips} files`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

r.done(
  `${cases} cases: frontmatter valid against the Astro schemas, Berlin date, slugs, reserved names, collisions, edit + updated`,
);
