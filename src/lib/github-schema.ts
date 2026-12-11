/**
 * Schema version 1 of the GitHub activity data (server/refresh_github.py
 * writes it, R7 §6). Pure TypeScript without imports: the build reads the
 * snapshot through it, and the browser validates /data/github.json with the
 * same function before it touches the page.
 */
export const WINDOW_WEEKS = 26;

export interface Commit {
  sha: string;
  date: string;
  subject: string;
}

export interface Repo {
  name: string;
  url: string;
  description: string;
  language: string | null;
  weekly: number[];
  commits: number;
  last_commit: string;
  recent: Commit[];
}

export interface GithubData {
  schema: 1;
  generated_at: string;
  window_weeks: 26;
  source: "api" | "git-clone";
  repos: Repo[];
}

const NAME = /^[A-Za-z0-9._-]{1,100}$/;
const SHA = /^[0-9a-f]{40}$/;
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const USER = "timur-manjosov";

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const keys = (o: Record<string, unknown>, want: string[]) =>
  Object.keys(o).sort().join() === [...want].sort().join();
/** A real UTC moment in exactly this form: the round trip rejects 2026-02-30 and 24:00. */
const isTime = (v: unknown): v is string =>
  typeof v === "string" &&
  TIME.test(v) &&
  !Number.isNaN(Date.parse(v)) &&
  `${new Date(v).toISOString().slice(0, 19)}Z` === v;
const isCount = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < 1e6;

/** The value if it is valid schema-1 data, otherwise `null` (never throws). */
export function parseGithubData(value: unknown): GithubData | null {
  if (!isObj(value) || !keys(value, ["schema", "generated_at", "window_weeks", "source", "repos"]))
    return null;
  if (value.schema !== 1 || value.window_weeks !== WINDOW_WEEKS || !isTime(value.generated_at)) return null;
  if (value.source !== "api" && value.source !== "git-clone") return null;
  if (!Array.isArray(value.repos) || value.repos.length > 40) return null;
  const names = new Set<string>();
  for (const r of value.repos as unknown[]) {
    if (!isObj(r)) return null;
    if (!keys(r, ["name", "url", "description", "language", "weekly", "commits", "last_commit", "recent"]))
      return null;
    if (typeof r.name !== "string" || !NAME.test(r.name) || names.has(r.name)) return null;
    names.add(r.name);
    if (r.url !== `https://github.com/${USER}/${r.name}`) return null;
    if (typeof r.description !== "string" || r.description.length > 300) return null;
    if (r.language !== null && (typeof r.language !== "string" || !r.language || r.language.length > 40))
      return null;
    if (!Array.isArray(r.weekly) || r.weekly.length !== WINDOW_WEEKS || !r.weekly.every(isCount)) return null;
    const sum = (r.weekly as number[]).reduce((a, b) => a + b, 0);
    if (!isCount(r.commits) || r.commits !== sum || !isTime(r.last_commit)) return null;
    if (!Array.isArray(r.recent) || r.recent.length > Math.min(5, r.commits)) return null;
    for (const c of r.recent as unknown[]) {
      if (!isObj(c) || !keys(c, ["sha", "date", "subject"])) return null;
      if (typeof c.sha !== "string" || !SHA.test(c.sha) || !isTime(c.date)) return null;
      if (typeof c.subject !== "string" || c.subject.length > 120) return null;
    }
  }
  return value as unknown as GithubData;
}

/** Running total of a weekly series (26 points, the last one is the total). */
export function cumulative(weekly: number[]): number[] {
  let sum = 0;
  return weekly.map((n) => {
    sum += n;
    return sum;
  });
}

/** Weekly totals over all repositories. */
export function totalWeekly(repos: Repo[]): number[] {
  return Array.from({ length: WINDOW_WEEKS }, (_, i) => repos.reduce((a, r) => a + (r.weekly[i] ?? 0), 0));
}

export interface Point {
  x: number;
  y: number;
}

/** Points of a series scaled into a width × height box (y grows downwards; a flat series is a line at the bottom). */
export function scale(series: number[], width: number, height: number, pad = 0, max?: number): Point[] {
  const top = Math.max(max ?? Math.max(...series, 0), 1);
  const step = series.length > 1 ? (width - 2 * pad) / (series.length - 1) : 0;
  return series.map((v, i) => ({
    x: Math.round((pad + i * step) * 100) / 100,
    y: Math.round((height - pad - (v / top) * (height - 2 * pad)) * 100) / 100,
  }));
}

/** SVG path "M x,y L x,y …" through the points. */
export const linePath = (pts: Point[]): string =>
  pts.map((p, i) => `${i ? "L" : "M"}${p.x},${p.y}`).join(" ");

/** The same line closed down to the baseline, for the area under it. */
export const areaPath = (pts: Point[], height: number): string =>
  pts.length ? `${linePath(pts)} L${pts.at(-1)?.x},${height} L${pts[0]?.x},${height} Z` : "";
