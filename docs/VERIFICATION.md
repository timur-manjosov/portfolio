# Verification

# Revision 7, Gold-Bug (2026-12-11)

New design, English only, GitHub data, ledger and OpenTimestamps, studio,
go-live in one command (`docs/DECISIONS.md` R7). Measured on 2026-12-11,
branch `redesign-gold-bug`, in a cloud container (Node 22.23, Python 3.13,
Chromium 158 at `/usr/bin/chromium`, Lighthouse 13 via `npx`).
"Measured" = a tool ran and printed the number; "looked at" = screenshots
were viewed; "not verified" = no run.

## R7 §1. The gate

`npm run check`: 37 steps, all green. In this container the chain runs as
root, and `check:publish` refuses root by design (`--local must not run as
root`), so the chain stops there; the steps after it were run in the same
order separately (green), and `check:publish` as a normal user on a copy of
the tree: 50 cases green. Highlights (measured):

| Check | Result |
|---|---|
| `check:legacy-urls` | 170 old URLs: 11 × 200, 159 × one 301 to a 200 |
| `check:github-data` | Python and TypeScript validators reject the same 27 invalid cases |
| `check:python` | ruff, ruff format, mypy --strict, 60 pytest cases |
| `check:ledger` | independent verifier on the build, 9 tamper cases, OTS with an offline client, byte-identical second build |
| `check:curve` | 2501 frames on the curve, chord, mirror, Vieta, inside the view |
| `check:studio` (`--chromium`) | 76 cases |
| `check:publish` (normal user) | 50 cases, including a symlink in the build (refused) |
| `check:apply-stage` | 13 staged files agree across build, stage and apply; dry run on a stage from the real build; 6 broken stages refused; the revert log restores a scratch tree exactly |
| `check:goldbug-publish` | 36 cases as root, 37 as a normal user; `visudo -cf` accepts the rule |
| `check:go-live` | 13 cases against stubs |
| `npm audit` | 0 advisories |

`check:browser:system`: 42 axe runs (both palettes), 126 width checks
(320–1280 px, no horizontal scroll), 21 pages without JS, theme, palette,
work filter, live GitHub data (fresh, shrunk, hostile markup in a new
repository, broken, not JSON), proof box (intact, tampered), 5 feeds, 15
redirects, 15 motion checks, no animation frames off screen or in a hidden
tab. Green.

## R7 §2. Budgets (measured, local server with production headers)

| Page | JS gzip | CSS gzip |
|---|---|---|
| `/` | 6.9 KB (budget 30) | 8.2 KB (budget 40) |
| `/work/` | 5.3 KB | 8.2 KB |
| `/writing/` | 2.9 KB | 8.2 KB |
| an article | 3.6 KB | 8.2 KB |

Lighthouse 13, mobile and desktop, `/`, `/work/`,
`/writing/elliptic-curve-group-law/`: performance, accessibility, best
practices and SEO 100 each, CLS 0. The first mobile runs of `/` and
`/work/` aborted with Lighthouse's trace error `NO_NAVSTART` (score shown as
0, no metric); two reruns each: 100, LCP 1.1–1.2 s (simulated throttling).

## R7 §3. Hacker phase (new surfaces)

- **Publish helper:** arguments, hostile `PATH`, 14 hostile archives
  (symlink, hard link, FIFO, device, `..`, absolute, bare, space, newline,
  non-ASCII, arrow names, empty, not gzip), size, entry and unpacked limits,
  lock: all refused before anything runs (`check:goldbug-publish`).
- **Release archive:** a symlink in `site.tar.gz` passed `apply-on-server.sh`
  and `publish-on-server.sh` (names were checked, types not). Fixed;
  tests in `check:apply-stage` and `check:publish` (R7-D12). Not reachable
  from outside before the fix (the archive was built locally).
- **Studio:** DNS rebinding (Host), cross-site writes (Origin, fetch
  metadata, CSRF header), path traversal and symlinks, oversize bodies,
  SVG and mislabelled images, invalid frontmatter: refused (`check:studio`).
- **GitHub data in the browser:** markup in a repository description arrives
  as text (browser suite); invalid data and data missing a built
  repository are ignored.
- **Refresh script:** foreign `Link: next` hosts, rate limits, malformed
  answers, control characters, oversized strings: previous file kept
  (pytest).
- No finding with real exploit potential against the live site.

## R7 §4. Not verified

- The real run of `apply-on-server.sh` on the server (Caddy, systemd, sudo,
  `sudo -n` with an archive on stdin): first run is the go-live.
- A live run of `refresh_github.py` against api.github.com (sandbox proxy
  refused it); tested with recorded answers of this repository only.
- OpenTimestamps against the real calendars (refused by the sandbox); no
  article is stamped yet.
- `systemd-analyze security`: exposure 1.1, measured offline here, not on
  the server.
- The visual effect of the design (Timur's own judgement).

# Revision 6 (2026-11-14)

Design, visibility for search engines and AI systems, the Bitcoin article,
Aporia, maintenance (brief `prompts/portfolio-umbau-6.md`). Measured on
2026-11-14, branch `r6-update`, Node v26.13.1, system Chromium
157.0.8103.38 (`/usr/bin/chromium`), Lighthouse 13.6.0 via `npx`.

## R6 §1. Before (state of `origin/main`, 88655f4)

**Gate:** `npm run check` ran through every step and failed only at the
last one, `npm audit --audit-level=moderate`: a new **moderate** advisory
for `astro` ≤ 7.4.6 (GHSA-mh32-jxcr-mh9f, XSS via attribute injection in
dynamic tag names; the second advisory GHSA-r3h5-4585-7x3w concerns the
image endpoint of `@astrojs/node`, which this static site does not use),
plus low ones for `fast-xml-parser` (via `@astrojs/rss`) and `katex` (via
`remark-math`). Fixed in R6 §2.8 b.

**Transfer size and layout shift** (`node tools/measure.mjs dist`, a real
browser at 390 px against the local server with the production headers,
including one scroll-through; text resources gzip, fonts and images as
served):

| Page | Requests | HTML | CSS | JS | Fonts | Images | Total (KB, gzip) | CLS |
|---|---|---|---|---|---|---|---|---|
| Start DE `/de/` | 7 | 4.1 | 7.7 | 1.2 | 47.1 | 0.3 | 60.5 | 0.000 |
| Start EN `/en/` | 7 | 4.1 | 7.7 | 1.2 | 47.1 | 0.3 | 60.4 | 0.000 |
| Blog index `/de/blog/` | 7 | 2.9 | 7.7 | 1.2 | 47.1 | 0.3 | 59.2 | 0.000 |
| Long post (maths, code) `/de/blog/doppelausgabe-whitepaper-nachgerechnet/` | 8 | 12.1 | 7.7 | 1.2 | 441.0 | 0.3 | 462.4 | 0.000 |
| Projects `/en/projects/` | 8 | 2.8 | 7.7 | 1.8 | 47.1 | 0.3 | 59.7 | 0.000 |
| Project page `/de/projects/aura/` | 7 | 3.4 | 7.7 | 1.2 | 47.1 | 0.3 | 59.7 | 0.000 |
| About `/de/about/` | 7 | 4.3 | 7.7 | 1.2 | 47.1 | 0.3 | 60.7 | 0.000 |
| Now `/de/now/` | 7 | 2.6 | 7.7 | 1.2 | 47.1 | 0.3 | 58.9 | 0.000 |
| Not found `/de/does-not-exist/` | 7 | 2.2 | 7.7 | 1.2 | 47.1 | 0.3 | 58.6 | 0.000 |

The long post's 441 KB of fonts are Inter (47 KB) plus the unsubsetted
STIX Two Math (394 KB), fetched on every page with a formula.

**Lighthouse** (mobile, default config, `node tools/lighthouse.mjs dist`,
local server with gzip like Caddy's `encode`):

| Page | Perf. | A11y | Best Pr. | SEO | FCP | LCP | TBT | CLS |
|---|---|---|---|---|---|---|---|---|
| Start DE `/de/` | 100 | 100 | 100 | 100 | 0.9 s | 0.9 s | 0 ms | 0 |
| Start EN `/en/` | 100 | 100 | 100 | 100 | 0.9 s | 0.9 s | 0 ms | 0 |
| Blog index `/de/blog/` | 100 | 100 | 100 | 100 | 0.9 s | 0.9 s | 0 ms | 0 |
| Long post `/de/blog/doppelausgabe-whitepaper-nachgerechnet/` | 100 | 100 | 100 | 100 | 0.9 s | 0.9 s | 50 ms | 0 |
| Projects `/en/projects/` | 100 | 100 | 100 | 100 | 0.9 s | 0.9 s | 0 ms | 0 |
| Project page `/de/projects/aura/` | 100 | 100 | 100 | 100 | 0.9 s | 0.9 s | 0 ms | 0 |
| About `/de/about/` | 100 | 100 | 100 | 100 | 0.9 s | 0.9 s | 0 ms | 0 |
| Now `/de/now/` | 100 | 100 | 100 | 100 | 0.9 s | 0.9 s | 0 ms | 0 |
| Not found `/de/404/` | 100 | 100 | 100 | 63 | 0.9 s | 0.9 s | 0 ms | 0 |

Lighthouse does not audit a document with status 404, so the not-found page
is measured at its own URL `/de/404/`; its SEO score is low by design
(`noindex`, no canonical).

**Contrast:** 116 colour pairs, all AA (`npm run check:contrast`); body
text `color-text` on `color-bg`: 16.26:1 light, 16.62:1 dark.

**Screenshots:** `.tmp/baseline/` (git-ignored), nine pages × 390/768/1280
× light/dark, with viewport tiles. Findings: `docs/DECISIONS.md`,
"Revision 6 / Befunde".

## R6 §2. Screenshot rounds (brief §2.4)

`node tools/screenshots.mjs dist --out .tmp/shots/<round>/ …` against the
local server with the production headers (CSP active), system Chromium.
Every round: CSP violations, console errors and horizontal overflow at
320 px are counted by the tool (all rounds: 0 problems).

**Working passes (w1)** while building the system: post DE 390/1280,
blog index, home 390/768/1280 light + dark, projects, project, About, 404,
/now. Fixed on the way: byline dots starting a wrapped line (390), stack
text too large in cards (selector specificity), date column too narrow
for "13. November 2026", hub left-aligned at 768, hub node order on
phones, the first h2 of a project page with a full section gap, `#` after
the TOC labels.

**Round 1 (r1):** 20 pages (home DE/EN, About, projects, project, blog
DE/EN, category, tags, links, contact, now, uses, search, privacy, 404,
four posts) × 360/390/768/1024/1280/1920 × light/dark, plus 200 % zoom at
1280, reduced motion at 390 and the print PDF of the double-spend post.

| Page | Width | Mode | Finding | Correction |
|---|---|---|---|---|
| all | 360 | both | Header in three rows (brand / tools / navigation) | ≤ 24rem: tighter gaps, 32 px icon buttons; two rows |
| ECC post | 360 | both | Table x/y: every cell "6, 11" broken onto two lines | Cells ≤ 12 characters `nowrap` (marked at build time); the table scrolls, edge shadow + hint visible |
| ECC post | 1024 | light | TOC entry "Ein Beispiel über" lost its formula 𝔽₁₇ (Astro skips raw MathML in heading text) | Labels from `rehype-article.ts` (`remarkPluginFrontmatter.tocLabels`): "Ein Beispiel über 𝔽₁₇" |
| home EN | 1920 | dark | Fine: hero, hub and list centred in the 72rem container, no stretched lines | – |
| ds post | print | – | Fine: no header/footer/TOC, text black on white, formulas intact, headings kept with their text | – |
| all | 1280 @ 200 % | light | Fine: one-column layouts, TOC as details, no overflow | – |

**Round 2 (r2):** home DE, ECC post, projects × 360/1280 × light/dark
after the fixes: header two rows at 360, header icons from the new icon
set, no new findings.

**Round 3 (r3, r3b, 2026-11-18)** after the Bitcoin post, Aporia and the
two posts that became due (CSP 2026-11-06, Subset Sum 2026-11-13): both
Bitcoin posts, Aporia DE/EN, CSP, Subset Sum, home DE, blog DE, projects
× 390/1280 × light/dark, print PDF of the German Bitcoin post; element
captures at 3× (`.tmp/zoom-el.mjs`) of every table, the formula and the
sources section.

| Page | Width | Mode | Finding | Correction |
|---|---|---|---|---|
| Bitcoin DE/EN | all | both | Table text "Stake-Konzentration", "Soft-Fork-Versuch", "BIP-110" with visibly spaced hyphens: Inter's tabular figures (`tnum`) widen the hyphen too (measured: "a-a" 22 → 25 px) | Tabular figures only in cells marked `cell-num` at build time (mostly figures, no hyphenated word); other cells proportional |
| Bitcoin DE/EN | 1280 | both | Line ending in "BIP-" with "360" on the next line; in the table "OP_CAT (BIP-" / "347)" | Identifiers "ABC-123" wrapped in `span.nobr` at build time (`rehype-article.ts`), code/maths untouched |
| all posts with tables | all | both | Rule under the last row shorter and fainter than the others (clipped by the scroll box's 8 px corner radius) | No rule under the last row |
| Bitcoin DE | 390 | both | Cycle table: "~170 $ (Jan. 2015)" broken over three lines although the table scrolls anyway | Numeric cells up to 24 characters stay on one line; the table scrolls with edge shadow and hint |
| Bitcoin DE | 390 | light | Opinion note: "(18." / "November 2026)" | `.notice time` does not wrap |
| Bitcoin DE | print | – | Fine: tables with caption and header rule, formula, sources, no navigation | – |
| Aporia, projects, home | 390/1280 | both | Fine: Aporia card in the grid and on the home page, fact box with stack and repo link | – |

Element captures after the fixes (r3b): all five tables at 390 light and
dark, the ECC and Subset Sum tables unchanged apart from the last rule.

## R6 §3. Bitcoin-Artikel

Timurs Text `prompts/bitcoin-artikel-quelle.md` (Stand 13./14.11.2026),
gesetzt als `/de/blog/bitcoin-was-in-den-naechsten-jahrzehnten-entschieden-wird/`
und übersetzt als `/en/blog/bitcoin-what-gets-decided-in-the-coming-decades/`.
Schalter `PERSÖNLICHE_ANGABEN: veröffentlichen` (nichts gestrichen).
"Z." = Zeile der Quelldatei. Abruf aller Quellen: **2026-11-17**. Mit `*`
markierte Quellen wurden über die Ergebniszusammenfassung der Websuche
gelesen, nicht als ganze Seite; alle anderen Seiten wurden selbst
aufgerufen. Der Stand wurde **nicht** nachgezogen (Vorschläge:
`docs/FINAL-REPORT.md`, Revision 6).

Statuswerte nach dem Auftrag: bestätigt / korrigiert / abgeschwächt /
entfernt / nicht verifizierbar / nur gemeldet. "Skript" =
`tests/articles/bitcoin_security_budget.py` (186 Prüfungen in DE + EN,
`npm run check:article-numbers`, dazu sechs absichtlich geänderte Zahlen,
die alle gemeldet werden).

### Faktencheck

| Aussage (Zitatanfang, Zeile) | Status | Quelle |
|---|---|---|
| Z. 5 „alle zehn Minuten kommt ein Block dazu“ | bestätigt | Whitepaper, Abschn. 7: „blocks are generated every 10 minutes“, https://bitcoin.org/bitcoin.pdf |
| Z. 6 „Alle vier Jahre halbiert sich die Belohnung … aktuell 3,125 BTC“ | bestätigt | 4. Halving, Block 840.000 am 20.4.2024, 6,25 → 3,125 BTC: The Block, https://www.theblock.co/post/289875 \*; 210.000 Blöcke ≈ 4 Jahre: Skript |
| Z. 9 „Der Hashprice sinkt, Miner steigen aus, die Difficulty passt sich an“ | bestätigt | Blockhead, 11.11.2026 (Hashprice Oktober −17,5 %, Kapazität verlässt das Netz unter ~31 $), https://www.blockhead.co/2026/11/11/bitcoin-miners-q3-three-majors-earn-most-of-their-revenue-from-ai-while-others-sell-bitcoin-to-fund-the-pivot/ |
| Z. 10 „Thomas Schelling (1960)“ | bestätigt | The Strategy of Conflict, Harvard University Press, Erstausgabe 1960 (ISBN 9780674840317 ist die Neuauflage) \* |
| Z. 13 „im Whitepaper mit einem einzigen Satz abgehandelt“ | bestätigt | Whitepaper, Abschn. 6: „Once a predetermined number of coins have entered circulation, the incentive can transition entirely to transaction fees …“ (ein Satz), https://bitcoin.org/bitcoin.pdf |
| Z. 15 „3,125 BTC × 144 … = 450 BTC … etwa 33 Millionen Dollar“ | bestätigt | Skript (33,3 Mio. $) |
| Z. 15 „Gebühren machen davon derzeit nur einen niedrigen einstelligen Prozentanteil aus“ | **korrigiert** → „nur unter einem Prozent“ | CCAF, „Funding Bitcoin's Future“, 20.10.2026: 0,67 % des Minerumsatzes in den 90 Tagen bis 4.10.2026, https://www.jbs.cam.ac.uk/2026/paying-for-bitcoins-security-as-the-subsidy-fades/ |
| Z. 17–34 Tabelle (450 / 225 / 112 / 56 / 28 BTC; ~33 / 17 / 8 / 4 / 2 Mio. $) | bestätigt | Skript; Ausnahme „Tabelle 1“: 112,5 / 56,25 / 28,125 abgeschnitten (Timurs Rundung) |
| Z. 35 „Versechzehnfachung … 1,18 Millionen … um 24 Billionen … 19 Prozent pro Jahr“ | bestätigt | Skript (1.184.000 $; 23,8 Bio. $ mit dem heutigen Bestand von 20,1 Mio. BTC; 18,9 %/Jahr) |
| Z. 35 „etwa die Größenordnung des gesamten Goldmarkts“ | bestätigt | WGC: 224.200 t oberirdischer Bestand Ende Q3 2026, „rund 30 Billionen US-Dollar“, https://www.gold.org/goldhub/data/above-ground-stocks \*; bei 3.879 $/oz am 13.11.2026 (Kitco \*) ≈ 28 Bio. $. Gemeldet: mit dem Bestand von 2040 (~20,9 Mio. BTC) wären es ~24,8 Bio. $ |
| Z. 36 „Die Difficulty passt sich alle zwei Wochen an“ | bestätigt | alle 2.016 Blöcke = zwei Wochen bei 10 min, https://en.bitcoin.it/wiki/Difficulty |
| Z. 37 „etwa sieben Transaktionen pro Sekunde“ | bestätigt | Croman et al. 2016, „On Scaling Decentralized Blockchains“: Obergrenze 3,3–7 Tx/s \* |
| Z. 39 Carlsten et al. (2016) | bestätigt | Abstract: bei reinen Gebühren hohe Varianz der Blockerträge, „fork a wealthy block“ wird attraktiv, Selfish Mining mit beliebig kleinem Anteil profitabel, https://www.cs.princeton.edu/~arvindn/publications/mining_CCS.pdf |
| Z. 39 Budish (2018) | bestätigt | NBER w24717: wiederkehrende Zahlungen an Miner müssen groß sein gegenüber dem einmaligen Nutzen eines Angriffs, https://www.nber.org/papers/w24717 |
| Z. 43 „Peter Todd hat das 2022 öffentlich vorgeschlagen“ | bestätigt | Blogpost „Surprisingly, Tail Emission Is Not Inflationary“, auf der bitcoin-dev-Liste am 9.7.2022 angekündigt, https://gnusha.org/pi/bitcoindev/Ysm%2FdsclRdCUaiJ5@petertodd.org \* |
| Z. 43 „die Reaktion war vernichtend“ | nur gemeldet | Wertung; der Thread zeigt deutlichen Widerspruch (u. a. Voskuil) |
| Z. 44 „Monero macht es seit Jahren“ | bestätigt | 0,6 XMR pro Block nach dem Ende der Hauptemission (Mai/Juni 2022), https://docs.getmonero.org/technical-specs/ |
| Z. 44 „0,5 BTC … 72 BTC täglich, rund 26.000 im Jahr, also etwa 0,12 Prozent“ | bestätigt | Skript (26.280 BTC; 0,125 %, Ausnahme „0,12 Prozent“: zwei Stellen abgeschnitten) |
| Z. 44 „Goldförderung … 1,5 bis 2 Prozent des Bestands“ | bestätigt | 3.672 t Förderung 2025 auf 219.891 t Bestand ≈ 1,7 %, https://www.gold.org/about-gold/gold-supply/gold-mining/how-much-gold-has-been-mined \* |
| Z. 44 „mehr als zehnmal knapper als Gold“ | bestätigt | Skript (Faktor 12 bei 1,5 %, 16 bei 2 %) |
| Z. 46 „Kydland/Prescott 1977, Nobelpreis 2004“ | bestätigt | „Rules Rather than Discretion“, Journal of Political Economy 85 (1977); Nobelpreis 2004 für „the time consistency of economic policy …“, Econlib-Biografie \*, Nobel-Hintergrundpapier \* (nobelprize.org antwortet automatischen Abrufen mit 403) |
| Z. 47 „geschätzt 3 bis 4 Millionen BTC … verloren“ | bestätigt | Chainalysis 2020: ~3,7 Mio. BTC (Decrypt \*); Glassnode ~3 Mio. \* |
| Z. 50 „Blockgrößendebatten haben 2017 … zur Spaltung geführt“ | bestätigt | Bitcoin Cash, 1.8.2017 \* |
| Z. 53 Merged Mining „funktioniert bereits in kleinem Maßstab“ | nur gemeldet | Einschätzung, in diesem Lauf nicht mit Zahlen geprüft |
| Z. 58 „Seit Taproot im November 2021“ | bestätigt | Block 709.632, 14.11.2021, https://www.blockchain.com/explorer/blocks/btc/709632 \* |
| Z. 58 „fast fünf Jahre“ | nur gemeldet | am 13./14.11.2026 genau fünf Jahre (Skript: 4,997 Jahre bis 13.11.) |
| Z. 63 CTV + CSFS: „Aktivierungsclient seit 30.03.2026, Schwelle 90 % …, Fenster bis März 2027“ | **korrigiert**: „(nur CTV)“ eingefügt | Der Client aktiviert nur BIP-119 (Bit 5, Start 30.3.2026, Timeout 30.3.2027, 1.815/2.016 = 90 %), Delving Bitcoin 9.2.2026, https://mirror.b10c.me/delvingbitcoin-org/2026-02-09-bip-119-ctv-activation-client-id2242.html; AMINA (CSFS nicht Teil) |
| Z. 63 „Signalisierung bei 0 %“ | bestätigt (Stand Sept. 2026) | Spark Research, 15.9.2026; für November keine neuere Quelle gefunden |
| Z. 65 OP_CAT: „seit März 2026 vollständig, über 74.000 Transaktionen im Testnetz, keine Aktivierungsparameter“ | bestätigt | Status „Complete“ seit 1.3.2026, ~74.000 Tx, keine Mainnet-Parameter: AMINA, 30.7.2026; Spark „74K+“. Gemeldet: die Transaktionen liefen auf Signet, einem der Testnetze |
| Z. 67 BIP-110 „im August 2026 an fehlender Miner-Zustimmung gescheitert“ | bestätigt | Spark: Abspaltung mit 2,53 % Hashrate nach zwei Blöcken stehen geblieben, https://www.spark.money/research/bitcoin-ossification-debate-protocol-evolution |
| Z. 68 „Im Juni 2026 unterzeichneten 66 Entwickler einen offenen Brief“ | **korrigiert**: 2026 → 2025 | Brief vom 9.6.2025, 66 Unterzeichner, https://ctv-csfs.com/; Diskussion auf bitcoin-dev im Juni 2025. Spark (Timurs Quelle) nennt fälschlich Juni 2026 |
| Z. 68 „fast sechs Monate ins Fenster hinein“ | **korrigiert** → „über sieben Monate“ | Fensterbeginn 30.3.2026 (Delving, s. o.); bis 13.11.2026 sind es 7,5 Monate (Skript) |
| Z. 69 Saylor: „gut finanzierte Entwickler als größte Gefahr“ | bestätigt | „The biggest danger is a very talented, well-funded, well-intentioned developer …“ (16.9.2025), Protos, 26.1.2026, https://protos.com/ambitious-developers-are-biggest-risk-to-bitcoin-says-michael-saylor |
| Z. 69 „Vertreten von der Knots-Seite“ | nur gemeldet | Zuspitzung: Dashjr lehnte CTV 2023 als Bedrohung ab (ForkLog \*), BIP-110 aus dem Knots-Umfeld ist aber selbst eine Konsensänderung |
| Z. 70 „wie 2017 bei Bitcoin Cash“ | bestätigt | s. Z. 50 |
| Z. 75 „ECDSA auf der Kurve secp256k1“ | bestätigt | gemeldet: seit Taproot zusätzlich Schnorr-Signaturen (BIP-340) auf derselben Kurve, für die Quantenfrage gleichwertig |
| Z. 75 „Das deutsche BSI rechnet mit zehn bis fünfzehn Jahren“ | bestätigt an Timurs Quelle, nur gemeldet | extraETF, 20.7.2026: das BSI „rechnet mit zehn bis fünfzehn Jahren bis zu einem kryptografisch relevanten Quantencomputer“, https://extraetf.com/de/news/etf-news/die-bedrohung-von-bitcoin-durch-quantencomputer-ist-real-aber-nicht-akut; auf den BSI-Seiten zur Post-Quanten-Kryptografie steht kein Zeitraum (Abruf der EN-Seite) |
| Z. 76 „Im Februar wurde BIP-360 aufgenommen, ein quantenresistenter Adresstyp“ | bestätigt | in das BIP-Repository gemergt, Bitcoin Magazine 12.2.2026 (P2MR, neuer Ausgabetyp), https://bitcoinmagazine.com/news/bitcoin-advances-toward-quantum-resistance |
| Z. 76 „Im April folgte BIP-361 von Jameson Lopp und fünf weiteren Entwicklern“ | bestätigt | CoinDesk, 16.4.2026 (veröffentlicht am 14.4.; feste Fünf-Jahres-Migration, danach Einfrieren) |
| Z. 77 „Changpeng Zhao schlug im Juli 2026 vor“ | **korrigiert**: Juli → Juni | Podcast „Galaxy Brains“ am 18.6.2026, crypto.news, 20.6.2026, https://crypto.news/cz-proposes-freezing-satoshi-bitcoin-stash-to-stop-quantum-theft/ (Berichte im Juli, z. B. coinpaprika 7.7.2026) |
| Z. 77 „Satoshi Nakamotos rund 1,1 Millionen BTC“ | bestätigt | Schätzungen 1,0–1,1 Mio. (coinpaprika: 1,1 Mio.; CoinDesk, crypto.news: ~1 Mio.) |
| Z. 78 Adam Back „plädiert für freiwillige Upgrades statt erzwungenem Stilllegen“ | bestätigt | CoinDesk, 16.4.2026, https://www.coindesk.com/tech/2026/04/16/bitcoin-s-quantum-debate-splits-as-adam-back-pushes-optional-upgrades-over-forced-freeze |
| Z. 78/80 „in sechzehn Jahren“, „seit sechzehn Jahren als verloren“ | nur gemeldet | Zählweise ab den letzten Bewegungen der frühen Coins (2010); ab dem Netzstart (Januar 2009) wären es fast 18 Jahre |
| Z. 84 Monero: feste Restbelohnung, Mining-Algorithmus für normale Prozessoren | bestätigt | RandomX seit 30.11.2019 (Block 1.978.433), https://docs.getmonero.org/technical-specs/ |
| Z. 84 „Konsensmechanismus mehrfach planmäßig geändert“ | nur gemeldet | gemeint sind die geplanten Netz-Upgrades: der PoW-Algorithmus wechselte 2018–2019 viermal (CryptoNight v1, v2, R, RandomX); das Verfahren blieb Proof of Work. Kein klarer Fehler |
| Z. 85 „ab dem 10. Juli 2027 verbietet Artikel 79 der EU-Geldwäscheverordnung …“ | bestätigt | VO (EU) 2024/1624, Art. 79 Abs. 1: Kredit-, Finanzinstitute und Anbieter von Kryptowerte-Dienstleistungen dürfen keine Konten führen, die Anonymisierung ermöglichen, ausdrücklich einschließlich Anonymitäts-Kryptowerten; Geltung ab 10.7.2027, https://www.springlex.eu/de/packages/aml/amlr-regulation/article-79/. Gemeldet: der Wortlaut verbietet das Führen solcher Konten; „handeln oder verwahren“ ist die praktische Folge |
| Z. 87 Lean Ethereum „im Juli 2026 von Vitalik Buterin und Justin Drake vorgestellt“ | **korrigiert** → „im Juli 2026 von Vitalik Buterin und zuvor von Justin Drake vorgestellt“ | Drake: Ethereum-Foundation-Blog 31.7.2025, https://blog.ethereum.org/2025/07/31/lean-ethereum; Buterin: X-Post 4.7.2026, The Block 5.7.2026 |
| Z. 87 „bis Ende 2029 über etwa sieben Hard Forks“ | bestätigt | Crypto Briefing, 4.11.2026 („approximately seven hard forks“, Ende 2029); The Block: sieben Upgrades bis 2029 |
| Z. 88 „weshalb Ethereum wieder inflationär geworden ist“ | bestätigt | Angebot seit Dencun (März 2024) wieder wachsend, The Block 5.2.2025 \*, Blockworks \* |
| Z. 105 Solana „Validator-Konzentration, Ausfallhistorie“ | bestätigt | Ausfälle 2021–2024, Helius, „A Complete History of Solana Outages“ \* |
| Z. 107 „Ethereum konnte seinen Konsensmechanismus komplett austauschen“ | bestätigt | The Merge, 15.9.2022, https://ethereum.org/roadmap/merge/ |
| Z. 110 „starteten am 11. Januar 2024 … bei etwa 46.000 Dollar … Hoch im Oktober 2025 bei über 126.000 … 2,7-Fache“ | bestätigt | Start 11.1.2024, Tagesspanne 45.605–49.111 $ (Kitco \*); Allzeithoch 126.296 $ am 6.10.2025, The Block 7.10.2025, https://www.theblock.co/post/373631/bitcoin-etfs-largest-daily-inflows-since-trump-election-blackrock-ibit-nears-100-billion-usd-aum; Faktor 2,74: Skript |
| Z. 110 „Rekord bei 61,19 Milliarden Dollar“ | **abgeschwächt** → „rund 61 Milliarden Dollar“ | 61,19 nicht auffindbar; The Block 7.10.2025: „around $61.5 billion“; SoSoValue-Werte je nach Tag 58–63 Mrd. \*. Der Monat (Oktober 2025) ist bestätigt |
| Z. 111 „Zwischen November 2025 und Februar 2026 … 6,38 Milliarden“ | bestätigt (im Rahmen der Anbieterunterschiede) | Monatswerte 3,5 + 1,1 + 1,6 + 0,206 ≈ 6,41 Mrd. $, CoinDesk 1.4.2026, https://www.coindesk.com/markets/2026/04/01/bitcoin-etfs-post-first-inflows-since-october-as-price-stabilizes; „$6.39 billion … four-month outflow streak“, circlo 2.3.2026 |
| Z. 111 „fiel Bitcoin von über 100.000 auf nahezu 60.000 Dollar“ | bestätigt | Tief 60.008 $ am 5./6.2.2026, The Block, https://www.theblock.co/post/388759/bitcoin-sees-flash-crash-60000 |
| Z. 112 „im Bereich von zwei Billionen … etwa 0,3 Prozent“ | bestätigt (Rechnung), nur gemeldet | Skript (0,32 %). Gemeldet: bei 60.000–100.000 $ lag die Marktkapitalisierung bei 1,2–2,0 Bio. $, die 6,38 Mrd. also bei 0,3–0,5 % |
| Z. 113 Gabaix und Koijen (2021): ein Dollar bewegt „um etwa fünf Dollar“ | bestätigt | NBER w28967: „investing $1 in the stock market increases the market's aggregate value by about $5“, https://www.nber.org/papers/w28967 |
| Z. 122–146 Zyklus-Tabelle (Hoch, Tief, Drawdown) | bestätigt | Spark-Glossar „Bear Market“ (~32/~2, ~1.150/~170, ~19.783/~3.122, ~69.044/~15.479 $), https://www.spark.money/glossary/bear-market; NYDIG über Motley Fool \*. Ausnahme „Drawdowns“: aus den eigenen gerundeten Werten 93,75 / 85,2 / 83,8 / 77,5 %, Abweichung < 1 Prozentpunkt (Skript) |
| Z. 131 „~1,5 Jahre“ bis zum neuen Hoch nach 2011 | nur gemeldet | Hoch 9.6.2011 (31,91 $), neues Hoch 27.2.2013, also 1,7 Jahre, Bitcoin Magazine \* |
| Z. 147 Mt.-Gox-Hack 2011, Mt.-Gox-Zusammenbruch, ICO-Blase, Terra/Luna, Celsius, Three Arrows, FTX | bestätigt | allgemein dokumentierte Ereignisse, in diesem Lauf nicht einzeln aufgerufen; gemeldet: der Hack (Juni 2011) löste den Absturz aus, das Tief kam im November |
| Z. 148 „in einem von sechzehn Fällen“ | nur gemeldet | stimmt für viermal Kopf (1/16); vier streng fallende Werte bei unabhängigen Ziehungen haben 1/24 (Skript). Die Aussage trägt |
| Z. 149 „2022 ohne Pensionsfonds“ | nur gemeldet | Zuspitzung, nicht als Tatsachenbehauptung geprüft |
| Z. 151 „Beim Halving 2024 sank das tägliche Neuangebot von 900 auf 450 BTC“ | bestätigt | Skript; The Block 20.4.2024 \* |
| Z. 153 „Die Jahre 2009 bis 2021 – Nullzins, teils Negativzins“ | bestätigt | Fed Funds nahe null 2009–2015 und 2020–2021 (FRED FEDFUNDS); EZB-Leitzinsen, https://www.ecb.europa.eu/stats/policy_and_exchange_rates/key_ecb_interest_rates/html/index.en.html |
| Z. 153 „Der Normalzustand der 1990er bis 2007 lag bei Leitzinsen zwischen 3 und 6 Prozent“ | nur gemeldet | Fed-Jahresmittel 1990–2007: 13 von 18 zwischen 3 und 6 %; Ausnahmen 1990 (8,1 %), 2000 (6,2 %), 2002–2004 (1,1–1,7 %), https://fred.stlouisfed.org/series/FEDFUNDS; EZB 2,0 % von Juni 2003 bis Dezember 2005. Als „Normalzustand“ vertretbar, kein klarer Fehler |
| Z. 154 „2022, die schnellste Zinswende der Geschichte“ | nur gemeldet | die schnellste seit Anfang der 1980er (NPR \*, WEF-Vergleich 1988–2022 \*); „der Geschichte“ ist eine Zuspitzung |
| Z. 154 „Bitcoin verlor rund 77 Prozent“ | bestätigt | s. Zyklus-Tabelle |
| Z. 155 „Russische und chinesische Aktien wurden Anfang des 20. Jahrhunderts wertlos“ | **korrigiert** → „in der ersten Hälfte des 20. Jahrhunderts“ | Russland 1917, China 1949 (Dimson/Marsh/Staunton, Global Investment Returns Yearbook \*) |
| Z. 155 „der Nikkei brauchte vom Hoch 1989 über 30 Jahre“ | bestätigt | Schlusshoch 38.915,87 am 29.12.1989, neues Hoch am 22.2.2024 (34 Jahre), nippon.com \* |
| Z. 161 Szenariorechnung (drei Werte) | bestätigt | Skript |
| Z. 163 Diversifikationsrendite „näherungsweise ½ × (Σwᵢσᵢ² − σₚ²)“ | bestätigt | Willenbrock (2011), Gl. 10, https://arxiv.org/abs/1109.1256 (gelesen über ar5iv) |
| Z. 166 „setzt die 12-Monats-Haltefrist neu an … steuerpflichtiges Veräußerungsgeschäft nach § 23 EStG“ | bestätigt | § 23 Abs. 1 Satz 1 Nr. 2 EStG (Frist ein Jahr), https://www.gesetze-im-internet.de/estg/__23.html; Tausch gilt als Veräußerung und Neuanschaffung: BMF-Schreiben vom 6.3.2025 (über CMS \*) |
| Z. 185 BIPs auf GitHub, mempool.space, Glassnode, Coin Metrics, Cambridge Mining Map | bestätigt | bekannte Datenquellen, nicht einzeln aufgerufen |
| Z. 192 „Die Belohnung liegt bis 2032 noch über 0,78 BTC pro Block“ | nur gemeldet | stimmt, ist aber unscharf: 3,125 bis 2028, 1,5625 bis 2032, ab 2032 genau 0,78125 (Skript) |
| Z. 196 „unter 70.000 Dollar“ (13./14.11.2026) | bestätigt | CoinDesk, 13.11.2026: „fell below $70,000“ |
| Z. 196 „rund 46 Prozent unter dem Hoch von 126.000 Dollar“ | bestätigt, nur gemeldet | entspricht ~68.000 $ (Skript); am 13.11. unter 68.000 $ (Cointelegraph über edgex, https://pro.edgex.exchange/en-US/news/article/crypto-fear-greed-index-20-bitcoin-68k). Gemeldet: die Tabelle in Z. 17–34 rechnet mit 74.000 $ (bei 74.000 $ wären es ~41 %). Eingabewerte nicht angeglichen, Timur entscheidet |
| Z. 196 „Fear-and-Greed-Index stand bei 20“ | bestätigt | 13.11.2026, edgex/Cointelegraph (s. o.) |
| Z. 196 „1,56 Milliarden Dollar Nettoabfluss im Jahresverlauf“ | bestätigt | CoinDesk, 13.11.2026, https://www.coindesk.com/markets/2026/11/13/bitcoin-etfs-are-now-down-over-usd1-5-billion-in-net-outflows-for-the-year |
| Z. 196 „für den 9. Dezember eine Fed-Zinserhöhung mit rund 88 Prozent“ | bestätigt | 88,8 % für +25 Bp im Dezember, investing.com 10.11.2026; FOMC-Sitzung 8.–9.12.2026, https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm |

### Quellenabschnitt: Links

| Eintrag | Link | Befund |
|---|---|---|
| Carlsten et al. (2016) | https://www.cs.princeton.edu/~arvindn/publications/mining_CCS.pdf | Titel identisch (erweiterte Fassung des CCS-Papiers) |
| Budish (2018) | https://www.nber.org/papers/w24717 | identisch |
| Gabaix, Koijen (2021) | https://www.nber.org/papers/w28967 | identisch |
| Kydland, Prescott (1977) | https://doi.org/10.1086/260580 | DOI; der Verlag antwortet automatischen Abrufen mit 403, daher einzeln von der Linkprüfung der CI ausgenommen (DECISIONS R6-D13) |
| Schelling (1960) | https://www.hup.harvard.edu/books/9780674840317 | Verlagsseite der Neuauflage; Titel identisch |
| CoinDesk (13.11.2026) | s. o. | Timurs Titel ist eine deutsche Wiedergabe von „Bitcoin ETFs are now down over $1.5 billion in net outflows for the year“; Datum identisch |
| AMINA Bank (30.07.2026) | https://aminagroup.com/research/bitcoin-fork-august-2026-bip-110-ecash-covenants-and-the-quantum-clock/ | Originaltitel enthält zusätzlich „eCash“; Timurs Titel gekürzt |
| Spark Research (15.09.2026) | https://www.spark.money/research/bitcoin-ossification-debate-protocol-evolution | Originaltitel länger („… and the Future of Protocol Upgrades“) |
| CoinDesk (16.04.2026) | s. o. | identisch |
| extraETF | s. o. | identisch; Datum 20.7.2026 (aktualisiert 7.10.2026), bei Timur ohne Datum |
| Blockhead (11.11.2026) | s. o. | Originaltitel „Bitcoin Miners' Q3 Shows Hashprice Competing With AI Leases for Every Megawatt“; Timurs Titel gekürzt |
| Crypto Briefing | https://cryptobriefing.com/ethereum-fork-plan-lean-ethereum-2029/ | identisch; Datum 4.11.2026, bei Timur ohne Datum |
| block-builders.de | – | **nicht gefunden** (Websuche, auch mit Domainfilter); bleibt ohne Link |
| investing.com (11.11.2026) | https://www.investing.com/news/economy-news/fed-rate-hike-odds-in-december-at-88-after-hot-cpi-cme-fedwatch-5017585 | Originaltitel „Fed rate hike odds in December at 88% after hot CPI- CME Fedwatch“, veröffentlicht 10.11.2026 22:21 (US-Zeit); Timurs Titel ist eine deutsche Wiedergabe |

Titel und Daten im Artikel bleiben wie bei Timur; wo der Originaltitel nur
gekürzt oder übersetzt ist und Datum, Herausgeber und Inhalt eindeutig
passen, ist der Link gesetzt (Auftrag 2.6: kein Eintrag mit einer
fremden Quelle verlinkt).

### Qualitätsdurchgang

1. **Zahlen:** Skript und `check:article-numbers` grün (186 Prüfungen,
   6/6 Mutationen erkannt); Tabelle oben vollständig für jede
   nachprüfbare Aussage.
2. **Gerenderte Seite:** siehe R6 §2, Runde 3 (390 und 1280 px, hell und
   dunkel, fünf Tabellen mit `caption`, die Formel als MathML mit
   `alttext`, Inhaltsverzeichnis, Quellenabschnitt, Druckansicht).
3. **Auftauchen:** `check:post-surfaces` (Seite + JSON-LD, Blogindex,
   Archiv, Kategorie „Standpunkte“/„Opinion“, jede Tag-Seite, Feed,
   Sitemap, Suche, `llms.txt`) und `check:ai` (`llms-full.txt`,
   Markdown-Zwilling) grün. **Neutral:** `check:post-surfaces` prüft für
   diesen Artikel zusätzlich, dass Titel, Beschreibung, Open Graph,
   Twitter-Karte, JSON-LD, Feed-Kopf, `llms.txt`-Eintrag, Suchindex-Titel
   und -Beschreibung und der Kopf des Markdown-Zwillings keines der Wörter
   des persönlichen Teils nennen (Gegenprobe: ein Wort aus der
   Beschreibung in die Liste gesetzt → Fehler).
4. **DE gegen EN gelesen** (Zahlen, Eigennamen, Tabellen, Listen):
   gleiche Absätze, Überschriften, Tabellenzeilen und Listen; alle
   Korrekturen in beiden Fassungen. Einzige Zusätze der Übersetzung sind
   zwei Erklärungen für englische Leser: „BSI (Federal Office for
   Information Security)“ und „§ 23 EStG (the German Income Tax Act)“,
   dazu die Übersetzungen der deutschen Quellentitel in Klammern.

## R6 §4. After (2026-11-18, branch `r6-update`)

Same tools and settings as §1; system Chromium 157.0.8103.78. The page set
gained the Bitcoin post (`tools/measure-pages.mjs`).

**Transfer size and layout shift** (`node tools/measure.mjs dist`):

| Page | Requests | HTML | CSS | JS | Fonts | Images | Total (KB, gzip) | CLS | Before |
|---|---|---|---|---|---|---|---|---|---|
| Start DE `/de/` | 7 | 4.4 | 10.3 | 1.2 | 47.1 | 0.3 | 63.5 | 0.000 | 60.5 |
| Start EN `/en/` | 7 | 4.3 | 10.3 | 1.2 | 47.1 | 0.3 | 63.3 | 0.000 | 60.4 |
| Blog index `/de/blog/` | 7 | 3.8 | 10.3 | 1.2 | 47.1 | 0.3 | 62.9 | 0.000 | 59.2 |
| Long post (maths, code) | 10 | 14.4 | 10.3 | 1.2 | 208.8 | 0.3 | 235.1 | 0.000 | 462.4 |
| Bitcoin post (tables, formula) | 9 | 22.7 | 10.3 | 1.2 | 178.6 | 0.3 | 213.2 | 0.000 | – |
| Projects `/en/projects/` | 8 | 3.5 | 10.3 | 1.8 | 47.1 | 0.3 | 63.1 | 0.000 | 59.7 |
| Project page `/de/projects/aura/` | 8 | 4.0 | 10.3 | 1.2 | 75.0 | 0.3 | 90.9 | 0.000 | 59.7 |
| About `/de/about/` | 9 | 4.9 | 10.3 | 1.2 | 105.3 | 0.3 | 122.1 | 0.000 | 60.7 |
| Now `/de/now/` | 8 | 3.2 | 10.3 | 1.2 | 75.0 | 0.3 | 90.1 | 0.000 | 58.9 |
| Not found | 7 | 2.5 | 10.3 | 1.2 | 47.1 | 0.3 | 61.6 | 0.000 | 58.6 |

Budgets (brief §2.3): home 63.5 KB of 120 KB including fonts, JS 1.2 KB of
15 KB, CLS 0 everywhere; no budget raised. Pages with running text load
STIX Two Text (R6-D3; files: 27.9 KiB upright, 30.3 KiB italic where
used); the long post halved because STIX Two Math is now a subset (file
103.6 KiB, before 394 KB as measured in §1).

**Lighthouse** (`node tools/lighthouse.mjs dist`, mobile):

| Page | Perf. | A11y | Best Pr. | SEO | FCP | LCP | TBT | CLS |
|---|---|---|---|---|---|---|---|---|
| Start DE | 100 | 100 | 100 | 100 | 0.9 s | 0.9 s | 0 ms | 0 |
| Start EN | 100 | 100 | 100 | 100 | 0.9 s | 0.9 s | 0 ms | 0 |
| Blog index | 100 | 100 | 100 | 100 | 0.9 s | 0.9 s | 0 ms | 0 |
| Long post (maths, code) | 100 | 100 | 100 | 100 | 1.1 s | 1.1 s | 50 ms | 0 |
| Bitcoin post | 100 | 100 | 100 | 100 | 1.1 s | 1.1 s | 0 ms | 0 |
| Projects | 100 | 100 | 100 | 100 | 0.9 s | 0.9 s | 0 ms | 0 |
| Project page | 100 | 100 | 100 | 100 | 0.9 s | 0.9 s | 0 ms | 0 |
| About | 100 | 100 | 100 | 100 | 0.9 s | 0.9 s | 0 ms | 0 |
| Now | 100 | 100 | 100 | 100 | 0.9 s | 0.9 s | 0 ms | 0 |
| Not found `/de/404/` | 100 | 100 | 100 | 63 | 0.9 s | 0.9 s | 0 ms | 0 |

The 404's SEO score is low by design, as before (`noindex`, no canonical).

**Contrast:** 116 pairs, all AA; body text 16.26:1 light, 16.62:1 dark
(AAA), unchanged; dark palette unchanged (`check:dark-tokens`, no
snapshot update in this revision).

**Gates:** `npm run check` green (including the new `check:article-numbers`,
`check:verify-live` and the audit gate of R6-D15);
`npm run check:browser:system` green (96 pages, axe light + dark, overflow
320–1280, no-JS, 0 CSP violations, no third-party requests or cookies).

**Word count:** `wordCount` (JSON-LD, reading time) now counts words only:
no comments, link targets, table pipes or list markers. Bitcoin post DE
5,269 → 4,966 words (24 → 23 min).

# Revision 5 (2026-10-30)

Launch posts, scheduled posts, `publish`, editing without code, GitHub
metadata, languages per post (brief `prompts/portfolio-umbau-5.md`).
Measured on 2026-10-30, branch `redesign`, Node v26.12.1, system Chromium
(`/usr/bin/chromium`).

## R5 Summary

| Check | Tool | Result |
|---|---|---|
| Full gate | `npm run check` | ✓ green, 29 ✓ lines; new: fixtures, scheduled, blog-i18n, publish, new-content, images, github-meta, post-surfaces, prepush-exit |
| Pre-push exit codes | `check:prepush-exit` | ✓ GO → 0, NO-GO (private address, server path, unreadable private file) → 1, usage → 2; on `redesign`: NO-GO, exit 1 |
| Fixtures never in production/release | `check:fixtures` | ✓ 7 fixtures, 255 files in dist, public and release build without a trace; all present in dist-drafts |
| Scheduled posts | `check:scheduled` | ✓ 16 unit tests, 5 builds (yesterday/today/tomorrow/midnight ±1 s); the 2 launch posts dated after today absent from dist |
| One or both languages | `check:blog-i18n` | ✓ fixture pair both ways, English-only fixture; real posts: 4 pair directions, 2 singles |
| Publish against a local web root | `check:publish` | ✓ 49 cases (dry run, switch, overview, switch back on failed HTTP check, rollback ×2, keep, deletion guards, checksums, usage) |
| new:post / new:project / edit | `check:new-content` | ✓ 61 cases incl. zero-diff round trip over every content file |
| Images in posts | `check:images` | ✓ 25 cases; a build with a missing alt text fails |
| GitHub metadata | `check:github-meta` | ✓ 31 cases (mocked API) + 2 real builds (mock API, dead API) |
| Posts on every surface | `check:post-surfaces` | ✓ 4 public posts, 56 checks; empty-blog panel gone |
| Article computations | `npm run check:articles:system` | ✓ 3 Python scripts (asserts), 35 CSP browser experiments PASS |
| Leak check | `npm run check:private` | ✓ 14 values, 0 hits |
| Browser suite, production | `npm run check:browser:system` | ✓ 66 pages, 132 axe runs, 264 overflow checks, 49 motion checks, 0 CSP violations |
| Browser suite, drafts + fixtures | `node tools/check-browser.mjs dist-drafts --chromium /usr/bin/chromium` | ✓ 108 pages, 216 axe runs, 0 CSP violations |
| Budgets | `npm run report:weight` | ✓ `/en/` 60.1 KB gz (≤ 120), JS ≤ 4.5 KB (≤ 15) |
| Lighthouse mobile | Lighthouse 13.6.0 via `npx` | 100 in every category, CLS 0: `/de/`, `/en/`, `/en/projects/`, `/de/blog/doppelausgabe-whitepaper-nachgerechnet/` |
| Dark palette, contrast | `check:dark-tokens`, `check:contrast` | ✓ unchanged; 116 pairs AA |
| Shell scripts | ShellCheck 0.11.0 via `npx` | ✓ 0 findings (`ship.sh deploy/*.sh .githooks/pre-commit`, incl. `publish-on-server.sh`) |

## R5 §1. Quality pass of the launch posts

1. **Read as a reader, computations rerun.** All four read end to end in
   session 2. Changes: Subset Sum got an explicit median note, a clearer
   sentence on the unreachable sums, the Hayes title stated as a title
   (not as a claim of why it was chosen) and a precise pointer into
   Mertens' eq. (12), which is checked against the PDF. Every number was
   rerun (`npm run check:articles:system`); the asserts in the scripts
   fail if a quoted number changes. Sources: W3C CSP3 sections (3.3,
   6.4.2, 8.3), the CCS 2016 abstract figures, arXiv records, Crossref for
   every DOI; links behind bot protection replaced (DECISIONS R5-D2).
2. **Rendered pages, light and dark, 390 and 1280 px**
   (`node tools/screenshots.mjs dist-drafts --pass r5/artikel… --widths
   390,1280 --full --tiles`, 0 overflow, 0 console errors or CSP
   violations), plus a measurement of every block formula, table, code
   block and figure wider than its column. Found and fixed: three display
   formulas wider than 390 px (split into separate blocks; Temml's
   `gathered` was rejected by the CSP guard of `rehype-temml`), three wide
   tables (transposed; the multiples of P now in pairs k / 19−k), two code
   lines wider than the column at 1280 px (CSP post), English decimal
   points in the German figure. After: no formula wider than the column at
   390 px; code blocks scroll horizontally on phones (expected), two small
   tables by 9 and 34 px.
3. **Surfaces:** lists, archive, category, tags, feeds, sitemap, search
   index, llms.txt, JSON-LD and the empty state are now a permanent check
   (`check:post-surfaces`), not a one-off look.

## R5 §2. Not checked here
- Anything on the server: SSH, sudo, the comparison of the live Caddyfile
  in `publish`, the HTTP check on the server, ownership of the web root
  (`docs/PUBLISHING.md` lists the read-only commands).
- The CI workflow itself (first run after the push), lychee against the
  two scheduled posts (they enter `dist` on their dates).
- Keystatic in a browser (rejected from its documentation, DECISIONS R5-D5).
- Firefox and Safari rendering.

# Revision 4 (2026-10-28)

Light mode after Material 3, one box construction, hover motion, About,
polish, pre-push check (brief `prompts/portfolio-umbau-4.md`). Measured on
2026-10-28, branch `redesign`, Node v26.12.1, system Chromium
156.0.8078.73 (`/usr/bin/chromium`).

## R4 Summary

| Check | Tool | Result |
|---|---|---|
| Full gate | `npm run check` | ✓ green (now incl. the dark snapshot) |
| Dark palette unchanged | `npm run check:dark-tokens` | ✓ 32 declarations match the snapshot in both dark blocks; no new colour reaches dark mode |
| WCAG AA contrast, threshold by use, state layers | `tools/check-contrast.mjs` | ✓ 116 pairs, light + dark; hero name 3.63:1 (min 3); worst box text with state layer 4.55:1 |
| Browser suite, production build | `npm run check:browser:system` | ✓ 42 pages, 84 axe runs, 49 motion checks, 0 CSP violations |
| Browser suite, drafts build | `node tools/check-browser.mjs dist-drafts --chromium /usr/bin/chromium` | ✓ 63 pages, 126 axe runs, 49 motion checks |
| Budgets | `npm run report:weight` | ✓ `/en/` 59.9 KB gz (≤ 120), 7 requests, JS 2.1 KB (≤ 15; search page 4.5 KB) |
| CLS | browser suite (d), Lighthouse | ✓ 0 |
| Lighthouse mobile | Lighthouse 13.6.0 via `npx` | 100/100/100/100 on `/de/`, `/en/`, `/en/projects/`, `/en/projects/aura/` |
| Screenshots, 6 passes | `tools/screenshots.mjs`, 320/390/768/1280/1920 px | 0 overflow at 320 px, 0 console errors (DECISIONS R4-D8) |
| Pre-push check | `npm run check:prepush` | NO-GO on `redesign` (expected); GO after the squash in a clone §3 |
| Release pipeline, test file | `bash deploy/build-release.sh --private private/site.private.test.yaml --test-only` | ✓ archive, refused for staging §4 |
| `apply-on-server.sh --dry-run` locally | bash | ✓ 8 expected problems (no server here), nothing changed §4 |
| Shell scripts | ShellCheck via `npx` | ✓ 0 findings (scripts unchanged in R4) |
| About with and without `about-extra` | `npm run check:build-modes` | ✓ appended when the file exists, absent otherwise, per language |
| Leak check | `npm run check:private` | ✓ 14 values of the test file, 0 hits |
| CI workflow | read + YAML parse; action releases via the GitHub API | pinned, read-only; **not run** (runs after the push) |
| Firefox / Safari rendering | – | **not run**; fallbacks from MDN BCD (DECISIONS R4-D4, R3-D7) |
| Visual and artistic effect | – | Timur's own judgement (CLAUDE.md), not a test |

## R4 §1. Motion and interaction tests (`tools/check-browser.mjs`, block 9)

New or changed in R4, light and dark:
- **Card hover:** lift 0.5–6 px, shadow changes, gradient contour 0 → 1,
  state layer opacity 0 → 0.08, title colour changes, the arrow moves
  2–4 px forward.
- **Card focus (keyboard):** outline on the card, contour 1, state layer
  0.10.
- **Touch screen** (`isMobile`, `hasTouch`: `(hover: hover)` is false): a
  tap-hover leaves the card without transform and with state layer 0.
- **Reduced motion:** no element of `main`/`header` transformed after
  hovering (the theme icon's quarter turn is now inside the no-preference
  query, found by this test); transitions of card, button, nav link,
  footer link and card arrow < 100 ms.
- Reveal, no-IntersectionObserver, no-JS and CLS tests as in R3, with
  the new timings (350 ms + 4 × 80 ms).

```
✓ browser checks: 42 pages; axe 84 runs (light+dark), overflow 168 checks, 7 no-JS pages, 6 feeds, 33 redirects, 27 language-door checks, 49 motion checks, 0 CSP violations, no third-party requests or cookies
✓ browser checks: 63 pages; axe 126 runs (light+dark), overflow 252 checks, 7 no-JS pages, 6 feeds, 33 redirects, 27 language-door checks, 49 motion checks, 0 CSP violations, no third-party requests or cookies
```

## R4 §2. Contrast (excerpt)

```
light  3.63:1 (min 3) gradient color-grad-1→color-grad-2→color-grad-3, worst sample #0082a3 on color-glow-2→bg 0% – hero name
light  5.51:1 (min 3) gradient color-accent→color-accent-2, worst sample #006784 on color-surface – gradient contour (…, notice bar)
light  4.73:1 (min 4.5) worst: color-accent on color-surface + state-hover 8% – box state layer
light  4.55:1 (min 4.5) worst: color-accent on color-surface + state-focus 10% – box state layer
dark   5.38:1 (min 4.5) worst: color-accent on color-raised + state-focus 10% – box state layer
✓ WCAG contrast: 116 colour pairs (incl. sampled gradients and the translucent header) in light + dark meet WCAG 2.2 AA
✓ dark palette unchanged: 32 dark declarations match tools/fixtures/dark-tokens.snapshot.json in both dark blocks; no new colour reaches dark mode
```

## R4 §3. Pre-push check and the squash rehearsal

In the real repository (`origin/main` = `77b9333` .. `HEAD`):

```
NO-GO: … finding(s)
Summary (at a24de7d):
    70 × e-mail is not a GitHub noreply address
     1 × file belongs in .gitignore
    17 × server detail (prepush-denylist.txt)
    15 × server path
     2 × SSH host alias (~/.ssh/config)
```

In a throw-away clone (`git clone . .tmp/prepush-test`, private files
copied in, `refs/remotes/origin/main` set to GitHub's `77b9333`), the
commands of `docs/GO-LIVE.md` step 3 (`git switch -c redesign-clean
redesign`, `git reset --soft origin/main`, `git -c user.name=… -c
user.email=291018608+timur-manjosov@users.noreply.github.com commit …`),
then the check with the clone as working directory:

```
pre-push check: 1 commit(s) in origin/main..HEAD
  searched for 18 private/server literal(s), IP addresses, server paths, 10 token patterns, commit e-mails and ignored files
  note: server user name (~/.ssh/config) skipped: part of the public facts in src/data/site.ts

GO: nothing in these commits that must not reach GitHub.
```

Tree of `redesign-clean` = tree of `redesign` (same tree hash). The real
repository was not touched (no reset, no commit with another address).
Repeated on the final docs commit `a24de7d` in a fresh clone
(`.tmp/prepush-final`): NO-GO before, GO after, both trees `f18b975`.

## R4 §4. Release rehearsal

```
$ bash deploy/build-release.sh --private private/site.private.test.yaml --test-only
⚠ private/site.private.test.yaml contains test values (example.invalid): allowed for a test-only release
⚠ 46 test value(s) in the output (test-only release)
⚠ 16 published text(s) still marked status: draft-review (npm run report:i18n)
✓ build (release) → dist
  628K  release/20261028T145622Z-bc24188b202f/site.tar.gz
  TEST-ONLY: release/LATEST not updated; stage.sh and apply-on-server.sh refuse this release.

$ bash deploy/apply-on-server.sh --dry-run --stage-dir release/20261028T145622Z-bc24188b202f
  PROBLEM: … (8: SHA256SUMS coverage, test values, no proposal, no /etc/caddy/Caddyfile, no caddy service)
dry run: 8 problem(s) above; a real run would stop before changing anything.
```

Afterwards `dist/` was rebuilt in public mode (the test release writes its
build there).

## R4 §5. Lighthouse (mobile, default config)

| Page | Perf. | A11y | Best Pr. | SEO | FCP | LCP | TBT | CLS |
|---|---|---|---|---|---|---|---|---|
| `/de/` | 100 | 100 | 100 | 100 | 1.1 s | 1.1 s | 0 ms | 0 |
| `/en/` | 100 | 100 | 100 | 100 | 1.1 s | 1.1 s | 0 ms | 0 |
| `/en/projects/` | 100 | 100 | 100 | 100 | 1.1 s | 1.1 s | 0 ms | 0 |
| `/en/projects/aura/` | 100 | 100 | 100 | 100 | 1.1 s | 1.1 s | 0 ms | 0 |

Remaining hints are the non-scored ones of R3 §3.

## R4 §6. Not checked here
- The CI workflow itself (first run after the push).
- `caddy adapt`, staging and the real apply (no server access by brief).
- Firefox and Safari rendering (no browsers here; fallbacks documented).

---

# Revision 3 (2026-10-28)

Design pass (brief `prompts/portfolio-umbau-3.md`). Measured on
2026-10-28, branch `redesign` at `2cd2789`, Node v26.12.1, system Chromium
156.0.8078.73 (`/usr/bin/chromium`).

## R3 Summary

| Check | Tool | Result |
|---|---|---|
| Full gate | `npm run check` | ✓ green |
| Browser suite, production build | `npm run check:browser:system` | ✓ 42 pages, 84 axe runs, 40 motion checks, 0 CSP violations |
| Browser suite, drafts build | `node tools/check-browser.mjs dist-drafts --chromium /usr/bin/chromium` | ✓ 63 pages, 126 axe runs, 40 motion checks |
| WCAG AA contrast, threshold by use | `tools/check-contrast.mjs` | ✓ 106 pairs, light + dark; name gradient 3.45:1 (min 3, large text) |
| Budgets | `tools/page-weight.mjs` | ✓ home 59.1 KB gz (≤ 120), 7 requests, JS ≤ 4.5 KB (≤ 15) |
| CLS | browser suite (d), Lighthouse | ✓ 0 on 5 pages while loading, scrolling and hovering |
| Lighthouse mobile | Lighthouse 13.6.0 via `npx` | 100/100/100/100 on `/de/`, `/en/`, `/en/projects/` |
| Screenshots, 6 passes | `tools/screenshots.mjs`, 390 + 768 + 1000 + 1280 px | 0 overflow at 320 px, 0 console errors (DECISIONS R3-D8) |
| Firefox / Safari rendering | – | **not run**; fallbacks from MDN BCD + caniuse (DECISIONS R3-D7) |
| Visual and artistic effect | – | Timur's own judgement (CLAUDE.md), not a test |

## R3 §1. Motion tests (`tools/check-browser.mjs`, block 9)

```
$ npm run check:browser:system
Chromium 156.0.8078.73 (/usr/bin/chromium)
✓ browser checks: 42 pages; axe 84 runs (light+dark), overflow 168 checks, 7 no-JS pages, 6 feeds, 33 redirects, 27 language-door checks, 40 motion checks, 0 CSP violations, no third-party requests or cookies
```

- **(a) Hover and focus, light and dark:** card lifts 0.5–4 px and its
  shadow changes, gradient contour opacity 0 → 1; the primary button lifts
  0.5–2 px and its colour changes; a text link's underline takes the full
  colour; the nav hairline goes from opacity 0 to visible; Tab reaches a card link, which shows a solid
  outline and the contour; the brand link shows a 2px solid outline.
- **(b) Reveal:** at 390 px on `/de/`, `/en/projects/`, `/de/blog/`, nothing
  in the first viewport is hidden, something below the fold is (home), and
  after scrolling through no element is still marked or below opacity 1.
- **(b2) No IntersectionObserver** (removed by an init script, new in
  session 2): nothing marked, nothing below opacity 1 on `/de/` and
  `/en/projects/`.
- **(c) `prefers-reduced-motion: reduce`:** nothing marked or faded, no
  element of `main`/`header` has a transform after hovering a card and a
  button, transitions of card, button, nav link and /now link < 100 ms.
- **No JS** (block 2, 7 pages): no element of `main` faded or transformed,
  besides the existing content checks.
- **(d) CLS 0** on `/de/`, `/en/`, `/en/projects/`, `/de/about/`, `/en/blog/`
  at 390 px while loading, scrolling through and hovering.

Session 1 found and fixed a real shift with these tests: the theme toggle
and the project filter were revealed by deferred module scripts after first
paint (CLS up to 0.21 on `/en/projects/` at 390 px). `theme-init.js` now
sets `.js` on `<html>` before paint and CSS reserves their place.

## R3 §2. Contrast with a size-dependent threshold

```
light  3.45:1 (min 3) gradient color-grad-1→color-grad-2→color-grad-3, worst sample #0c8a83 on color-glow-1→bg 0% – hero name (gradient text, large: --text-display ≥ 24 px)
dark   6.31:1 (min 3) gradient color-grad-1→color-grad-2→color-grad-3, worst sample #86aaff on color-glow-2→bg 0% – hero name (gradient text, large: --text-display ≥ 24 px)
large text: --text-display min 2.6rem = 41.6px (≥ 24px, threshold 3:1)
✓ WCAG contrast: 106 colour pairs (incl. sampled gradients and the translucent header) in light + dark meet WCAG 2.2 AA
```

Every other text pair keeps 4.5:1 (lowest: `color-accent` on the
translucent header, 4.60:1; `color-accent-2` on `color-glow-1`, 4.77:1).
The 3:1 threshold applies only if `--text-display` stays ≥ 1.5rem, the
`.hero__title` rule uses it, and `gradient-text` sits on nothing else; the
check fails otherwise (DECISIONS R3-D4).

## R3 §3. Lighthouse (mobile, default config)

Lighthouse 13.6.0 (`npx --yes lighthouse@13 <url> --chrome-path=/usr/bin/chromium`),
against `node tools/serve.mjs dist 4321` (production headers and caching):

| Page | Perf. | A11y | Best Pr. | SEO | FCP | LCP | TBT | CLS |
|---|---|---|---|---|---|---|---|---|
| `/de/` | 100 | 100 | 100 | 100 | 1.1 s | 1.1 s | 0 ms | 0 |
| `/en/` | 100 | 100 | 100 | 100 | 1.1 s | 1.1 s | 0 ms | 0 |
| `/en/projects/` | 100 | 100 | 100 | 100 | 1.1 s | 1.1 s | 0 ms | 0 |

FCP/LCP 0.2 s above R2 (0.9 s); remaining hints are the same non-scored
ones as in R2 §4 (`render-blocking-insight`, `unused-css-rules`,
`document-latency-insight` of the uncompressed local server) plus
`network-dependency-tree-insight` (CSS → font chain).

## R3 §4. Budgets

```
$ node tools/page-weight.mjs dist
| Page | Requests | Raw | gzip | JS (raw) |
| `/` | 6 | 83.6 KB | 56.5 KB | 1.3 KB |
| `/en/` | 7 | 91.2 KB | 59.1 KB | 2.1 KB |
| `/de/blog/` | 7 | 87.3 KB | 58.0 KB | 2.1 KB |
| `/en/projects/` | 8 | 90.7 KB | 59.1 KB | 3.2 KB |
| `/en/about/` | 7 | 90.7 KB | 59.1 KB | 2.1 KB |
| `/de/search/` | 8 | 89.8 KB | 59.3 KB | 4.5 KB |
```

One request more than in R2 on most pages: the reveal script (595 bytes,
364 gzip). No animation loop: all motion is CSS transitions triggered by
hover, focus, a click or entering the viewport once; nothing runs in the
background.

---

# Revision 2 (2026-10-28)

Measured on 2026-10-28, branch `redesign`, Node v26.12.1, system Chromium
156.0.8078.47 (`/usr/bin/chromium`, no browser download). Outputs are
excerpts of real runs. What could not be checked is listed in §11.

## R2 Summary

| Check | Tool | Result |
|---|---|---|
| Full gate | `npm run check` | ✓ green (lint, types, both builds, CSP, links, HTML, SEO, HTTP, contrast, axe, drafts, leak check, build modes, Caddy generator, i18n, audit) |
| Language door, 8 required + 4 extra `Accept-Language` values | `check-http`, `check-browser` | ✓ §1 |
| Browser suite, production build | `npm run check:browser:system` | ✓ 42 pages, 84 axe runs, 0 CSP violations §2 |
| Browser suite, drafts build (post with code + maths) | same, `dist-drafts` | ✓ 63 pages after two target-size fixes §2 |
| Overflow at 320 px | `check-browser`, `tools/screenshots.mjs` | ✓ 0 pages §3 |
| Lighthouse mobile | Lighthouse 13.6.0 via `npx` | 100/100/100/100 on home DE + EN and projects; post 100/100/100, SEO 63 (draft `noindex`) §4 |
| WCAG AA contrast incl. gradients | `tools/check-contrast.mjs` | ✓ 102 pairs, light + dark §5 |
| Budgets (≤ 120 KB gz, ≤ 12 requests, JS ≤ 15 KB) | `tools/page-weight.mjs` | ✓ home 57.6 KB gz, 6 requests, 1.0 KB JS; CLS 0 §6 |
| Generator against the **real** Caddyfile | `caddy-site-block.mjs propose` | ✓ outside the block byte-identical, Aura block SHA-256 identical §7 |
| Release pipeline, test-only | `bash deploy/build-release.sh --test-only` | ✓ archive, checksums, refused for staging §8 |
| `apply-on-server.sh --dry-run` locally | bash | ✓ 8 expected problems, exit 1, nothing changed §8 |
| Shell scripts | ShellCheck 0.11.0 (`npx shellcheck`) | ✓ 0 findings |
| Repo hygiene | own scan (patterns in §10) | findings removed or in BLOCKERS R2-B1 |
| `forced-colors`, `prefers-contrast: more` | Playwright emulation + axe | ✓ 0 violations, gradients and glows replaced §5 |
| `caddy adapt` of the proposal | caddy | **not run** (no local binary, no upload allowed) |
| Firefox / Safari rendering | – | **not run**; covered by documentation only §5 |

## R2 §1. Language door

Local server with the production headers (`tools/serve.mjs`, same rule as
the Caddy block from `deploy/site-config.json`), `fetch` without
following redirects:

| Accept-Language | Status | Location | Vary | Cache-Control |
|---|---|---|---|---|
| `de` | 302 | /de/ | Accept-Language | no-store |
| `de-DE,de;q=0.9,en;q=0.8` | 302 | /de/ | Accept-Language | no-store |
| `en-US,en;q=0.9,de;q=0.8` | 302 | /en/ | Accept-Language | no-store |
| `fr-FR` | 302 | /en/ | Accept-Language | no-store |
| (none) | 302 | /en/ | Accept-Language | no-store |
| `*` | 302 | /en/ | Accept-Language | no-store |
| `de-AT` | 302 | /de/ | Accept-Language | no-store |
| `DE` | 302 | /de/ | Accept-Language | no-store |

`/de/` and `/en/` with `de-DE`, `en-US`, `fr-FR` and no header: always
**200**, no `Location`. The permanent check (`npm run check:http`) runs the
12 cases of `languageDoor.tests` (the 8 above plus `de-CH,fr;q=0.5`, `en`,
`dsb-DE,de;q=0.8` → /en/, `fr-FR,de;q=0.9` → /en/):

```
✓ HTTP (local server): 255 checks: pages 200, language switch targets, language door (12 Accept-Language cases), /de/ + /en/ never redirect, 33 redirects, 404s, headers
```

In the browser (`check-browser` §8): 11 header values through the server
rule (a browser always sends a header, so "none" is covered above), the
static fallback with the server rule switched off for the locales
`de-DE`, `de-AT` → /de/ and `en-US`, `fr-FR` → /en/ (via
`navigator.languages` and `location.replace`; the history has 2 entries,
`about:blank` + target, i.e. the redirect did not push an entry), and
`/de/`, `/en/`, `/de/about/`, `/en/blog/` → 200 for three languages:
27 checks, all passed.

The same Caddy rule (excerpt of the generated block,
`deploy/Caddyfile.example`):

```caddyfile
@door path /
header @door {
	Cache-Control "no-store"
	Vary "Accept-Language"
}
@door_match {
	path /
	header_regexp Accept-Language "(?i)^de(-[a-z0-9]+)*([;, ]|$)"
}
@door_default {
	path /
	not header_regexp Accept-Language "(?i)^de(-[a-z0-9]+)*([;, ]|$)"
}
redir @door_match /de/ 302
redir @door_default /en/ 302
```

## R2 §2. Browser suite (system Chromium)

```
$ npm run check:browser:system
Chromium 156.0.8078.47 (/usr/bin/chromium)
✓ browser checks: 42 pages; axe 84 runs (light+dark), overflow 168 checks, 7 no-JS pages, 6 feeds, 33 redirects, 27 language-door checks, 0 CSP violations, no third-party requests or cookies

$ node tools/check-browser.mjs dist-drafts --chromium /usr/bin/chromium
Chromium 156.0.8078.47 (/usr/bin/chromium)
✓ browser checks: 63 pages; axe 126 runs (light+dark), overflow 252 checks, 7 no-JS pages, 6 feeds, 33 redirects, 27 language-door checks, 0 CSP violations, no third-party requests or cookies
```

What the suite covers: axe-core WCAG 2.2 A/AA + best practice on every
page in light and dark; overflow at 320/375/768/1280 px; CSP violations
(a `securitypolicyviolation` listener on every page plus console
messages); no request to another origin; no cookies; no console errors;
no-JS rendering (content, navigation, dark OS scheme without script,
theme toggle hidden, all projects listed, search note visible); theme
toggle (`aria-pressed` in sync, choice persisted and applied before first
paint, so no flash); language switcher on every page (target exists and has
the other `lang`); project filter (count, URL state, status line) and
search; feeds parse as RSS; all 33 redirects.

**Found and fixed in this run** (first run of the drafts build):

```
✗ browser checks: 12 problem(s)
  - /de/blog/category/notes/ [dark]: axe target-size (serious): All touch targets must be 24px large, or leave sufficient space → .section-footer > a
  …
```

The feed link on category pages was 17 px high and touched the first post
title (measured: link bottom 405.3 px, title top 404.3 px). Fix: links
alone in `.section-footer` get `padding-block: 0.25rem` (31 px), and the
post list after it gets `margin-top: var(--space-6)`. Also a test bug: the
project filter counted the tech chips (`li` inside the cards) as projects;
the selector is now `[data-project-list] > li`.

## R2 §3. Screenshots and overflow

`node tools/screenshots.mjs dist-drafts --pass <n>`: 10 pages (home DE + EN,
About, projects, a project, blog, a post with code and maths, links,
contact, 404) × 360/768/1280 px × light/dark = 60 images per pass, plus a
scroll-width check of every page at 320 px. Six passes, notes in
`docs/DECISIONS.md` R2-D7. Last pass:

```
screenshots in .screenshots/pass6/ (0 problem(s))
```

(0 problems = no page wider than 320 px, no console error.)

## R2 §4. Lighthouse (mobile, default config)

Lighthouse 13.6.0 (`npx --yes lighthouse@13`, `npm view lighthouse version`
= 13.6.0, not added to `package.json`, DECISIONS R2-D10), Chromium 156,
against `tools/serve.mjs` with the production headers and caching:

| Page | Perf. | A11y | Best Pr. | SEO | FCP | LCP | TBT | CLS |
|---|---|---|---|---|---|---|---|---|
| `/en/` | 100 | 100 | 100 | 100 | 0.9 s | 0.9 s | 0 ms | 0 |
| `/de/` | 100 | 100 | 100 | 100 | 0.9 s | 0.9 s | 0 ms | 0 |
| `/en/projects/` | 100 | 100 | 100 | 100 | 0.9 s | 0.9 s | 0 ms | 0 |
| `/de/blog/beispiel-rsa-mathe/` (drafts build) | 100 | 100 | 100 | **63** | 1.1 s | 1.1 s | 0 ms | 0 |

- **SEO 63 on the post** is only `is-crawlable`: every page of the drafts
  build carries `<meta name="robots" content="noindex">` on purpose (D16).
  All other SEO audits pass. There is no published post yet to measure in
  the production build.
- First run: the post scored **96** in accessibility (`target-size`: table
  of contents entries 17 px high on mobile). Fixed with
  `.toc a { display: inline-block; padding-block: 0.25rem }` → 100.
- First run also showed `cache-insight` (76–470 KiB): the local test
  server did not send the `Cache-Control` headers of the Caddy block. It
  does now (`immutable` for `/_astro/`, revalidation elsewhere), so the
  local measurement matches production; the audit is gone.
- Remaining non-scored hints: `render-blocking-insight` (~290 ms
  estimate: the one CSS file and the blocking `theme-init.js`, which must
  block to avoid a theme flash), `unused-css-rules` (13–15 KiB: one
  stylesheet for all pages, cached after the first visit),
  `document-latency-insight` (local server without compression; Caddy
  sends gzip/zstd).

## R2 §5. Contrast and browser support of CSS features

```
✓ WCAG contrast: 102 colour pairs (incl. sampled gradients and the translucent header) in light + dark meet WCAG 2.2 AA
```

Worst points of the gradient text (the name in the hero), sampled at every
stop and in between, on every mix of the hero tints with the page
background:

```
light  5.24:1 (min 4.5) gradient color-grad-1→color-grad-2→color-grad-3, worst sample #2f50c8 on color-glow-1→bg 0% – hero name (gradient text)
dark   6.31:1 (min 4.5) gradient color-grad-1→color-grad-2→color-grad-3, worst sample #86aaff on color-glow-2→bg 0% – hero name (gradient text)
```

New in this run: text on the page-top glow (`--gradient-page`), e.g.
`light 5.78:1 color-accent on color-glow-1 – breadcrumb links on the violet
tint`.

**Firefox and Safari:** the tests run in Chromium only. Every newer CSS
feature was checked in MDN browser-compat-data (raw JSON from
`github.com/mdn/browser-compat-data`, 2026-10-28):

| Feature | Chrome | Firefox | Safari | Without support |
|---|---|---|---|---|
| `background-clip: text` | 120 (`-webkit-` 3–119) | 49 (partial: not with `background-attachment: fixed`, not used) | 14 (`-webkit-` 4–13) | `@supports` fails → name in solid `--color-accent` |
| `backdrop-filter` | 76 | 103 | 18 (`-webkit-` since 9; both written) | `@supports` fails → opaque header background |
| `@view-transition` (cross-document) | 126 | **not supported** | 18.2 | rule ignored, normal navigation; only inside `prefers-reduced-motion: no-preference` |
| `:has()` | 105 | 121 | 15.4 | card does not lift on hover; link still works |
| `text-wrap: balance` / `pretty` | 114 / 117 | 121 / – | 17.5 / – | normal line breaking |

`prefers-contrast: more`: gradient text becomes solid `--color-text`, the
glows and tints are removed, borders get `--color-border-strong`, the
header loses its blur. `forced-colors: active`: gradient text uses
`CanvasText`, cards, pills, chips and buttons get 1px `CanvasText` borders,
focus uses `Highlight`. Rendered with Playwright's emulation
(`forcedColors: "active"`, `contrast: "more"`) on home and a project page
at 768 px, with axe (WCAG 2.2 AA) on each:

```
forced home {"forced":true,"nameFill":"rgb(0, 0, 0)","mainBg":"none, none"} axe violations: 0
forced project {"forced":true,"nameFill":"rgb(21, 20, 31)","mainBg":"none, none"} axe violations: 0
more-contrast-light home {"more":true,"nameFill":"rgb(21, 20, 31)","mainBg":"none"} axe violations: 0
more-contrast-dark home {"more":true,"nameFill":"rgb(238, 237, 246)","mainBg":"none"} axe violations: 0
```

(The name is a solid colour, the page glow is gone. In the forced-colors
screenshot, cards, buttons, pills and the spec sheet keep visible borders.)

## R2 §6. Budgets

```
$ node tools/page-weight.mjs dist
| Page | Requests | Raw | gzip | JS (raw) |
| `/` | 6 | 78.8 KB | 55.4 KB | 0.9 KB |
| `/en/` | 6 | 85.5 KB | 57.6 KB | 1.0 KB |
| `/de/blog/` | 6 | 81.6 KB | 56.5 KB | 1.0 KB |
| `/en/projects/` | 7 | 85.0 KB | 57.5 KB | 2.1 KB |
| `/en/about/` | 6 | 85.0 KB | 57.6 KB | 1.0 KB |
| `/de/search/` | 7 | 84.1 KB | 57.8 KB | 3.3 KB |
```

Home: 57.6 KB gzip (budget 120), 6 requests (12), 1.0 KB JS (15). CLS 0 in
Lighthouse. No animation loop: the only motion is CSS transitions on hover
and focus (140 ms), disabled under `prefers-reduced-motion`.

## R2 §7. Generator against the real Caddyfile

Read with `ssh -o BatchMode=yes <alias> cat /etc/caddy/Caddyfile` into the
git-ignored `release/Caddyfile.live` (104 lines; byte-identical to the copy
read on 2026-10-27). Then:

```
$ node tools/caddy-site-block.mjs propose release/Caddyfile.live release/Caddyfile.proposed
proposal: release/Caddyfile.proposed
replaced bytes 0..1518 of 4538 (site block only)
outside the block: byte-identical
  note: CSP script-src: drops 'sha256-…' (stricter)
  note: new header: permissions-policy
  note: new header: cross-origin-opener-policy
✓ proposal: no security header got weaker, rest of file untouched
```

Independent check of the Aura block (own script, not the generator):
extracted from `aura.timurmanjosov.com` to its closing brace in both files.

```
aura block lines: 51 live sha256 c3483ef32966f13a proposed sha256 c3483ef32966f13a BYTE-IDENTICAL
tail after site block identical: true
```

`release/Caddyfile.diff` (147 lines, git-ignored) touches only the site
block. The site block of the live file has no `log` directive (only the
Aura block logs); the privacy policy is based on that.

## R2 §8. Release pipeline and dry run

```
$ bash deploy/build-release.sh --private private/site.private.test.yaml --test-only --allow-dirty
… npm ci, npm run check (green) …
⚠ private/site.private.test.yaml contains test values (example.invalid): allowed for a test-only release
⚠ 46 test value(s) in the output (test-only release)
⚠ 16 published text(s) still marked status: draft-review (npm run report:i18n)
✓ build (release) → dist
release 20261028T053239Z-0dca2197b59e
  588K  release/20261028T053239Z-0dca2197b59e/site.tar.gz
  TEST-ONLY: release/LATEST not updated; stage.sh and apply-on-server.sh refuse this release.
```

(`--allow-dirty` only because a KDE file-manager file `.directory`, tracked
in the old repo, was modified outside this session; not touched.)

Verification of the result:

```
site.tar.gz: OK · redirects.tsv: OK · expected-headers.tsv: OK · language-door.tsv: OK · apply-on-server.sh: OK · TEST-ONLY: OK
archive entries: 121
  ✓ index.html ✓ lang-redirect.js ✓ 404.html ✓ de/imprint/index.html ✓ en/imprint/index.html ✓ pgp-key.asc ✓ .well-known/security.txt ✓ de/privacy/index.html
occurrences of example.invalid in the archive: 58
visible TODO( markers: 0
```

The refusals of a **non**-test release (missing `contact.email`, missing
`legal.controller`, test values, visible `TODO(`, invalid field) are
proven on every `npm run check` by `check:build-modes`:

```
✓ build modes (public/release): 9 builds: public without/with private data, incomplete imprint, 5 release refusals, test-only release
```

Dry run against the test release on this laptop (no Caddy, no server):

```
$ bash deploy/apply-on-server.sh --dry-run --stage-dir release/20261028T053239Z-0dca2197b59e
  PROBLEM: this is a TEST-ONLY release (test values inside); it can never be applied
  PROBLEM: missing tool: caddy
  PROBLEM: Caddyfile.proposed is not covered by SHA256SUMS
  PROBLEM: Caddyfile.at-staging is not covered by SHA256SUMS
  PROBLEM: the build contains test values (example.invalid)
  PROBLEM: Caddyfile.proposed missing
  PROBLEM: /etc/caddy/Caddyfile not readable
  PROBLEM: caddy service is not active
==> dry run: a real run (sudo) would now
  [plan] record status + security headers of https://aura.timurmanjosov.com/
  [plan] unpack site.tar.gz into <web root>/releases/… (root:root, dirs 755, files 644)
  …
  [plan] smoke tests: pages, language door (12 Accept-Language cases), 33 redirects, headers, 404s, caching, Aura unchanged
dry run: 8 problem(s) above; a real run would stop before changing anything.
```

All 8 problems are the expected ones on a laptop with a test release; exit
code 1; no file outside `release/` was touched. (The plan line originally
showed `/releases/…` when no web root was known; now `<web root>`. A real
run stops at any problem before that, so this was cosmetic.) Not run: the
negative argument tests (`--stage-dir` without `--dry-run`, unknown
argument), because the session only allowed `--dry-run` invocations; the
argument parsing was reviewed by reading.

```
$ npx --yes shellcheck ship.sh deploy/build-release.sh deploy/stage.sh deploy/apply-on-server.sh .githooks/pre-commit
shellcheck 0.11.0: no findings
```

## R2 §9. Dependencies

```
$ npm run audit
3 low severity vulnerabilities   (katex via remark-math, build time only, §9 below)
$ npm outdated
Package      Current   Wanted  Latest
@types/node  24.19.2  24.19.2  26.6.5
typescript     6.0.3    6.0.3   7.0.2
```

Both are major versions and held back on purpose: `@types/node` follows
the oldest supported runtime (Node ≥ 22, `engines`), not the newest;
TypeScript 7 is the native rewrite, and `astro check` is only validated
against TypeScript 6 here. Every other dependency is current.

## R2 §10. Repo hygiene scan

Patterns over all tracked files (`git ls-files`, without binaries and the
lockfile), all added lines of `git log -p pre-redesign..HEAD`, and the
commit metadata: e-mail addresses, phone numbers, IPv4/IPv6, host names
(VPS/provider patterns), absolute server paths (`/etc`, `/var`, `/home`,
`/srv`, `/opt`, `/root`), `user@host`, token formats (GitHub, Slack,
AWS, OpenAI-style keys, Discord bot tokens, private key blocks). Findings
and what happened to them: `docs/BLOCKERS.md` R2-B1 (values not
repeated). After the clean-up, the remaining hits in tracked files are
`127.0.0.1`, `example.invalid` test values, Caddy's default config path,
"Netcup" in the privacy policy (asked for) and false positives (SVG path
numbers, CSS colour hex values, timestamps).

The leak check for the private values:

```
✓ private data leak check: 14 private value(s) from 1 file(s) not found in 146 tracked/staged/unignored file(s)
```

(Only the test file exists in `private/`; the real file was never created
by me.)

## R2 §11. Not verified

- **Firefox and Safari rendering:** no Playwright Firefox/WebKit builds
  (downloads are not allowed). Covered by the compatibility table in §5.
- **`caddy adapt` of the real proposal:** no local Caddy binary, no
  upload. Runs in `deploy/stage.sh` and in the dry run on the server.
- **A real release** with the real private file: the file does not exist
  (I must not invent values). The test-only run proves the pipeline.
- **forced-colors / prefers-contrast** in a real Windows high-contrast
  theme: only Chromium's emulation was used (§5).
- **External links** (lychee) and **CI**: unchanged, see B4/B5.

---

# Verification (Phase 5, first run)

Run on 2026-10-27, branch `redesign`, Node v26.12.1, Arch Linux. Everything
below was measured. Where something could **not** be run, this says so
(details: `docs/BLOCKERS.md`). Re-run all of it with `npm run check`. The
browser suite is `npm run check:browser`.

## Summary

| Check | Tool | Result |
|---|---|---|
| Lint + format | Biome 2.6 | ✓ 74 files, 0 findings |
| Types (strictest) | `astro check`, TS 6 | ✓ 0 errors, 0 warnings, 0 hints |
| Production build | `astro build --force` | ✓ 46 pages, ~0.7 s |
| Drafts build | `SHOW_DRAFTS=1 … --outDir dist-drafts` | ✓ 71 pages |
| Schema validation breaks the build | deliberately broken post | ✓ exit 1 (§2) |
| CSP compatibility (no inline JS/CSS, no third parties) | `tools/check-csp.mjs` | ✓ 46 + 71 pages |
| Internal links + anchors + sitemap URLs | `tools/check-links.mjs` | ✓ 1682 + 2597 links |
| HTML validity + a11y markup rules | html-validate 11 (recommended + a11y) | ✓ 0 errors, both builds |
| One h1, lang, canonical, hreflang, JSON-LD, sitemap coverage | `tools/check-seo.mjs` | ✓ 46 + 71 pages |
| HTTP: pages, language switch, redirects, 404s, headers | `tools/check-http.mjs` | ✓ 132 + 174 checks |
| WCAG 2.2 AA contrast, light + dark | `tools/check-contrast.mjs` | ✓ 34 pairs |
| axe-core WCAG 2.2 A/AA + best practice | axe 4 in jsdom | ✓ 0 violations, 46 + 71 pages |
| Drafts absent from production | `tools/check-drafts-hidden.mjs` | ✓ 9 draft files, 0 leaks |
| Translation state machine-readable | `tools/i18n-report.mjs` | ✓ report written (§6) |
| Caddy proposal generator | fixture + negative tests | ✓ (§8) |
| Feeds + sitemaps well-formed | xmllint | ✓ (§5) |
| Dependencies | `npm audit --audit-level=moderate` | ✓ passes; 3 **low** (§9) |
| Shell scripts | ShellCheck 0.11 | ✓ 0 findings |
| Browser suite (real Chromium) | `tools/check-browser.mjs` | **not run**: no Chromium (B2) |
| Lighthouse | n/a | **not run**: no Chromium (B2) |
| External links | lychee | **not run** locally, CI only (B4) |
| `caddy adapt` | caddy | **not run** locally (no binary, no server access), CI and `deploy/stage.sh` |

## 1. Build

```
$ npm run build
06:42:01 [WARN] [content] data store cleared (force)
…
06:42:01 [build] 46 page(s) built in 711ms
06:42:01 [build] Complete!
```

`--force` clears Astro's content cache on every build. Without it, a stale
cache shipped HTML rendered by an older version of the math plugin (with an
inline `style` attribute). The CSP check caught it in `dist-drafts/`:

```
✗ CSP compatibility: 4 problem(s)
  - /de/blog/beispiel-rsa-mathe/index.html: style attribute: <math display="block" class="tml-display" style=
```

The cache was confirmed as the cause (`grep -c "display:block math"
node_modules/.astro/data-store.json` → 1). After switching to `--force`:
`✓ CSP compatibility: 71 HTML files, 215 script tags, no inline code/styles,
no third-party resources`.

## 2. Frontmatter schema breaks the build

A temporary post `src/content/blog/en/zz-schema-probe.md` (deleted after
the test):

Without `date`:
```
[InvalidContentEntryDataError] blog → en/zz-schema-probe data does not match collection schema.
  date**: **date: Expected type `"date"`, received `"object"`
exit 1
```

With `date` but `category: gossip` (not in `categories.yaml`):
```
[ERROR] [content] Invalid content reference: entry "en/zz-schema-probe" in collection "blog" (field: category) references "gossip" in collection "categories", but that entry does not exist.
[ERROR] [build] Caught error rendering /en/blog/zz-schema-probe/: Error: Unknown category "gossip" in blog/en/zz-schema-probe
exit 1
```

## 3. CSP: the build runs under the existing strict policy

The policy the build is checked against (and that the Caddy proposal sends):
`default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self';
font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none';
form-action 'none'; frame-ancestors 'none'`. This is **stricter** than the live
one, because the `sha256-` hash for the old inline theme script is gone.

```
✓ CSP compatibility: 46 HTML files, 140 script tags, no inline code/styles, no third-party resources
✓ CSP compatibility: 71 HTML files, 215 script tags, no inline code/styles, no third-party resources
```

"140 script tags" = per page: the external blocking `/theme-init.js`, one
JSON-LD data block (`type="application/ld+json"`, not executed, so not
subject to `script-src`) and the external module script(s). There is not a
single inline script, `<style>`, `style=""` or `on…=` handler, and no
resource from another origin. `astro.config.ts` enforces this:
`inlineStylesheets: "never"`, `assetsInlineLimit: 0`, Prism instead of
Shiki, MathML instead of KaTeX HTML.

## 4. Structure, SEO, machine readability

```
✓ SEO / structured data: 46 pages: one h1, lang, canonical, reciprocal hreflang, JSON-LD, sitemap coverage
✓ SEO / structured data: 71 pages: one h1, lang, canonical, reciprocal hreflang, JSON-LD, sitemap coverage
```

What it asserts per page: exactly one `<h1>`; `<main>` landmark;
`<html lang>` = URL prefix; title + description ≥ 20 chars; canonical =
own URL (none on `noindex` pages); hreflang sets identical on all members,
reciprocal, containing the page itself, with `x-default`; JSON-LD parses and
contains `Person` + `WebSite`, `BlogPosting` on posts,
`SoftwareSourceCode`/`CreativeWork` on projects; **`sameAs` equals the
`rel="me"` links on /links** (both languages); every indexable page is in
the sitemap and no `noindex` page is; robots.txt names the sitemap;
llms.txt exists.

Bugs it found and that were fixed: canonical `/404/` on the 404 page; a
`rel="me"` self-link on /links that broke `sameAs` parity; too-short
descriptions on the archive and tag pages.

JSON-LD excerpt, project without public repository (`/en/projects/octo/`):
```json
{ "@type": "CreativeWork", "@id": "https://timurmanjosov.com/en/projects/octo/#project",
  "name": "Octo", "description": "A CHIP-8 emulator written in Rust.", "inLanguage": "en",
  "author": { "@id": "https://timurmanjosov.com/#person" }, "dateModified": "2026-10-26",
  "keywords": "emulator, systems" }
```
Post (drafts build, `/en/blog/example-rsa-maths/`):
```json
{ "@type": "BlogPosting", "headline": "[Example] RSA in a few lines: maths, code, footnotes",
  "inLanguage": "en", "datePublished": "2026-10-26", "dateModified": "2026-10-26",
  "author": { "@id": "https://timurmanjosov.com/#person" },
  "articleSection": "Maths & Cryptography", "wordCount": 231, "workTranslation": { … } }
```

Sitemap with language alternates (excerpt):
```xml
<url><loc>https://timurmanjosov.com/de/</loc><lastmod>2026-10-26</lastmod>
  <xhtml:link rel="alternate" hreflang="de" href="https://timurmanjosov.com/de/"/>
  <xhtml:link rel="alternate" hreflang="en" href="https://timurmanjosov.com/en/"/>
  <xhtml:link rel="alternate" hreflang="x-default" href="https://timurmanjosov.com/"/></url>
```

## 5. Feeds

`xmllint --noout` on `dist/sitemap.xml`, `dist/{de,en}/feed.xml`, two
category feeds, `dist-drafts/{de,en}/feed.xml`, a drafts category feed and
`dist-drafts/sitemap.xml`: no output, exit 0 (all well-formed). Autodiscovery
`<link rel="alternate" type="application/rss+xml">` is on every page, and
`check-seo` verifies the target file exists. Excerpt (drafts build, so with
the example posts):

```xml
<rss version="2.0" …><channel><title>Timur Manjosov – Blog</title>
<link>https://timurmanjosov.com/en/blog/</link><language>en</language>
<atom:link href="https://timurmanjosov.com/en/feed.xml" rel="self" type="application/rss+xml"/>
<item><title>[Example] RSA in a few lines: maths, code, footnotes</title>
<link>https://timurmanjosov.com/en/blog/example-rsa-maths/</link>
<pubDate>Mon, 26 Oct 2026 00:00:00 GMT</pubDate><dc:creator>Timur Manjosov</dc:creator>
<category>Maths &amp; Cryptography</category>…
```

Fixed along the way: the channel `<link>` pointed at the site root instead
of the blog in the feed's language. A W3C Feed Validator run (external
service) was not done.

## 6. Languages

- Language switcher on **every** page of both builds (all page types: home,
  listings, categories, tags, series, archive, posts, projects, content
  pages, search, 404): the link target answers 200 and has the other
  `lang` (`check-http`: part of the 132/174 checks).
- Translation report (production build: everything translated; drafts build):

```
blog: 3 item(s), 2 without full translation
  - beispiel-selbst-hosten: only de (missing en)
  - example-note-terminal: only en (missing de)
projects: 8 item(s), 3 without full translation
  - contact-manager: only en (missing de)
  - number-guessing-game: only en (missing de)
  - vector-calculator: only en (missing de)
pages: 6 item(s), 0 without full translation
✓ i18n report: 5 item(s) not translated into every language; details in reports/i18n-drafts.json
```

The report also cross-checks that exactly these pages carry
`data-translation-missing` in their switcher (honest "translation missing"
state), and lists the 16 texts still marked `status: draft-review`.

## 7. HTTP behaviour (local server with production headers)

`tools/serve.mjs` serves `dist/` with the headers and redirect table from
`deploy/site-config.json` (the same data the Caddy block is generated from)
and the language-specific 404 logic of the Caddy block.

```
✓ HTTP (local server): 132 checks: pages 200, language switch targets, 31 redirects, 404s, headers
✓ HTTP (local server): 174 checks: pages 200, language switch targets, 31 redirects, 404s, headers
```

Covered: all 31 redirects (status, `Location`, target 200) including the old
URLs `/index.html`, `/lab`, `/lab/`, `/lab/index.html`,
`/assets/images/og-image.png` and the old favicon paths; `/de/…` unknown →
404 with the German page, `/en/…` → English, elsewhere → bilingual
`/404.html`; every security header on a page and on a 404 response. The real
Caddy behaviour is checked again on the server by
`deploy/apply-on-server.sh` after go-live (§10).

## 8. Caddy proposal generator

Positive test on `tools/fixtures/Caddyfile.sample` (global options + old site
block with script hash + a neighbour site with comments containing braces):

```
replaced bytes 239..900 of 1122 (site block only)
outside the block: byte-identical
  note: CSP script-src: drops 'sha256-AAAA…=' (stricter)
  note: new header: permissions-policy
  note: new header: cross-origin-opener-policy
✓ proposal: no security header got weaker, rest of file untouched
```

Idempotent: running `propose` on its own output gives a byte-identical file
(`cmp`: no difference).

Negative tests (the generator must refuse):
```
# old CSP had upgrade-insecure-requests, old HSTS max-age was 2 years
✗ proposal rejected:
  - HSTS max-age got shorter
  - CSP directive upgrade-insecure-requests was removed
# old block had a `log` directive
✗ proposal rejected:
  - directive `log` of the old block is missing in the new one
```

**Not done:** running it against the real `/etc/caddy/Caddyfile` and the
`diff` evidence for the Aura block (no SSH, B1). `deploy/stage.sh` does
exactly that and prints the same report.

## 9. Dependencies

```
$ npm audit
katex  0.11.0 - 0.18.1
KaTeX: Existing prototype pollution can bypass trust restrictions - GHSA-238p-pmpm-9mq7
  micromark-extension-math → remark-math
3 low severity vulnerabilities
```

Assessment: **non-blocking.** `katex` is only pulled in by
`micromark-extension-math` (the `$…$` syntax parser of `remark-math`); this
site renders math with Temml, not KaTeX. The advisory needs pre-existing
prototype pollution in the same process. Everything runs at build time on
the author's machine, with the author's own Markdown as the only input. The
only "fix" (`npm audit fix --force`) downgrades remark-math to 3.0.1, a
breaking change. `npm run audit` uses `--audit-level=moderate`, so a
moderate or worse finding fails the check.

**Update R6 (2026-11-18):** the katex advisory is gone (override to
0.19.1, DECISIONS R6-D1). `npm run audit` is now `tools/check-audit.mjs`:
moderate or worse fails, except picomatch GHSA-fc5q-39xc-vjpf (high, no
patched version, build time only), which expires as soon as a newer
picomatch is published (DECISIONS R6-D15). Output on 2026-11-18: "5
self-test cases; 1 advisory(ies), none blocking; excepted:
GHSA-fc5q-39xc-vjpf".

## 10. Accessibility

- **axe-core in jsdom**, tags `wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa,
  best-practice`, all pages of both builds: **0 violations** (1304 + 2020
  passed rule checks). Layout-dependent rules (contrast, target size,
  scrollable regions) cannot run without a rendering engine and are covered
  below or by the browser suite.
- **Contrast**, computed from `tokens.css`; `global.css` is verified to
  contain no literal colours, so the table is complete. Lowest values per
  theme:

```
light  3.24:1 (min 3)   color-border-strong on color-surface – form control borders on surfaces
light  5.17:1 (min 4.5) code-comment on color-code-bg
light  6.65:1 (min 4.5) color-accent on color-bg – links
dark   4.07:1 (min 3)   color-border-strong on color-surface
dark   5.73:1 (min 4.5) code-comment on color-code-bg
dark   7.73:1 (min 4.5) color-muted on color-bg
✓ WCAG contrast: 34 colour pairs in light + dark meet WCAG 2.2 AA
```
  (Full table: `npm run check:contrast`.)
- **Without JavaScript** (static guarantees, verified in the HTML): all
  content is in the HTML; the theme toggle is `hidden` until JS reveals it,
  and the colour scheme follows `prefers-color-scheme` through CSS alone; the
  project filter controls are `hidden` and every project is listed; the
  search page shows a no-JS note with alternatives; the language switch is
  plain links. The browser suite checks these in a real browser (not run
  here).
- **Skip link, landmarks, focus:** skip link to `#main` on every page,
  `header`/`nav`/`main`/`footer`, visible `:focus-visible` outline in the
  accent colour (≥ 6:1 against both backgrounds). Reduced motion: the only
  transitions (120 ms colour/opacity) are switched off under
  `prefers-reduced-motion: reduce`.
- **Mobile from 320 px:** not measured in a browser (B2). Static review of
  `global.css`: every row (header, nav, tools, lists) uses `flex-wrap`;
  `pre`, tables and display math scroll horizontally inside their box;
  `overflow-wrap: break-word` on the body; grid columns changed to
  `minmax(0, 1fr)` in this run, so long values (URLs, a PGP fingerprint)
  cannot widen the page. No fixed widths above 2.25rem except `width: 100%`.
  The browser suite measures `scrollWidth` at 320/375/768/1280 px.

## 11. Performance (replacement for Lighthouse)

`node tools/page-weight.mjs dist`: HTML plus every resource fetched up front
(stylesheet, scripts and their imports, preloaded font, SVG icon):

| Page | Requests | Raw | gzip | JS (raw) |
|---|---|---|---|---|
| `/` | 5 | 66.7 KB | 53.0 KB | 0.5 KB |
| `/en/` | 6 | 71.9 KB | 54.7 KB | 1.0 KB |
| `/de/blog/` | 6 | 69.6 KB | 54.2 KB | 1.0 KB |
| `/en/projects/` | 7 | 73.0 KB | 55.2 KB | 2.1 KB |
| `/en/about/` | 6 | 73.3 KB | 55.5 KB | 1.0 KB |
| `/de/search/` | 7 | 72.2 KB | 55.5 KB | 3.3 KB |

About 48 KB of each total is the Inter woff2 (already compressed; counted
uncompressed in both columns). Before the redesign, `/` was ≈ 222 KB in about
10 requests, with 71 KB of JS and three animation loops (AUDIT §7). Math pages
additionally load the math font (394 KB woff2) once. Search loads
`search-index.json` on demand. No render-blocking third-party resource
exists. The only blocking script is the 13-line `/theme-init.js`.

## 12. Production build contains no drafts

```
✓ drafts hidden in production: 9 draft file(s), none of them in dist/ (60 output files scanned), all in dist-drafts/
```

Scanned: every `.html`, `.xml`, `.json` and `.txt` in `dist/` (pages, feeds,
sitemap, search index, llms.txt) for draft URLs and titles.

## 13. Not verified (open)

- Real-browser run: axe with rendered contrast, overflow measurements, no-JS
  rendering, theme toggle persistence and flash-free load, filter, search,
  cookies, third-party requests (`npm run check:browser`, B2).
- Lighthouse scores (B2).
- External links (lychee, CI).
- `caddy adapt` / `caddy validate` of the real proposal, and every
  server-side smoke test, including Aura before/after (B1; runs in
  `deploy/stage.sh` and `deploy/apply-on-server.sh`).
- The release scripts themselves were not executed (B3), only checked with
  ShellCheck and, for their Node parts, run.
