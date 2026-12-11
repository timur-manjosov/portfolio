#!/usr/bin/env python3
"""Refresh the GitHub activity data of timurmanjosov.com.

Reads the public repositories of one GitHub user, keeps those tagged with
the topic ``showcase`` and writes one JSON file with the commit activity of
the last 26 weeks per repository (schema version 1, see ``validate``).

Runs on the server as the unprivileged system user ``goldbug`` from a
systemd timer every six hours (deploy/apply-on-server.sh installs it), and
in ``deploy/build-release.sh`` before the release build. Standard library
only, so the server needs nothing but Python 3.11 or newer.

Safety rules
------------
* Any HTTP status other than 200 (403 and 429 included: rate limits),
  any network error, any malformed answer and any failed validation
  aborts the run with exit code 1. The output file is then left exactly as
  it was: the last good data stays online.
* The file is written atomically (temporary file in the same directory,
  ``fsync``, ``os.replace``), and its size is capped.
* ``Link: rel="next"`` is only followed to ``https://api.github.com/`` and
  at most ``MAX_PAGES`` times per repository.
* Every string that ends up on the website is length-capped and stripped of
  control characters; the website itself only ever inserts it as text.
* With ``--require-from FILE`` every repository named in that schema-1 file
  (on the server: the data the live release was built with) must still be
  in the new data. A missing showcase topic or a renamed repository then
  keeps the previous file instead of emptying the table.

Usage
-----
``python3 refresh_github.py --output /path/to/github.json [--require-from /path/to/built.json]``
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable, Mapping, Sequence
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any, Final, TypedDict

SCHEMA_VERSION: Final = 1
WINDOW_WEEKS: Final = 26
API: Final = "https://api.github.com"
USER: Final = "timur-manjosov"
TOPIC: Final = "showcase"
API_VERSION: Final = "2026-03-10"
USER_AGENT: Final = "timurmanjosov.com-github-refresh/1"
TIMEOUT_SECONDS: Final = 20
#: Entries per page requested from the API (its maximum).
PER_PAGE = 100
#: Pages followed per listing (caps one repository at 1,000 commits).
MAX_PAGES: Final = 10
#: Repositories kept at most (the table on the site stays readable).
MAX_REPOS: Final = 40
#: Largest HTTP body read (bytes).
MAX_BODY: Final = 8 * 1024 * 1024
#: Largest output file (bytes).
MAX_OUTPUT: Final = 256 * 1024
MAX_DESCRIPTION: Final = 300
MAX_SUBJECT: Final = 120
MAX_LANGUAGE: Final = 40
RECENT: Final = 5

NAME_RE: Final = re.compile(r"^[A-Za-z0-9._-]{1,100}$")
SHA_RE: Final = re.compile(r"^[0-9a-f]{40}$")
TIME_RE: Final = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$")
CONTROL_RE: Final = re.compile("[\x00-\x1f\x7f-\x9f\u200b-\u200f\u2028-\u202e\u2066-\u2069]")
NEXT_RE: Final = re.compile(r'<([^>]+)>;\s*rel="next"')


class Commit(TypedDict):
    """One commit as shown on a project page."""

    sha: str
    date: str
    subject: str


class Repo(TypedDict):
    """Activity of one repository in the window."""

    name: str
    url: str
    description: str
    language: str | None
    weekly: list[int]
    commits: int
    last_commit: str
    recent: list[Commit]


class Data(TypedDict):
    """The whole file (schema version 1)."""

    schema: int
    generated_at: str
    window_weeks: int
    source: str
    repos: list[Repo]


class FetchError(Exception):
    """GitHub answered with something other than usable data."""


#: (status, lower-case headers, body) of one GET request.
Response = tuple[int, Mapping[str, str], bytes]
#: Performs one GET request; tests replace it with recorded answers.
Transport = Callable[[str], Response]


def urllib_transport(url: str) -> Response:
    """Fetch ``url`` with the headers GitHub asks API clients to send.

    Parameters
    ----------
    url : str
        Absolute ``https://api.github.com/`` URL.

    Returns
    -------
    Response
        Status code, headers (lower-case names) and at most ``MAX_BODY``
        bytes of body.

    Raises
    ------
    FetchError
        On network errors and bodies larger than ``MAX_BODY``.
    """
    if not url.startswith(API + "/"):
        raise FetchError(f"refusing to fetch {url!r}: not the GitHub API")
    request = urllib.request.Request(  # noqa: S310 - scheme and host checked above
        url,
        headers={
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": API_VERSION,
            "User-Agent": USER_AGENT,
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as answer:  # noqa: S310
            body = answer.read(MAX_BODY + 1)
            headers = {k.lower(): v for k, v in answer.headers.items()}
            status = int(answer.status)
    except urllib.error.HTTPError as error:
        return int(error.code), {k.lower(): v for k, v in error.headers.items()}, b""
    except (urllib.error.URLError, OSError, TimeoutError) as error:
        raise FetchError(f"GET {url}: {error}") from error
    if len(body) > MAX_BODY:
        raise FetchError(f"GET {url}: body larger than {MAX_BODY} bytes")
    return status, headers, body


def next_link(headers: Mapping[str, str]) -> str | None:
    """Return the ``rel="next"`` URL of a ``Link`` header, if it stays on the API.

    Parameters
    ----------
    headers : Mapping[str, str]
        Response headers with lower-case names.

    Returns
    -------
    str or None
        The next page, or ``None`` when there is none.

    Raises
    ------
    FetchError
        If the next page points anywhere but ``https://api.github.com/``.
    """
    match = NEXT_RE.search(headers.get("link", ""))
    if not match:
        return None
    url = match.group(1)
    if not url.startswith(API + "/"):
        raise FetchError(f"next page {url!r} is not on the GitHub API")
    return url


def get_json(transport: Transport, url: str) -> tuple[Any, str | None]:
    """GET one page of JSON.

    Parameters
    ----------
    transport : Transport
        Function that performs the request.
    url : str
        Page to fetch.

    Returns
    -------
    tuple
        The decoded JSON value and the next page URL (or ``None``).

    Raises
    ------
    FetchError
        On any status other than 200 and on undecodable bodies.
    """
    status, headers, body = transport(url)
    if status in (403, 429):
        raise FetchError(f"GET {url}: HTTP {status} (rate limit or access denied)")
    if status != 200:
        raise FetchError(f"GET {url}: HTTP {status}")
    try:
        value = json.loads(body.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise FetchError(f"GET {url}: not JSON ({error})") from error
    return value, next_link(headers)


def clean(text: object, limit: int) -> str:
    """Return ``text`` as a single line without control characters, capped at ``limit``.

    Parameters
    ----------
    text : object
        Value from the API; anything but ``str`` becomes ``""``.
    limit : int
        Maximum length in characters.

    Returns
    -------
    str
        The cleaned text; an ellipsis marks a cut.
    """
    if not isinstance(text, str):
        return ""
    one_line = " ".join(CONTROL_RE.sub(" ", text).split())
    return one_line if len(one_line) <= limit else one_line[: limit - 1].rstrip() + "…"


def iso(moment: datetime) -> str:
    """Format a moment as ``YYYY-MM-DDTHH:MM:SSZ`` in UTC.

    Parameters
    ----------
    moment : datetime
        Timezone-aware moment.

    Returns
    -------
    str
        The UTC timestamp.
    """
    return moment.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def parse_time(value: object) -> datetime:
    """Parse an ISO 8601 timestamp from GitHub or git.

    Parameters
    ----------
    value : object
        A string such as ``2026-12-09T18:02:11Z`` or ``…+01:00``.

    Returns
    -------
    datetime
        The timezone-aware moment.

    Raises
    ------
    FetchError
        If the value is not a timezone-aware timestamp.
    """
    if not isinstance(value, str):
        raise FetchError(f"timestamp expected, got {value!r}")
    try:
        moment = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as error:
        raise FetchError(f"bad timestamp {value!r}") from error
    if moment.tzinfo is None:
        raise FetchError(f"timestamp without timezone: {value!r}")
    return moment


def window_start(now: datetime) -> datetime:
    """Return the first moment of the 26-week window that ends at ``now``.

    Parameters
    ----------
    now : datetime
        End of the window.

    Returns
    -------
    datetime
        ``now`` minus 26 weeks.
    """
    return now - timedelta(weeks=WINDOW_WEEKS)


def weekly_counts(dates: Sequence[datetime], now: datetime) -> list[int]:
    """Count commits per week; index 0 is the oldest week, 25 the one ending at ``now``.

    Parameters
    ----------
    dates : Sequence[datetime]
        Commit moments; those before the window are ignored, those after
        ``now`` (clock skew) count in the last week.
    now : datetime
        End of the window.

    Returns
    -------
    list of int
        26 counts. All zero for a repository without commits in the window.
    """
    start = window_start(now)
    counts = [0] * WINDOW_WEEKS
    for moment in dates:
        if moment < start:
            continue
        index = int((moment - start) / timedelta(weeks=1))
        counts[min(index, WINDOW_WEEKS - 1)] += 1
    return counts


def build_repo(
    meta: Mapping[str, Any],
    commits: Sequence[tuple[str, datetime, str]],
    now: datetime,
) -> Repo:
    """Combine the repository listing entry and its commits into one record.

    Parameters
    ----------
    meta : Mapping[str, Any]
        Entry of ``GET /users/<user>/repos`` (``name``, ``html_url``,
        ``description``, ``language``, ``pushed_at``).
    commits : Sequence of (sha, moment, message)
        Commits in the window, any order.
    now : datetime
        End of the window.

    Returns
    -------
    Repo
        The record. Without commits in the window the weekly line is flat
        and ``last_commit`` falls back to ``pushed_at``.

    Raises
    ------
    FetchError
        On an invalid name, URL or commit hash.
    """
    name = meta.get("name")
    if not isinstance(name, str) or not NAME_RE.match(name):
        raise FetchError(f"bad repository name {name!r}")
    url = f"https://github.com/{USER}/{name}"
    if meta.get("html_url") not in (None, url):
        raise FetchError(f"{name}: unexpected html_url {meta.get('html_url')!r}")
    start = window_start(now)
    inside = sorted(
        ((sha, moment, message) for sha, moment, message in commits if moment >= start),
        key=lambda c: (c[1], c[0]),
        reverse=True,
    )
    for sha, _, _ in inside:
        if not SHA_RE.match(sha):
            raise FetchError(f"{name}: bad commit hash {sha!r}")
    last = iso(min(inside[0][1], now)) if inside else iso(parse_time(meta.get("pushed_at")))
    language = clean(meta.get("language"), MAX_LANGUAGE) or None
    return {
        "name": name,
        "url": url,
        "description": clean(meta.get("description"), MAX_DESCRIPTION),
        "language": language,
        "weekly": weekly_counts([moment for _, moment, _ in inside], now),
        "commits": len(inside),
        "last_commit": last,
        "recent": [
            {"sha": sha, "date": iso(moment), "subject": clean(message.split("\n", 1)[0], MAX_SUBJECT)}
            for sha, moment, message in inside[:RECENT]
        ],
    }


def showcase_repos(transport: Transport) -> list[Mapping[str, Any]]:
    """List the public, non-archived repositories of ``USER`` tagged ``TOPIC``.

    Parameters
    ----------
    transport : Transport
        Function that performs the requests.

    Returns
    -------
    list of Mapping
        The listing entries, at most ``MAX_REPOS``.

    Raises
    ------
    FetchError
        On any failed request or malformed listing.
    """
    url: str | None = f"{API}/users/{USER}/repos?type=owner&per_page={PER_PAGE}"
    found: list[Mapping[str, Any]] = []
    pages = 0
    while url and pages < MAX_PAGES:
        value, url = get_json(transport, url)
        pages += 1
        if not isinstance(value, list):
            raise FetchError("repository listing is not a list")
        for entry in value:
            if not isinstance(entry, dict):
                raise FetchError("repository entry is not an object")
            topics = entry.get("topics")
            owner = entry.get("owner")
            if (
                entry.get("private") is False
                and entry.get("archived") is not True
                and isinstance(topics, list)
                and TOPIC in topics
                and isinstance(owner, dict)
                and owner.get("login") == USER
            ):
                found.append(entry)
    return found[:MAX_REPOS]


def repo_commits(transport: Transport, name: str, since: datetime) -> list[tuple[str, datetime, str]]:
    """Fetch the commits of one repository since ``since`` (all pages, capped).

    Parameters
    ----------
    transport : Transport
        Function that performs the requests.
    name : str
        Repository name (validated).
    since : datetime
        Start of the window.

    Returns
    -------
    list of (sha, moment, message)
        Commits with their committer date.

    Raises
    ------
    FetchError
        On any failed request or malformed entry.
    """
    if not NAME_RE.match(name):
        raise FetchError(f"bad repository name {name!r}")
    query = urllib.parse.urlencode({"since": iso(since), "per_page": PER_PAGE})
    url: str | None = f"{API}/repos/{USER}/{urllib.parse.quote(name)}/commits?{query}"
    out: list[tuple[str, datetime, str]] = []
    pages = 0
    while url and pages < MAX_PAGES:
        value, url = get_json(transport, url)
        pages += 1
        if not isinstance(value, list):
            raise FetchError(f"{name}: commit list is not a list")
        for entry in value:
            commit = entry.get("commit") if isinstance(entry, dict) else None
            committer = commit.get("committer") if isinstance(commit, dict) else None
            if not isinstance(commit, dict) or not isinstance(committer, dict):
                raise FetchError(f"{name}: malformed commit entry")
            sha = entry.get("sha")
            if not isinstance(sha, str):
                raise FetchError(f"{name}: commit without sha")
            message = commit.get("message")
            out.append((sha, parse_time(committer.get("date")), message if isinstance(message, str) else ""))
    return out


def collect(transport: Transport, now: datetime) -> Data:
    """Fetch everything and build the file contents.

    Parameters
    ----------
    transport : Transport
        Function that performs the requests.
    now : datetime
        End of the window, also ``generated_at``.

    Returns
    -------
    Data
        Validated data, repositories sorted by last commit (newest first).

    Raises
    ------
    FetchError
        On any failed request.
    ValueError
        If the result does not validate.
    """
    since = window_start(now)
    repos = [
        build_repo(meta, repo_commits(transport, str(meta.get("name")), since), now)
        for meta in showcase_repos(transport)
    ]
    return finish(repos, now, "api")


def finish(repos: list[Repo], now: datetime, source: str) -> Data:
    """Sort, wrap and validate a list of repository records.

    Parameters
    ----------
    repos : list of Repo
        Records in any order.
    now : datetime
        ``generated_at``.
    source : str
        ``"api"`` or ``"git-clone"`` (the versioned snapshot).

    Returns
    -------
    Data
        The validated file contents.
    """
    repos.sort(key=lambda r: r["name"])
    repos.sort(key=lambda r: r["last_commit"], reverse=True)
    data: Data = {
        "schema": SCHEMA_VERSION,
        "generated_at": iso(now),
        "window_weeks": WINDOW_WEEKS,
        "source": source,
        "repos": repos,
    }
    validate(data)
    return data


def is_time(value: object) -> bool:
    """Tell whether ``value`` is a real UTC moment written as ``YYYY-MM-DDTHH:MM:SSZ``.

    Parameters
    ----------
    value : object
        Any decoded JSON value.

    Returns
    -------
    bool
        ``True`` for e.g. ``2026-12-09T18:02:11Z``; ``False`` for other
        forms and for impossible dates such as 30 February or hour 24.
    """
    if not isinstance(value, str) or not TIME_RE.match(value):
        return False
    try:
        datetime.strptime(value, "%Y-%m-%dT%H:%M:%SZ")
    except ValueError:
        return False
    return True


def validate(data: object) -> None:
    """Check a value against schema version 1.

    Parameters
    ----------
    data : object
        Decoded JSON.

    Raises
    ------
    ValueError
        Naming the first problem found.
    """

    def need(condition: bool, what: str) -> None:
        if not condition:
            raise ValueError(what)

    need(isinstance(data, dict), "top level is not an object")
    assert isinstance(data, dict)
    need(set(data) == {"schema", "generated_at", "window_weeks", "source", "repos"}, "unexpected top-level keys")
    need(data["schema"] == SCHEMA_VERSION, "unknown schema version")
    need(is_time(data["generated_at"]), "bad generated_at")
    need(data["window_weeks"] == WINDOW_WEEKS, "window_weeks is not 26")
    need(data["source"] in ("api", "git-clone"), "bad source")
    repos = data["repos"]
    need(isinstance(repos, list) and len(repos) <= MAX_REPOS, "repos is not a list or too long")
    names: set[str] = set()
    for repo in repos:
        need(isinstance(repo, dict), "repo is not an object")
        need(
            set(repo) == {"name", "url", "description", "language", "weekly", "commits", "last_commit", "recent"},
            "unexpected repo keys",
        )
        name = repo["name"]
        need(
            isinstance(name, str) and bool(NAME_RE.match(name)) and name not in names, f"bad or duplicate name {name!r}"
        )
        names.add(name)
        need(repo["url"] == f"https://github.com/{USER}/{name}", f"{name}: bad url")
        need(
            isinstance(repo["description"], str) and len(repo["description"]) <= MAX_DESCRIPTION,
            f"{name}: bad description",
        )
        need(
            repo["language"] is None
            or (isinstance(repo["language"], str) and 0 < len(repo["language"]) <= MAX_LANGUAGE),
            f"{name}: bad language",
        )
        weekly = repo["weekly"]
        need(
            isinstance(weekly, list) and len(weekly) == WINDOW_WEEKS and all(type(n) is int and n >= 0 for n in weekly),
            f"{name}: bad weekly",
        )
        need(type(repo["commits"]) is int and repo["commits"] == sum(weekly), f"{name}: commits != sum(weekly)")
        need(
            is_time(repo["last_commit"]),
            f"{name}: bad last_commit",
        )
        recent = repo["recent"]
        need(isinstance(recent, list) and len(recent) <= min(RECENT, repo["commits"]), f"{name}: bad recent")
        for commit in recent:
            need(isinstance(commit, dict) and set(commit) == {"sha", "date", "subject"}, f"{name}: bad commit keys")
            need(isinstance(commit["sha"], str) and bool(SHA_RE.match(commit["sha"])), f"{name}: bad sha")
            need(is_time(commit["date"]), f"{name}: bad commit date")
            need(isinstance(commit["subject"], str) and len(commit["subject"]) <= MAX_SUBJECT, f"{name}: bad subject")


def serialize(data: Data) -> bytes:
    """Encode the data as the file's bytes (sorted keys, one trailing newline).

    Parameters
    ----------
    data : Data
        Validated data.

    Returns
    -------
    bytes
        UTF-8 JSON, at most ``MAX_OUTPUT`` bytes.

    Raises
    ------
    ValueError
        If the encoding exceeds ``MAX_OUTPUT``.
    """
    raw = (json.dumps(data, ensure_ascii=False, indent=1, sort_keys=True) + "\n").encode("utf-8")
    if len(raw) > MAX_OUTPUT:
        raise ValueError(f"output larger than {MAX_OUTPUT} bytes")
    return raw


def write_atomic(path: Path, raw: bytes) -> None:
    """Replace ``path`` with ``raw`` in one step (temp file, fsync, rename).

    Parameters
    ----------
    path : Path
        Target file; its directory must exist.
    raw : bytes
        New contents.
    """
    directory = path.parent
    handle, temp = tempfile.mkstemp(prefix=".github-", suffix=".tmp", dir=directory)
    try:
        with os.fdopen(handle, "wb") as out:
            out.write(raw)
            out.flush()
            os.fsync(out.fileno())
        os.chmod(temp, 0o644)
        os.replace(temp, path)
    except BaseException:
        Path(temp).unlink(missing_ok=True)
        raise


def required_names(path: Path) -> set[str]:
    """Read the repository names a new file must keep.

    Parameters
    ----------
    path : Path
        A schema-1 file, e.g. the ``data/github.json`` of the live release.

    Returns
    -------
    set of str
        The names of its repositories.

    Raises
    ------
    ValueError
        If the file is not valid schema-1 data.
    OSError
        If it cannot be read.
    """
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as error:
        raise ValueError(f"{path}: not JSON ({error})") from error
    validate(data)
    return {repo["name"] for repo in data["repos"]}


def main(
    argv: Sequence[str] | None = None, transport: Transport = urllib_transport, now: datetime | None = None
) -> int:
    """Run one refresh.

    Parameters
    ----------
    argv : Sequence[str], optional
        Command line arguments (default: ``sys.argv[1:]``).
    transport : Transport
        Request function (tests pass recorded answers).
    now : datetime, optional
        End of the window (default: the current time).

    Returns
    -------
    int
        0 on success, 1 when the previous file was kept, 2 on usage errors.
    """
    parser = argparse.ArgumentParser(description="Refresh the GitHub activity data of timurmanjosov.com.")
    parser.add_argument("--output", required=True, type=Path, help="JSON file to replace")
    parser.add_argument(
        "--require-from", type=Path, help="schema-1 file whose repositories the new data must all contain"
    )
    args = parser.parse_args(argv)
    output: Path = args.output
    require_from: Path | None = args.require_from
    if not output.parent.is_dir():
        print(f"refresh_github: directory {output.parent} does not exist", file=sys.stderr)
        return 2
    moment = (now or datetime.now(UTC)).replace(microsecond=0)
    try:
        required = required_names(require_from) if require_from else set()
        data = collect(transport, moment)
        missing = sorted(required - {repo["name"] for repo in data["repos"]})
        if missing:
            raise ValueError(f"missing repositories {', '.join(missing)} (showcase topic removed?)")
        raw = serialize(data)
        write_atomic(output, raw)
    except (FetchError, ValueError, OSError) as error:
        print(f"refresh_github: {error}; kept the previous file", file=sys.stderr)
        return 1
    total = sum(r["commits"] for r in data["repos"])
    print(f"refresh_github: {len(data['repos'])} repositories, {total} commits → {output}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
