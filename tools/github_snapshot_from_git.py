#!/usr/bin/env python3
"""Build the versioned GitHub data snapshot from local git clones.

The site build needs GitHub data offline and deterministically (CI has no
network, R7 §6), so a snapshot in the schema of ``server/refresh_github.py``
lives at ``src/data/github-snapshot.json``. Normally it is a copy of a real
refresh; this tool builds one from bare clones instead, for when the API is
not reachable. It marks the result with ``"source": "git-clone"``; the
first refresh on the server replaces it with API data.

Repository facts the clone does not carry (description, language) come from
``META`` below: the first sentence of each README and the language most of
its files are written in.

Usage
-----
``python3 tools/github_snapshot_from_git.py --clones DIR --now 2026-12-10T12:00:00Z``
"""

from __future__ import annotations

import argparse
import subprocess
import sys
from datetime import datetime
from pathlib import Path
from typing import Final

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "server"))

from refresh_github import (  # noqa: E402
    USER,
    Repo,
    build_repo,
    finish,
    parse_time,
    serialize,
    window_start,
    write_atomic,
)

#: name → (description, language). Sources: README first sentence, file count by language.
META: Final[dict[str, tuple[str, str]]] = {
    "git-obit": ("Every codebase is a graveyard. git obit writes the obituaries.", "Rust"),
    "vector-calculator": (
        "A small Python library for vectors of any dimension, plus a command-line calculator.",
        "Python",
    ),
    "aporia": ("A Monte-Carlo laboratory for six results where intuition fails.", "Rust"),
    "epiphyte": ("A Discord bot that grows one living plant from your server's activity.", "Python"),
    "gauss-trainer": ("A terminal trainer for the Gaussian algorithm.", "Rust"),
    "aura": ("A Discord bot with exactly one function: it knows the server.", "Python"),
    "saeculum": ("A terminal where a world simulates itself and writes its own history.", "Python"),
}


def clone_commits(git_dir: Path, since: datetime) -> list[tuple[str, datetime, str]]:
    """Read the commits of the default branch since ``since``.

    Parameters
    ----------
    git_dir : Path
        Bare clone.
    since : datetime
        Start of the window.

    Returns
    -------
    list of (sha, moment, subject)
        Commits with their committer date.
    """
    out = subprocess.run(  # noqa: S603 - fixed argument list
        ["git", "--git-dir", str(git_dir), "log", "HEAD", f"--since={since.isoformat()}", "--format=%H%x00%cI%x00%s"],  # noqa: S607
        check=True,
        capture_output=True,
        text=True,
    ).stdout
    rows = []
    for line in out.splitlines():
        sha, date, subject = line.split("\0", 2)
        rows.append((sha, parse_time(date), subject))
    return rows


def last_push(git_dir: Path) -> str:
    """Return the committer date of HEAD (stands in for ``pushed_at``).

    Parameters
    ----------
    git_dir : Path
        Bare clone.

    Returns
    -------
    str
        ISO timestamp.
    """
    return subprocess.run(  # noqa: S603
        ["git", "--git-dir", str(git_dir), "log", "-1", "--format=%cI", "HEAD"],  # noqa: S607
        check=True,
        capture_output=True,
        text=True,
    ).stdout.strip()


def main() -> int:
    """Write the snapshot.

    Returns
    -------
    int
        Exit code.
    """
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--clones", type=Path, required=True, help="directory with <name>.git bare clones")
    parser.add_argument("--now", required=True, help="end of the window, e.g. 2026-12-10T12:00:00Z")
    parser.add_argument("--output", type=Path, default=Path("src/data/github-snapshot.json"))
    args = parser.parse_args()
    now = parse_time(args.now)
    repos: list[Repo] = []
    for name, (description, language) in META.items():
        git_dir = args.clones / f"{name}.git"
        meta = {
            "name": name,
            "html_url": f"https://github.com/{USER}/{name}",
            "description": description,
            "language": language,
            "pushed_at": last_push(git_dir),
        }
        repos.append(build_repo(meta, clone_commits(git_dir, window_start(now)), now))
    write_atomic(args.output, serialize(finish(repos, now, "git-clone")))
    print(f"wrote {args.output}: {len(repos)} repositories, {sum(r['commits'] for r in repos)} commits")
    return 0


if __name__ == "__main__":
    sys.exit(main())
