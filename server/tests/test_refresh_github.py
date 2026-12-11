"""Tests for refresh_github.py with recorded GitHub answers (fixtures/README.md)."""

from __future__ import annotations

import copy
import json
import sys
from collections.abc import Mapping
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import refresh_github as rg

FIXTURES = Path(__file__).resolve().parent / "fixtures"
RECORDED = json.loads((FIXTURES / "recorded.json").read_text(encoding="utf-8"))
INVALID = json.loads((FIXTURES / "invalid.json").read_text(encoding="utf-8"))
SNAPSHOT = Path(__file__).resolve().parents[2] / "src" / "data" / "github-snapshot.json"

# The recordings asked for commits since 2026-06-13T12:00:00Z: exactly 26 weeks before this moment.
NOW = datetime(2026, 12, 12, 12, 0, 0, tzinfo=UTC)
LISTING = f"{rg.API}/users/{rg.USER}/repos?type=owner&per_page=100"


def repo_entry(**changes: Any) -> dict[str, Any]:
    """The recorded repository object, tagged ``showcase``, with ``changes`` applied."""
    entry: dict[str, Any] = copy.deepcopy(RECORDED["repository"]["body"])
    entry["topics"] = ["showcase"]
    entry.update(changes)
    return entry


def transport_for(answers: Mapping[str, tuple[int, Mapping[str, str], Any]]) -> rg.Transport:
    """A transport that serves ``answers`` and fails on any other URL."""
    seen: list[str] = []

    def transport(url: str) -> rg.Response:
        seen.append(url)
        if url not in answers:
            raise AssertionError(f"unexpected request {url}")
        status, headers, body = answers[url]
        raw = body if isinstance(body, bytes) else json.dumps(body).encode()
        return status, headers, raw

    transport.seen = seen  # type: ignore[attr-defined]
    return transport


def recorded(url: str) -> tuple[int, Mapping[str, str], Any]:
    """One recorded answer by URL."""
    answer = RECORDED["responses"][url]
    return answer["status"], answer["headers"], answer["body"]


def commits_url(per_page: int = 100) -> str:
    """URL refresh_github builds for the portfolio commits."""
    return f"{rg.API}/repos/{rg.USER}/portfolio/commits?since=2026-06-13T12%3A00%3A00Z&per_page={per_page}"


def full_answers(listing: list[dict[str, Any]] | None = None) -> dict[str, tuple[int, Mapping[str, str], Any]]:
    """Listing with one showcase repository plus its recorded commits."""
    return {
        LISTING: (200, {}, [repo_entry()] if listing is None else listing),
        commits_url(): recorded(commits_url()),
    }


def run(tmp_path: Path, transport: rg.Transport) -> tuple[int, Path]:
    """Run main() into ``tmp_path/github.json``."""
    out = tmp_path / "github.json"
    return rg.main(["--output", str(out)], transport=transport, now=NOW), out


# --- the recorded run --------------------------------------------------------


def test_recorded_run_builds_valid_data(tmp_path: Path) -> None:
    code, out = run(tmp_path, transport_for(full_answers()))
    assert code == 0
    data = json.loads(out.read_text(encoding="utf-8"))
    rg.validate(data)
    assert data["source"] == "api"
    assert data["generated_at"] == "2026-12-12T12:00:00Z"
    [repo] = data["repos"]
    assert repo["name"] == "portfolio"
    assert repo["url"] == "https://github.com/timur-manjosov/portfolio"
    assert repo["language"] == "JavaScript"
    body = RECORDED["responses"][commits_url()]["body"]
    assert repo["commits"] == len(body) == sum(repo["weekly"]) == 22
    assert repo["last_commit"] == "2026-11-20T08:28:03Z"
    assert [c["sha"] for c in repo["recent"]] == [c["sha"] for c in body[:5]]
    assert all("\n" not in c["subject"] and len(c["subject"]) <= rg.MAX_SUBJECT for c in repo["recent"])
    # The newest commit lies in the second-to-last week of the window (3 weeks before NOW).
    assert repo["weekly"][-4] >= 1
    assert repo["weekly"][-1] == 0


def test_pagination_follows_recorded_link_headers(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(rg, "PER_PAGE", 10)
    page1 = commits_url(10)
    answers = {
        f"{rg.API}/users/{rg.USER}/repos?type=owner&per_page=10": (200, {}, [repo_entry()]),
        page1: recorded(page1),
        page1 + "&page=2": recorded(page1 + "&page=2"),
        page1 + "&page=3": recorded(page1 + "&page=3"),
    }
    transport = transport_for(answers)
    code, out = run(tmp_path, transport)
    assert code == 0
    assert transport.seen[-3:] == [page1, page1 + "&page=2", page1 + "&page=3"]  # type: ignore[attr-defined]
    paged = json.loads(out.read_text(encoding="utf-8"))
    monkeypatch.setattr(rg, "PER_PAGE", 100)
    (tmp_path / "x").mkdir()
    code, single = run(tmp_path / "x", transport_for(full_answers()))
    assert code == 0
    assert json.loads(single.read_text(encoding="utf-8"))["repos"] == paged["repos"]


def test_output_is_deterministic(tmp_path: Path) -> None:
    _, first = run(tmp_path, transport_for(full_answers()))
    a = first.read_bytes()
    _, second = run(tmp_path, transport_for(full_answers()))
    assert second.read_bytes() == a
    assert a.endswith(b"\n")
    assert sorted(p.name for p in tmp_path.iterdir()) == ["github.json"]


# --- which repositories count ------------------------------------------------


@pytest.mark.parametrize(
    "changes",
    [
        {"private": True},
        {"archived": True},
        {"topics": []},
        {"topics": ["tulipa"]},
        {"topics": None},
        {"owner": {"login": "someone-else"}},
    ],
)
def test_only_public_active_showcase_repositories_of_the_user(tmp_path: Path, changes: dict[str, Any]) -> None:
    code, out = run(tmp_path, transport_for({LISTING: (200, {}, [repo_entry(**changes)])}))
    assert code == 0
    assert json.loads(out.read_text(encoding="utf-8"))["repos"] == []


def test_repository_without_commits_in_the_window(tmp_path: Path) -> None:
    answers: dict[str, tuple[int, Mapping[str, str], Any]] = {
        LISTING: (200, {}, [repo_entry()]),
        commits_url(): (200, {}, []),
    }
    code, out = run(tmp_path, transport_for(answers))
    assert code == 0
    [repo] = json.loads(out.read_text(encoding="utf-8"))["repos"]
    assert repo["weekly"] == [0] * 26
    assert repo["commits"] == 0
    assert repo["recent"] == []
    assert repo["last_commit"] == RECORDED["repository"]["body"]["pushed_at"]


def test_unexpected_html_url_is_refused(tmp_path: Path) -> None:
    out = tmp_path / "github.json"
    out.write_text("previous\n", encoding="utf-8")
    entry = repo_entry(html_url="https://evil.example/portfolio")
    code = rg.main(["--output", str(out)], transport=transport_for(full_answers([entry])), now=NOW)
    assert code == 1
    assert out.read_text(encoding="utf-8") == "previous\n"


# --- failures keep the previous file ----------------------------------------


def failing_answers(kind: str) -> dict[str, tuple[int, Mapping[str, str], Any]]:
    """Answers where the commit request fails in the way ``kind`` names."""
    answers = full_answers()
    if kind in ("403", "429", "500", "404"):
        answers[commits_url()] = (int(kind), {}, b"")
    elif kind == "not-json":
        answers[commits_url()] = (200, {}, b"<html>rate limited</html>")
    elif kind == "not-a-list":
        answers[commits_url()] = (200, {}, {"message": "nope"})
    elif kind == "bad-sha":
        body = copy.deepcopy(recorded(commits_url())[2])
        body[0]["sha"] = "../../etc/passwd"
        answers[commits_url()] = (200, {}, body)
    elif kind == "bad-date":
        body = copy.deepcopy(recorded(commits_url())[2])
        body[0]["commit"]["committer"]["date"] = "yesterday"
        answers[commits_url()] = (200, {}, body)
    elif kind == "foreign-next":
        answers[commits_url()] = (200, {"link": '<https://evil.example/x>; rel="next"'}, [])
    elif kind == "bad-listing":
        answers[LISTING] = (200, {}, {"items": []})
    elif kind == "bad-name":
        answers[LISTING] = (200, {}, [repo_entry(name="../x")])
    return answers


@pytest.mark.parametrize(
    "kind",
    [
        "403",
        "429",
        "500",
        "404",
        "not-json",
        "not-a-list",
        "bad-sha",
        "bad-date",
        "foreign-next",
        "bad-listing",
        "bad-name",
    ],
)
def test_failures_keep_the_previous_file(tmp_path: Path, kind: str, capsys: pytest.CaptureFixture[str]) -> None:
    out = tmp_path / "github.json"
    out.write_text("previous\n", encoding="utf-8")
    code = rg.main(["--output", str(out)], transport=transport_for(failing_answers(kind)), now=NOW)
    assert code == 1
    assert out.read_text(encoding="utf-8") == "previous\n"
    assert "kept the previous file" in capsys.readouterr().err
    assert sorted(p.name for p in tmp_path.iterdir()) == ["github.json"]


def test_network_error_keeps_the_previous_file(tmp_path: Path) -> None:
    def transport(url: str) -> rg.Response:
        raise rg.FetchError(f"GET {url}: connection refused")

    out = tmp_path / "github.json"
    out.write_text("previous\n", encoding="utf-8")
    assert rg.main(["--output", str(out)], transport=transport, now=NOW) == 1
    assert out.read_text(encoding="utf-8") == "previous\n"


def test_oversized_output_is_not_written(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(rg, "MAX_OUTPUT", 100)
    out = tmp_path / "github.json"
    out.write_text("previous\n", encoding="utf-8")
    assert rg.main(["--output", str(out)], transport=transport_for(full_answers()), now=NOW) == 1
    assert out.read_text(encoding="utf-8") == "previous\n"


def test_missing_directory_is_a_usage_error(tmp_path: Path) -> None:
    assert rg.main(["--output", str(tmp_path / "nope" / "github.json")], transport=transport_for({}), now=NOW) == 2


def test_real_transport_refuses_other_hosts() -> None:
    with pytest.raises(rg.FetchError):
        rg.urllib_transport("https://evil.example/users/x/repos")
    with pytest.raises(rg.FetchError):
        rg.urllib_transport("https://api.github.com.evil.example/")


# --- text that reaches the website ------------------------------------------


def test_clean_strips_controls_and_caps() -> None:
    assert rg.clean("a\u202eb\u2028c\x00d\u200be\u2066f", 50) == "a b c d e f"
    assert rg.clean("line one\nline two", 50) == "line one line two"
    assert rg.clean(None, 10) == ""
    assert rg.clean(42, 10) == ""
    capped = rg.clean("x" * 500, rg.MAX_DESCRIPTION)
    assert len(capped) == rg.MAX_DESCRIPTION
    assert capped.endswith("…")


def test_weekly_counts_edges() -> None:
    start = rg.window_start(NOW)
    counts = rg.weekly_counts([start, NOW, datetime(2030, 1, 1, tzinfo=UTC), datetime(2000, 1, 1, tzinfo=UTC)], NOW)
    assert counts[0] == 1
    assert counts[-1] == 2
    assert sum(counts) == 3


# --- schema ------------------------------------------------------------------


def test_snapshot_validates() -> None:
    rg.validate(json.loads(SNAPSHOT.read_text(encoding="utf-8")))


@pytest.mark.parametrize("case", INVALID["cases"], ids=lambda c: c["name"])
def test_invalid_cases_are_rejected(case: dict[str, Any]) -> None:
    with pytest.raises(ValueError, match=case["python"]):
        rg.validate(case["data"])


# --- --require-from ----------------------------------------------------------


def test_require_from_keeps_the_previous_file_when_a_repository_is_missing(tmp_path: Path) -> None:
    built = tmp_path / "built.json"
    built.write_text(json.dumps(INVALID["valid"]), encoding="utf-8")  # names "portfolio"
    out = tmp_path / "github.json"
    out.write_text("previous\n", encoding="utf-8")
    answers = full_answers([repo_entry(topics=[])])
    code = rg.main(["--output", str(out), "--require-from", str(built)], transport=transport_for(answers), now=NOW)
    assert code == 1
    assert out.read_text(encoding="utf-8") == "previous\n"


def test_require_from_passes_when_every_repository_is_there(tmp_path: Path) -> None:
    built = tmp_path / "built.json"
    built.write_text(json.dumps(INVALID["valid"]), encoding="utf-8")
    out = tmp_path / "github.json"
    code = rg.main(
        ["--output", str(out), "--require-from", str(built)], transport=transport_for(full_answers()), now=NOW
    )
    assert code == 0


@pytest.mark.parametrize("content", ["not json", json.dumps({"schema": 2})])
def test_require_from_rejects_a_broken_reference(tmp_path: Path, content: str) -> None:
    built = tmp_path / "built.json"
    built.write_text(content, encoding="utf-8")
    out = tmp_path / "github.json"
    out.write_text("previous\n", encoding="utf-8")
    code = rg.main(
        ["--output", str(out), "--require-from", str(built)], transport=transport_for(full_answers()), now=NOW
    )
    assert code == 1
    assert out.read_text(encoding="utf-8") == "previous\n"
