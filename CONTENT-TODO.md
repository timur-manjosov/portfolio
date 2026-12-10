# Content TODO: decisions and texts for Timur

What the Gold-Bug relaunch (revision 7, 2026-12-10) could not decide or write
without you, by priority. Files with `status: draft-review` are texts I wrote
or translated; set `ready` once you have read and approved one. A release
build warns about the remaining count but does not stop.

## 1. Before going live

- [ ] **Fill in `private/site.private.yaml`** (git-ignored):
      `cp site.private.example.yaml private/site.private.yaml`, then replace
      every value. Required for a release: `contact.email` and
      `legal.controller`. Optional: `contact.pgp` (publishes `/pgp-key.asc`),
      further `accounts`, `legal.imprint` (the imprint page exists only if
      name, address and e-mail are complete). Extra About text goes into
      `private/content/en/about-extra.md`. `npm run check:private` fails if
      a value shows up in a tracked file.
- [ ] **Imprint: needed or not?** Without `legal.imprint` there is no
      imprint page; `/imprint/` then answers 404 and the footer leaves the
      link out. Whether a personal site without commercial intent needs one
      is a legal question I cannot answer (§5 DDG; not legal advice).
- [ ] **Read the privacy policy** (`src/content/pages/privacy.md`). New
      since R7: the section on project data from GitHub (the server fetches
      the public GitHub API every 6 hours; visitors never contact GitHub)
      and the in-browser hash check. Everything else is unchanged from the
      server configuration read in October. Re-check it after every
      Caddyfile change.

## 2. English only (R7)

- [ ] **Two posts were translated from German** by me, same paragraphs,
      numbers, formulas and code (`npm run check:translations` compares
      them with the German originals, which stay in git history at
      `70176cc`):
  - *Content Security Policy for static sites* (2026-11-06)
  - *Subset Sum: NP-complete and still often easy* (2026-11-13)

  Read both; their dates are the original publication dates.
- [ ] **The German Bitcoin post (your own text) is no longer on the site.**
      Only the English translation remains, still `status: draft-review`.
      If you want the German original online somewhere, tell me where.
- [ ] Every German URL redirects with a single 301 to its English
      counterpart (`npm run check:legacy-urls`, 170 URLs). Links to German
      posts that have an English version now point to it.

## 3. Texts to read (`status: draft-review`)

- [ ] **Home:** the hero line "I understand things by building them." is
      from the brief. The one sentence under `03 / about` and the now card
      come from `src/text.ts` and `src/content/pages/now.md`.
- [ ] **About** (merges About, Uses and Now): written from your briefs, the
      old site, your repositories and your GitHub profile README. Topics on
      the blocklist (religion, finances) are not used anywhere.
- [ ] **Now** (`src/content/pages/now.md`, updated 2026-12-10): written from
      the commit history of git-obit and vector-calculator. Keep the date
      current; `npm run studio` has an editor for it.
- [ ] **Project texts:** aporia, aura, epiphyte, git-obit, saeculum
      (published), gauss-trainer and vector-calculator (`draft: true`,
      visible only in `npm run dev`). Open points from earlier revisions:
  - Aura's README still describes "Phase 0"; the commits are further.
  - Saeculum is shown as **paused** (no commit since 10 August 2026).
- [ ] **Launch posts** (all five): every number comes from a script under
      `tests/articles/` (`npm run check:articles:system`); the fact check of
      the Bitcoin post is in `docs/VERIFICATION.md` (R6 §3), items marked
      "nur gemeldet" are still yours to decide.

## 4. GitHub

- [ ] **Showcase topics** (my session could not set them): the commands are
      in `docs/DEPLOY.md` (section "GitHub data"). The topic decides which
      repositories appear on `/work/`; tulipa is deliberately not in it.
- [ ] The `portfolio` repository description still says "Vanilla
      HTML/CSS/JS, no build step". Update it after the merge.

## 5. Decisions with a conservative default

- [ ] **Topics** are fixed in `src/data/topics.ts` (mathematics,
      computer-science, cryptography, opinions). Their slugs are reserved:
      no post can take one.
- [ ] **Analytics:** none. Server-side log analysis would need an access
      log and a privacy-policy update.
- [ ] **AI crawlers:** allowed. One switch per group in
      `src/data/crawlers.ts`.
- [ ] **OG images** are generated (`tools/og-images.mjs`,
      `tools/brand-assets.mjs`) in the vault palette. Check that you like
      them.

## 6. After going live

- [ ] Remove old release directories from the web root once you no longer
      need to roll back to them (`docs/DEPLOY.md`).
- [ ] Close the open GitHub issues that concern the old design.
