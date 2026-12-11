# Test data for `server/refresh_github.py`

## recorded.json

Real answers of `api.github.com`, recorded on 2026-12-10 with `gh api -i`
from the repository `timur-manjosov/portfolio` (the only repository the
recording session could reach):

| Key | Request |
|---|---|
| `responses[…per_page=100]` | commits since 2026-06-13T12:00:00Z, one page (22 commits) |
| `responses[…per_page=10]`, `…&page=2`, `…&page=3` | the same commits in three pages, with GitHub's real `Link` headers |
| `repository` | `GET /repos/timur-manjosov/portfolio` |

Kept: status, the `content-type` and `link` headers, the body. Removed for
the public repository: every `verification` object (signature payloads), and
every e-mail address inside a string is replaced by `redacted@example.invalid`.
Nothing else was changed.

Not recorded (the session had no access to them): the repository listing
`GET /users/timur-manjosov/repos`. The tests build it from the recorded
repository object (`repo_entry()` adds the topic `showcase` and applies the
change each test names), which has the same fields as a listing entry.

To record again (needs access to the repository):

```sh
gh api -i "repos/timur-manjosov/portfolio/commits?since=2026-06-13T12%3A00%3A00Z&per_page=100"
gh api -i "repos/timur-manjosov/portfolio"
```

The window start in the URL is exactly 26 weeks before the tests' `NOW`
(2026-12-12T12:00:00Z); keep both in step.

## invalid.json

One valid example and 27 invalid ones, one problem each. pytest
(`validate` in Python) and `tools/check-github-data.mjs` (`parseGithubData`
in TypeScript, used by the build and the browser) must both reject every
case, so the two validators cannot drift apart.
