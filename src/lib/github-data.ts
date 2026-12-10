/**
 * The GitHub data the build renders (R7 §6): the fresh file of the release
 * build (.cache/github.json, git-ignored, written by
 * server/refresh_github.py in deploy/build-release.sh) when it exists and
 * validates, otherwise the versioned snapshot (src/data/github-snapshot.json),
 * so CI builds offline and deterministically. An invalid snapshot fails the
 * build.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type GithubData, parseGithubData, type Repo } from "./github-schema";

const ROOT = process.cwd();
export const SNAPSHOT_FILE = join(ROOT, "src/data/github-snapshot.json");
export const CACHE_FILE = join(ROOT, ".cache/github.json");

let cached: GithubData | undefined;

export function githubData(): GithubData {
  if (cached) return cached;
  if (process.env.GITHUB_DATA_SNAPSHOT_ONLY !== "1" && existsSync(CACHE_FILE)) {
    const fresh = parseGithubData(JSON.parse(readFileSync(CACHE_FILE, "utf8")));
    if (fresh) {
      cached = fresh;
      return fresh;
    }
    console.warn(`[github-data] ${CACHE_FILE} is not valid schema-1 data; using the snapshot`);
  }
  const snap = parseGithubData(JSON.parse(readFileSync(SNAPSHOT_FILE, "utf8")));
  if (!snap) throw new Error(`${SNAPSHOT_FILE} is not valid schema-1 GitHub data`);
  cached = snap;
  return snap;
}

export function repoByName(name: string): Repo | undefined {
  return githubData().repos.find((r) => r.name === name);
}

/** "owner/name" from a project's `repo` field → the repository name. */
export const repoName = (repo: string): string => repo.split("/").at(-1) ?? repo;

/**
 * Languages that may be a filter: every language of the table needs at
 * least two projects (R7 §4), otherwise there is no filter at all.
 */
export function languageFilter(repos: Repo[]): string[] | null {
  const counts = new Map<string, number>();
  for (const r of repos) counts.set(r.language ?? "", (counts.get(r.language ?? "") ?? 0) + 1);
  if (counts.size < 2 || [...counts.values()].some((n) => n < 2) || counts.has("")) return null;
  return [...counts.keys()].sort();
}
