// The Python parts (server/refresh_github.py, its tests, tools/*.py and the
// ledger verifier tests/ledger/verify_ledger.py):
// ruff (lint + format), mypy --strict and pytest, with the settings of
// server/pyproject.toml. Tools: server/requirements-dev.txt.
//
//   node tools/check-python.mjs
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { reporter } from "./lib.mjs";

const r = reporter("python");
const CONFIG = "server/pyproject.toml";
const tools = [
  ...readdirSync("tools")
    .filter((f) => f.endsWith(".py"))
    .map((f) => `tools/${f}`),
  "tests/ledger/verify_ledger.py",
];
const env = { ...process.env, MYPYPATH: "server", PYTHONDONTWRITEBYTECODE: "1" };

const steps = [
  ["ruff", ["check", "--config", CONFIG, "server", ...tools]],
  ["ruff", ["format", "--check", "--config", CONFIG, "server", ...tools]],
  ["mypy", ["--strict", "--config-file", CONFIG, "server/refresh_github.py", "server/tests", ...tools]],
  [
    "python3",
    ["-m", "pytest", "-q", "-p", "no:cacheprovider", "-c", CONFIG, "--rootdir", "server", "server/tests"],
  ],
];
let summary = "";
for (const [cmd, args] of steps) {
  const run = spawnSync(cmd, args, { encoding: "utf8", env });
  if (run.error) {
    r.fail(
      cmd,
      `${run.error.code === "ENOENT" ? "not installed" : run.error.message}: python3 -m pip install --user -r server/requirements-dev.txt`,
    );
    continue;
  }
  if (run.status !== 0) {
    r.fail(
      `${cmd} ${args[0]}`,
      `exit ${run.status}\n${(run.stdout + run.stderr).trim().split("\n").slice(-15).join("\n")}`,
    );
    continue;
  }
  if (cmd === "python3") summary = run.stdout.trim().split("\n").at(-1) ?? "";
}
r.done(`ruff, ruff format, mypy --strict, pytest (${summary}) on server/ and ${tools.length} tool(s)`);
