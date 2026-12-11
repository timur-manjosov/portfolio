# timurmanjosov.com

Personal site of Timur Manjosov: what I build, what I write, how to reach
me. English only, static, no cookies, no trackers, no third-party requests.
Revision 7, "Gold-Bug": fintech with a dash of cypherpunk. A vault-dark and
a paper-light palette in gold, live GitHub numbers, and articles in a
hash-chained ledger with OpenTimestamps proofs.

Built with [Astro 7](https://astro.build/) as a fully static site and served
by Caddy on my own server. Why Astro: [`docs/adr/0001-stack.md`](docs/adr/0001-stack.md).

## Setup

```sh
npm ci          # Node ≥ 22; Python ≥ 3.11 for the GitHub data and the ledger verifier
npm run dev     # http://localhost:4321, drafts visible, live reload
npm run studio  # the local writing app (below)
```

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Dev server (drafts included) |
| `npm run build` | Production build → `dist/` (drafts excluded) |
| `npm run build:drafts` | Preview build with drafts → `dist-drafts/` (all `noindex`) |
| `npm run serve` | Serve `dist/` with the production headers and redirects (port 4321) |
| `npm run studio` | Gold-Bug Studio: write, preview, add images, commit and publish in the browser (127.0.0.1 only) |
| `npm run new:post`, `new:project` | Scaffold a post or project as a draft |
| `npm run edit -- <page \| post <slug> \| project <slug>>`, `edit:now` | Open the file in `$EDITOR`; sets `updated` on pages/projects, validates the frontmatter |
| `npm run publish` | Content update: build, change overview, confirm, switch, HTTP check, without a password after the go-live (`--dry-run`, `--rollback`; `docs/PUBLISHING.md`) |
| `npm run ots -- status\|stamp\|upgrade` | OpenTimestamps proofs of the article texts (`timestamps/`) |
| `npm run check` | **The gate** (below) |
| `npm run check:browser:system` | Playwright + axe with `/usr/bin/chromium`: both themes, 320–1280 px, no-JS, cookies, third parties, CSP violations, palette, filters, live data, proof box, feeds, redirects, motion (`check:browser` downloads its own Chromium) |
| `npm run check:articles:system` | Reruns every computation of the articles (`tests/articles/`) |
| `npm run check:prepush` | GO / NO-GO for every commit a push would upload: private values, server details, tokens, non-noreply e-mails, ignored files |
| `npm run verify:live` | Read-only check of the live site: sitemap URLs, headers + CSP, feeds, robots/llms, security.txt, ledger, GitHub data, 404, no scheduled post reachable |
| `npm run caddy:example` | Regenerate `deploy/Caddyfile.example` from `deploy/site-config.json` |
| `npm run screenshots` | Design review screenshots, light + dark → `.screenshots/` |

`npm run check` runs: lint, types, both builds, CSP, links, HTML, SEO/JSON-LD,
llms files, HTTP behaviour, every legacy URL (200 or one 301 to a 200),
GitHub data (Python and TypeScript validators against the same invalid
cases), the ledger (independent Python verifier, tamper cases, proofs),
the curve geometry, contrast, axe, drafts filter, leak check, build modes,
fixtures, scheduled posts, translations kept every number, publish against a
local web root, scaffolder/editor round trip, the studio's security cases,
images, post surfaces, article numbers, verify:live against broken
variants, pre-push exit codes, the Caddy generator, the deploy scripts
(apply PATH, a full stage with broken variants and the revert log, the
publish helper against hostile archives, go-live against stubs), Python
(ruff, mypy --strict, pytest) and `npm audit`.

## Checks: CI and local

CI (`.github/workflows/check.yml`, on pushes and pull requests) runs
`npm run check` (with Python and its pinned dev tools), the browser suite,
ShellCheck, the Caddyfile example check, `caddy adapt` and an external link
check (lychee). Read-only token, no secrets, no private file, and it never
deploys.

Only local: `npm run check:prepush`, the release rehearsal
(`deploy/build-release.sh --test-only`), Lighthouse
(`npm run report:lighthouse`), the screenshot review, and everything on the
server.

## Content

All content is Markdown in `src/content/`, validated against the schemas in
`src/lib/content-schemas.ts` (shared by Astro, the editing tools and the
studio). Writing and publishing without touching code, in German:
[`docs/PUBLISHING.md`](docs/PUBLISHING.md).

```
src/content/
  blog/<slug>.md            articles → /writing/<slug>/ (topic: mathematics, computer-science,
                            cryptography, opinions → /writing/<topic>/)
  blog/<slug>/…             images of an article
  projects/<slug>.md        project texts → /work/<slug>/
  pages/<slug>.md           about, now, contact, privacy
src/data/github-snapshot.json   GitHub numbers at build time (fresh ones per release)
timestamps/<slug>/*.md.ots      OpenTimestamps proofs of the article texts
```

- **Dates and scheduling:** `date` is a Berlin calendar day. A post dated in
  the future is left out of production builds completely and appears with
  the first build on or after its date.
- **Images:** next to the post, optimised at build time; missing alt text,
  external or raw-HTML images fail the build.
- **Maths:** `$…$` inline, `$$…$$` as a block, rendered to MathML at build
  time; a TeX error fails the build.
- **Ledger:** every published article's Markdown twin is hashed
  (`d_i = SHA-256(text)`) and chained (`h_i = SHA-256(h_{i-1} ‖ d_i)`) into
  `/ledger.json`; `tests/ledger/verify_ledger.py --base <url>` recomputes it
  without any code of the site.
- **GitHub data:** public repositories with the topic `showcase`;
  `server/refresh_github.py` (standard library only) writes
  `/data/github.json`, at release time and every six hours on the server.
  The page shows the build's numbers without JavaScript.

Open content questions: [`CONTENT-TODO.md`](CONTENT-TODO.md).

## Private data

Some values belong on the website but not in this repository: the contact
e-mail address, the PGP key, further accounts, the controller named in the
privacy policy, imprint data. They live in `private/site.private.yaml`
(git-ignored; field reference: [`site.private.example.yaml`](site.private.example.yaml),
schema: `src/lib/private-schema.ts`). The studio's SSH target lives in
`private/studio.env`.

```sh
npm run build                       # public mode: private sections left out
npm run dev:private                 # dev server with private data
npm run build:release               # release mode (deploy/build-release.sh uses it)
```

`npm run check:private` (part of `check`) fails if any private value
appears in a tracked file. `private/` does not make anything secret: what
the site renders is public once it is live; `private/` only keeps the
values out of the repository and its history.

## Deployment

First go-live of revision 7, one command and one sudo password
([`docs/GO-LIVE.md`](docs/GO-LIVE.md)):

```sh
./go-live.sh <ssh-target>
```

It merges the pull request, builds and checks a release, stages it, shows
the dry run, and runs `apply-on-server.sh` with sudo: the site, the
Caddyfile, the GitHub refresh timer and a helper that lets later content
updates go live without a password. One command undoes it all
(`docs/DEPLOY.md` §6). Content updates afterwards: `npm run publish` or the
studio. Header, redirect or caching changes: `./ship.sh <ssh-target>`.

## Principles

- Static HTML; every page fully readable without JavaScript. Scripts only
  add: theme, command palette (Ctrl/Cmd+K), work filter, live GitHub
  numbers, the ledger proof box, the hero decrypt and the curve animation
  (home page: 6.9 KB JS and 8.2 KB CSS gzip, measured).
- Motion only where it explains something, and none under
  `prefers-reduced-motion`.
- Strict CSP (`default-src 'self'`, no `'unsafe-inline'`): no inline
  scripts or styles, enforced by `tools/check-csp.mjs`.
- No runtime requests to third parties, no cookies, no analytics.
- WCAG 2.2 AA in both palettes, one `h1` per page, semantic landmarks,
  JSON-LD; every colour pair checked by `tools/check-contrast.mjs`.

## Documentation

- [`docs/DECISIONS.md`](docs/DECISIONS.md): all decisions (revision 7: R7-D…)
- [`docs/GO-LIVE.md`](docs/GO-LIVE.md): the go-live command
- [`docs/DEPLOY.md`](docs/DEPLOY.md): deployment, server parts, revert, residual risk
- [`docs/PUBLISHING.md`](docs/PUBLISHING.md): writing and publishing without code (German)
- [`docs/VERIFICATION.md`](docs/VERIFICATION.md): measured results
- [`docs/adr/0001-stack.md`](docs/adr/0001-stack.md): stack decision
- `docs/history/`: audits and migration notes of the earlier versions
