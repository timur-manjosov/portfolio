# CLAUDE.md

Guidance for working in this repo. Since revision 7 ("Gold-Bug", 2026-12) the
site is an English-only Astro 7 static site: work (projects with live GitHub
numbers), writing (articles in a hash-chained ledger with OpenTimestamps
proofs), about, contact. User-facing docs: `README.md`. Decisions and their
reasons: `docs/DECISIONS.md` (R7-D… for this revision), `docs/adr/0001-stack.md`.
The Eleventy site lives under the tag `pre-redesign`, the bilingual Astro
site of revisions 1–6 in the git history.

## Philosophy

- **Fintech with a dash of cypherpunk.** Two palettes from one token set:
  "vault" (dark, default for `prefers-color-scheme: dark`) and "paper"
  (light), gold accent, tabular numbers. STIX Two Text for running text,
  Inter for interface and headings, JetBrains Mono for numbers, hashes and
  code, STIX Two Math (subset) for formulas, all self-hosted
  (`tools/subset-fonts.mjs`). Motion where it explains something: hero
  decrypt, the elliptic-curve animation (`src/scripts/curve.ts`, frames
  only while visible), chart draw-in, reveal. Every animation is off under
  `prefers-reduced-motion`, and nothing runs in the background
  (`check:browser` counts frames of a hidden tab). The old rules "calm, no
  animation loops", the violet/teal palette and the frozen dark palette
  no longer apply (Timur, 2026-12-10).
- **Static output, no server runtime for the site.** `astro build` →
  `dist/`, served by the host-installed Caddy. Node is needed at build
  time only. The one server-side process is the GitHub refresh
  (`server/refresh_github.py`, systemd timer, user `goldbug`), which only
  writes `<web root>/data/github.json`.
- **Progressive enhancement is a hard rule.** Every page must be fully
  readable without JS: numbers, charts and the curve are rendered at build
  time; scripts (theme, command palette, work filter, live GitHub data,
  proof box, animations) only add, and their controls stay `hidden` until
  the script reveals them. `/theme-init.js` sets `.js` on `<html>` before
  first paint, so revealing them causes no layout shift.
- **Strict CSP compatibility.** The live CSP is `default-src 'self'`,
  `script-src 'self'`, `style-src 'self'`, without `'unsafe-inline'` and
  without hashes. So: no inline `<script>` (except JSON-LD data blocks), no
  `<style>`, no `style=""`, no `on…=` handlers, nothing from another origin;
  animations change SVG attributes, never inline styles. Do not use Shiki,
  KaTeX HTML output or Pagefind. `tools/check-csp.mjs` enforces this on
  every build.
- **No third parties at runtime, no cookies, no analytics.** The browser
  fetches `/data/github.json` from the site itself, never from GitHub.
- **Facts only.** Content about Timur comes only from verifiable sources
  (his brief, the old site, public GitHub). Never publish address, phone,
  birth date, family, employer, health, finances, political or religious
  views, server IPs or infrastructure details. Unknowns go to
  `CONTENT-TODO.md` as `TODO(Timur)`.

## Structure

```
astro.config.ts        static output, English only, markdown pipeline
src/content.config.ts  collections; the Zod schemas live in src/lib/content-schemas.ts (shared with the
                       editing tools and the studio; build fails on invalid frontmatter)
src/content/           blog/<slug>.md (+ images in blog/<slug>/), projects/<slug>.md, pages/<slug>.md
src/text.ts            ALL interface strings (`t[...]`); client scripts read them from data-msg-* attributes
src/data/              site.ts (public facts + private layer), private.ts, topics.ts (the four topics),
                       crawlers.ts, github-snapshot.json (GitHub numbers when no fresh data is available)
src/lib/               content helpers, routes registry (sitemap/llms/palette), SEO/JSON-LD, feeds, ledger.ts
                       (hash chain, proofs from timestamps/), github-schema.ts (schema 1 validator, same cases
                       as the Python one), curve.ts (geometry of the hero curve), rehype/remark plugins,
                       markdown-twin.ts, schedule.ts (posts dated after the build day)
src/pages/             routes: /, /work/, /writing/<topic>/, /writing/<slug>/, /about/, /contact/, /privacy/,
                       feeds, sitemap.xml, robots.txt, llms(-full).txt, ledger.json, data/github.json,
                       timestamps/<slug>/<file>.ots, Markdown twins (<page>/index.md), security.txt (private)
src/components/, src/layouts/, src/scripts/ (client TS), src/styles/ (tokens.css, global.css)
server/                refresh_github.py (stdlib) + pytest suite with recorded API answers; pyproject.toml
timestamps/            OpenTimestamps proofs of the article texts (tools/ots.mjs)
tests/                 ledger/verify_ledger.py (independent verifier), articles/ (computations behind every
                       post), fixtures/ (example posts for test builds, legacy URLs), curve.test.mjs
tools/                 check scripts, scaffolder, edit-content, studio/ (Gold-Bug Studio), publish.mjs,
                       ots.mjs, local server, Caddy block generator, verify-live.mjs, check-audit.mjs
deploy/                site-config.json (headers, redirects, GitHub data path, publish), Caddyfile.example
                       (generated), build-release.sh, stage.sh, apply-on-server.sh (go-live and Caddy changes;
                       installs the server parts, writes revert.sh), publish-on-server.sh, goldbug-publish.sh
                       (passwordless content updates) + sudoers template, systemd/ (refresh service + timer)
go-live.sh             the one-command go-live (merge, build, stage, dry run, apply, verify)
```

## Rules of thumb

- **UI text** goes into `src/text.ts`, never hard-coded in templates or
  client scripts.
- **Colours** only as tokens in `src/styles/tokens.css`. `global.css` must
  not contain literal colours (`tools/check-contrast.mjs` fails otherwise).
  Keep the dark palette of the media query and `[data-theme="dark"]`
  identical. A new colour pair needs an entry in the contrast check.
- **New page type:** add it to `src/lib/routes.ts` so the sitemap, llms.txt
  and the command palette pick it up.
- **Old URLs:** every URL in `tests/fixtures/legacy-urls.txt` must answer
  200 or exactly one 301 to a 200 (`check:legacy-urls`); redirects live in
  `deploy/site-config.json`.
- **Posts:** `npm run new:post` or the studio; `topic` is one of the four in
  `src/lib/content-schemas.ts`; dates are Berlin calendar days, a future
  date means "scheduled"; never backdate. Every number in a post comes from
  a script in `tests/articles/` with asserts. Images next to the post with
  alt text; no external images. A published text changes its ledger hash:
  that is intended, the old proof stays valid for the old text.
- **Frontmatter fields:** change `src/lib/content-schemas.ts` only.
- **GitHub data:** schema changes need both validators
  (`server/refresh_github.py`, `src/lib/github-schema.ts`) and
  `server/tests/fixtures/invalid.json`; `check:github-data` holds them to
  the same cases. The refresh keeps the previous file on any error.
- **Headers, redirects, caching:** edit `deploy/site-config.json` or
  `tools/caddy-site-block.mjs`, then `npm run caddy:example`. Never edit
  the generated block in the live Caddyfile by hand. Security headers may
  only get stricter (the generator refuses weaker ones).
- **Deploy scripts:** `apply-on-server.sh` records every change in its undo
  log before making it; a new server file goes through `put_file`.
  `goldbug-publish.sh` may only get stricter (`check:goldbug-publish`).
  The file lists of build-release, stage and apply must agree
  (`check:apply-stage`).
- **Personal data** (e-mail, PGP, further accounts, controller, imprint):
  only in `private/site.private.yaml`; the studio's SSH target only in
  `private/studio.env`. Never in a tracked file (`npm run check:private`).
- **Crawlers:** `src/data/crawlers.ts`; `robots.txt` follows (`docs/SEO.md`).
- **Metadata of the Bitcoin post** names the topic only; `check:post-surfaces`
  keeps a word list for its metadata surfaces (DECISIONS R6-D14).

## Build, check, deploy

```sh
npm ci
npm run dev           # drafts visible
npm run studio        # Gold-Bug Studio (local writing app, 127.0.0.1)
npm run check         # the full gate, must be green before any commit/PR (needs Python 3.11+
                      # and server/requirements-dev.txt for check:python)
npm run check:browser:system  # Playwright suite with /usr/bin/chromium (CI: check:browser)
npm run check:prepush # GO / NO-GO before any push; check its exit code, never pipe it through tail
./go-live.sh <ssh-target>      # first Gold-Bug go-live: merge, build, stage, dry run, apply (sudo), verify
./ship.sh <ssh-target>         # later Caddy changes: build-release → stage → confirm → dry run → apply
npm run publish [-- --dry-run|--rollback]  # content updates; passwordless through goldbug-publish
npm run verify:live   # read-only check of the live site after an upload
```

`apply-on-server.sh` (via `go-live.sh` or `ship.sh`) is the only path that
changes the Caddyfile or installs server parts; it writes
`/var/backups/goldbug/<id>/revert.sh`, the one-command revert
(`docs/DEPLOY.md` §6). `publish` reuses `build-release.sh`, switches
`<web root>/current` between releases and refuses when the Caddy block
would change. None of them ever pushes.

Commits that go to GitHub carry the noreply address
(`291018608+timur-manjosov@users.noreply.github.com`).

The repository is public: no server paths, host names or account names in
tracked files (placeholders `<web root>`, `<ssh-target>`). `apply-on-server.sh`
runs as root on the VPS. Aura (`aura.timurmanjosov.com`) has its own Caddy
block and containers on the same host: never touch them. The generator
proves the rest of the Caddyfile stays byte-identical.

`npm run audit` (`tools/check-audit.mjs`) fails on moderate or worse,
except named build-time-only advisories without any fixed version (none
since R7). katex and css-what are pinned past their advisories by
`overrides` entries.

## GitHub-Workflow

- Arbeite bei GitHub-Aufgaben eigenständig über gh-CLI/GitHub-MCP-Tools, wie ein Senior Developer, nicht wie ein Assistent, der nach jedem Schritt nachfragt.
- Bugfixes laufen über Branch → PR — bewusste Ausnahme von der sonstigen Direkt-auf-main-Praxis dieses Repos, nur für Fixes. ship.sh/direkter Deploy bleibt für alles andere unverändert. Branch-Naming: fix/<issue-nummer>-<kurzer-slug>. PR-Text enthält "Fixes #<nummer>" für automatisches Schließen beim Merge.
- Der CI-Workflow (`.github/workflows/check.yml`) prüft nur, er deployt nie. Deployment bleibt ein manueller Schritt innerhalb einer Session (siehe "Build, check, deploy").
- Sicherheitsrelevante Funde mit echtem Exploit-Potenzial NICHT als öffentliches Issue — die Seite ist live und öffentlich erreichbar. Stattdessen gesondert im Bericht melden.

## Testing

`npm run check` ist die Testsuite (Lint, Typen, beide Builds, CSP, Links, HTML-Validierung, SEO/JSON-LD/Sitemap, HTTP-Verhalten inkl. Redirects und 404, WCAG-Kontrast, axe, Entwurfsfilter, Alt-URLs, Ledger, GitHub-Daten, Studio, Caddy-Generator und Deploy-Skripte, Python, `npm audit`). `npm run check:browser` ergänzt Playwright im echten Browser. Playwright ist Test-Zeit-Dependency, kein Widerspruch zu "no client-side dependencies".

Maschinell zu verifizieren vor jedem PR:
- HTTP-Response-Header (Security-Header, Caching)
- DOM-/ARIA-Zustände (z. B. aria-pressed/aria-expanded synchron zum echten Zustand)
- WCAG-Kontrastverhältnis betroffener Farbpaare
- Layout-Overflow bei verschiedenen Viewport-Breiten
- Kein Speicher- oder CPU-Verbrauch im Hintergrund (Animationen seit R7 nur mit Begründung, nur solange sichtbar, nie unter reduzierter Bewegung; `check:browser` zählt die Frames)
- `npm audit` sauber, oder explizit als nicht-blockierend dokumentiert

NICHT maschinell geprüft, sondern manuell von Timur: die generelle visuelle/künstlerische Wirkung der Seite — eigene, bewusst subjektive Bewertung, keine Bugfix-Abnahme.

# GitHub-Workflow

- Arbeite bei GitHub-Aufgaben eigenständig über gh-CLI/GitHub-MCP-Tools, wie ein Senior Developer.
- Branch → Fix → Hacker-Phase auf die neue Änderung → PR mit "Fixes #<nummer>" → Merge nur wenn Hacker-Phase bestanden. Branch-Naming: fix/<issue-nummer>-<kurzer-slug>.
- Läuft live auf dem VPS mit echten Nutzern (analog zu Epiphyte) — sicherheitsrelevante Funde mit echtem Exploit-Potenzial NICHT als öffentliches Issue, stattdessen gesondert im Bericht melden.
- Automatisierte Tests sind die einzige Abnahme, keine manuelle Testung.
