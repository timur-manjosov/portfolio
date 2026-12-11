/**
 * Live GitHub numbers (R7 §6). The page is rendered with the data of the
 * build; this script fetches /data/github.json (same origin; the server
 * refreshes it every six hours), validates it with the same schema code as
 * the build, and only then updates numbers, dates, sparklines and the
 * charts with textContent/setAttribute. Repositories tagged later appear as
 * new rows linking to GitHub. Data that lacks a repository of the build, and
 * any error: the page stays as it was, silently.
 * Also runs the language filter of /work/ (hidden without JS).
 */
import { formatNumber, formatShort, isoDate } from "../lib/format";
import {
  areaPath,
  cumulative,
  type GithubData,
  linePath,
  parseGithubData,
  type Repo,
  scale,
  totalWeekly,
} from "../lib/github-schema";

const SVG = "http://www.w3.org/2000/svg";

function setText(root: ParentNode, sel: string, text: string, datetime?: string): void {
  for (const el of root.querySelectorAll<HTMLElement>(sel)) {
    el.textContent = text;
    if (datetime !== undefined) el.setAttribute("datetime", datetime);
  }
}

function sparkPath(weekly: number[]): string {
  return linePath(scale(weekly, 104, 28, 2));
}

function newRow(table: HTMLElement, repo: Repo): HTMLTableRowElement {
  const tr = document.createElement("tr");
  tr.dataset.repo = repo.name;
  tr.dataset.language = repo.language ?? "";
  const th = document.createElement("th");
  th.scope = "row";
  th.className = "projects__name";
  const a = document.createElement("a");
  a.href = repo.url;
  a.textContent = repo.name;
  const hidden = document.createElement("span");
  hidden.className = "visually-hidden";
  hidden.textContent = ` ${table.dataset.msgGithub ?? ""}`;
  a.append(hidden);
  const desc = document.createElement("span");
  desc.className = "projects__desc";
  desc.textContent = repo.description;
  th.append(a, desc);
  const cell = (cls: string, label: string) => {
    const td = document.createElement("td");
    td.className = cls;
    td.dataset.label = label;
    return td;
  };
  const labels = [...table.querySelectorAll("thead th")].map((h) => h.textContent?.trim() ?? "");
  const lang = cell("projects__lang", labels[1] ?? "");
  lang.textContent = repo.language ?? "–";
  const spark = cell("projects__spark", labels[2] ?? "");
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", "spark");
  svg.setAttribute("viewBox", "0 0 104 28");
  svg.setAttribute("width", "104");
  svg.setAttribute("height", "28");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(SVG, "path");
  path.setAttribute("class", "spark__line");
  path.setAttribute("data-spark", "");
  svg.append(path);
  spark.append(svg);
  const commits = cell("num projects__commits", labels[3] ?? "");
  commits.dataset.field = "commits";
  const last = cell("num projects__last", labels[4] ?? "");
  const time = document.createElement("time");
  time.dataset.field = "last";
  last.append(time);
  tr.append(th, lang, spark, commits, last);
  return tr;
}

function updateChart(id: string, weekly: number[]): void {
  const fig = document.querySelector<HTMLElement>(`[data-chart='${id}']`);
  const svg = fig?.querySelector("svg");
  if (!fig || !svg) return;
  const [, , w, h] = (svg.getAttribute("viewBox") ?? "0 0 1000 300").split(" ").map(Number);
  const pts = scale(cumulative(weekly), w ?? 1000, h ?? 300, 4);
  fig.querySelector("[data-chart-line]")?.setAttribute("d", linePath(pts));
  fig.querySelector("[data-chart-area]")?.setAttribute("d", areaPath(pts, h ?? 300));
}

/**
 * Live data must still contain every repository the page was built with;
 * otherwise the totals would disagree with the table (e.g. a showcase topic
 * removed by mistake). Such data is ignored as a whole.
 */
function covers(data: GithubData): boolean {
  const names = new Set(data.repos.map((r) => r.name));
  const built = document.querySelectorAll<HTMLElement>("tr[data-repo], [data-repo-page]");
  return [...built].every((el) => names.has(el.dataset.repo ?? el.dataset.repoPage ?? ""));
}

function apply(data: GithubData): void {
  const generated = new Date(data.generated_at);
  for (const table of document.querySelectorAll<HTMLElement>("[data-work-table]")) {
    const body = table.querySelector<HTMLElement>("[data-rows]");
    if (!body) continue;
    for (const repo of data.repos) {
      let tr = body.querySelector<HTMLTableRowElement>(`tr[data-repo='${CSS.escape(repo.name)}']`);
      if (!tr) {
        tr = newRow(table, repo);
        body.append(tr);
      }
      setText(tr, "[data-field='commits']", formatNumber(repo.commits));
      const last = new Date(repo.last_commit);
      setText(tr, "[data-field='last']", formatShort(last), isoDate(last));
      tr.querySelector("[data-spark]")?.setAttribute("d", sparkPath(repo.weekly));
      tr.dataset.last = repo.last_commit;
    }
    // Order by last commit (covers() guarantees every built row is in the data).
    const rows = [...body.querySelectorAll<HTMLTableRowElement>("tr[data-repo]")];
    rows.sort((a, b) => (b.dataset.last ?? "").localeCompare(a.dataset.last ?? ""));
    body.append(...rows);
    setText(table, "[data-field='generated']", formatShort(generated), generated.toISOString());
  }
  const total = data.repos.reduce((a, r) => a + r.commits, 0);
  setText(document, "[data-metric='commits']", formatNumber(total));
  setText(document, "[data-metric='projects']", formatNumber(data.repos.length));
  updateChart("chart-all", totalWeekly(data.repos));
  updateChart("chart-work", totalWeekly(data.repos));
  const page = document.querySelector<HTMLElement>("[data-repo-page]");
  const repo = data.repos.find((r) => r.name === page?.dataset.repoPage);
  if (page && repo) {
    setText(page, ".facts [data-field='commits']", formatNumber(repo.commits));
    const last = new Date(repo.last_commit);
    setText(page, ".facts [data-field='last']", formatShort(last), isoDate(last));
    updateChart("chart-repo", repo.weekly);
  }
}

function filters(): void {
  for (const group of document.querySelectorAll<HTMLElement>("[data-filter]")) {
    const table = group.closest("[data-work-table]");
    const chips = [...group.querySelectorAll<HTMLButtonElement>("[data-filter-value]")];
    group.hidden = false;
    for (const chip of chips) {
      chip.addEventListener("click", () => {
        const value = chip.dataset.filterValue ?? "";
        for (const c of chips) c.setAttribute("aria-pressed", String(c === chip));
        for (const tr of table?.querySelectorAll<HTMLTableRowElement>("tr[data-repo]") ?? [])
          tr.hidden = value !== "" && tr.dataset.language !== value;
      });
    }
  }
}

filters();
if (document.querySelector("[data-work-table], [data-repo-page]")) {
  fetch("/data/github.json", { credentials: "same-origin", cache: "no-cache" })
    .then((r) => (r.ok ? r.json() : null))
    .then((value: unknown) => {
      const data = parseGithubData(value);
      if (data && covers(data)) apply(data);
    })
    .catch(() => {
      // Silent: the numbers of the build stay.
    });
}
