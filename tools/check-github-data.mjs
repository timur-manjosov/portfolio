// GitHub data, schema version 1 (R7 §6; replaces check:github-meta).
//
//   node tools/check-github-data.mjs [dist]
//
// 1. The TypeScript validator (src/lib/github-schema.ts, used by the build
//    and by the browser before it touches the page) accepts the shared valid
//    example and rejects every case of server/tests/fixtures/invalid.json.
//    The Python validator (server/refresh_github.py) is held to the same
//    cases by pytest, so both sides agree on what the server may publish.
// 2. The versioned snapshot validates.
// 3. dist/data/github.json validates, is the data the build rendered (the
//    snapshot, or .cache/github.json when that exists and validates) and is
//    small enough to fetch on every page view.
// 4. Every published project page names a repository the data contains, and
//    the work table shows every repository of the data.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseGithubData } from "../src/lib/github-schema.ts";
import { reporter } from "./lib.mjs";

const r = reporter("github data");
const dist = process.argv[2] ?? "dist";
const fixture = JSON.parse(readFileSync("server/tests/fixtures/invalid.json", "utf8"));

if (!parseGithubData(fixture.valid)) r.fail("invalid.json", "the valid example is rejected");
for (const c of fixture.cases) {
  if (parseGithubData(c.data) !== null)
    r.fail("invalid.json", `case ${c.name} is accepted by the TypeScript validator`);
}

const snapshot = JSON.parse(readFileSync("src/data/github-snapshot.json", "utf8"));
if (!parseGithubData(snapshot)) r.fail("src/data/github-snapshot.json", "not valid schema-1 data");

const servedPath = join(dist, "data/github.json");
if (!existsSync(servedPath)) r.fail(servedPath, "missing (run the build first)");
else {
  const raw = readFileSync(servedPath, "utf8");
  const served = parseGithubData(JSON.parse(raw));
  if (!served) r.fail(servedPath, "not valid schema-1 data");
  if (raw.length > 256 * 1024) r.fail(servedPath, `${raw.length} bytes, more than 256 KiB`);
  const cache = existsSync(".cache/github.json")
    ? parseGithubData(JSON.parse(readFileSync(".cache/github.json", "utf8")))
    : null;
  const expected = process.env.GITHUB_DATA_SNAPSHOT_ONLY !== "1" && cache ? cache : snapshot;
  if (served && JSON.stringify(served) !== JSON.stringify(expected))
    r.fail(servedPath, "differs from the data the build should have rendered");

  if (served) {
    const names = new Set(served.repos.map((x) => x.name));
    const work = existsSync(join(dist, "work/index.html"))
      ? readFileSync(join(dist, "work/index.html"), "utf8")
      : "";
    for (const name of names) {
      if (!work.includes(`https://github.com/timur-manjosov/${name}"`) && !work.includes(`/work/${name}/"`))
        r.fail("work/index.html", `repository ${name} is in the data but not in the table`);
    }
    for (const file of readdirSync("src/content/projects")) {
      const text = readFileSync(join("src/content/projects", file), "utf8");
      if (/^draft:\s*true\s*$/m.test(text)) continue;
      const repo = text.match(/^repo:\s*["']?([^"'\s]+)["']?\s*$/m)?.[1];
      const name = repo?.split("/").at(-1);
      if (name && !names.has(name))
        r.fail(`src/content/projects/${file}`, `repository ${name} is not in the GitHub data`);
    }
  }
}

r.done(
  `${fixture.cases.length} invalid cases rejected, snapshot and ${servedPath} valid, every published project in the data`,
);
