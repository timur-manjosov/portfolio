# Deploying timurmanjosov.com

How a new build gets from this repo onto the VPS, how to switch it live, how
to check it and how to undo it. The short version for the first Gold-Bug
go-live is one command (`./go-live.sh <ssh-target>`, `docs/GO-LIVE.md`).
This file has the details.

This repository is public, so it contains no server paths, account names or
host names. Where a command needs one, it is written as a placeholder:

| Placeholder | Meaning | Where to find it |
|---|---|---|
| `<ssh-target>` | SSH alias or `user@host` of the VPS | your `~/.ssh/config` |
| `<web root>` | directory that holds `current`, `releases/` and `data/` | the `root * <web root>/current` line of the site block in the live Caddyfile; `apply-on-server.sh` prints it |
| `<id>` | release id, `YYYYMMDDTHHMMSSZ-<commit>` | `release/LATEST` |

> **Status (2026-12-11, revision 7, Gold-Bug):** nothing of revision 7 has
> been staged on the server. The deploy scripts were tested locally only:
> the helper against hostile archives (`check:goldbug-publish`), a stage
> built from the real build with a dry run and broken stages
> (`check:apply-stage`), the revert log on a scratch tree, `go-live.sh`
> against stubs (`check:go-live`), `publish-on-server.sh` against a local web
> root (`check:publish`). The real run of `apply-on-server.sh` (Caddy,
> systemd, sudo) has **not** run anywhere yet; its first run is the go-live.

## 1. Overview

```
laptop                                   VPS (Caddy on the host)
──────                                   ───────────────────────
./go-live.sh <ssh-target>
  preflight, confirm, merge the PR,
  main fast-forward
deploy/build-release.sh
  npm ci, npm run check, release build,
  fresh GitHub data, OpenTimestamps,
  tar + sha256
deploy/stage.sh <ssh-target> ── ssh/scp ─▶ ~/deploy-staging/<id>/   (SSH user)
  reads the live Caddyfile (read-only)     site.tar.gz, SHA256SUMS, Caddyfile.proposed,
  builds Caddyfile.proposed                apply-on-server.sh, the server parts …
                                         bash …/apply-on-server.sh --dry-run   (no sudo)
                                         sudo bash …/apply-on-server.sh        (y/N)
                                           → <web root>/releases/<id>/, current -> releases/<id>
                                           → <web root>/data/ (user goldbug), refresh timer
                                           → /usr/local/sbin/goldbug-publish + sudoers rule
                                           → Caddyfile (+ backup), reload
                                           → smoke tests; on failure: revert.sh
npm run verify:live
```

- Nothing is built on the server (no Node, no Docker for the site). The
  server needs Python 3.11 or newer for the refresh script (Debian 13: 3.13).
- Caddy's `root` stays `<web root>/current`. Only the symlink target changes.
  Exactly one path, `/data/github.json`, comes from `<web root>/data/`.
- `./ship.sh <ssh-target>` (build → stage → ask → dry run → apply) remains
  for later changes of headers, redirects or caching.

## 2. Building a release

```sh
deploy/build-release.sh --private private/site.private.yaml
```

1. Refuses a dirty working tree (the id must name a real commit; new proofs
   in `timestamps/` do not count).
2. Fetches fresh GitHub data into `.cache/github.json`
   (`server/refresh_github.py`, no token; it must still contain every
   repository of `src/data/github-snapshot.json`). A failure never stops the
   release: the build then uses the snapshot. `--no-github-refresh` skips it.
3. `npm ci` and the full `npm run check`.
4. Stamps every article text with OpenTimestamps and upgrades older proofs
   (`tools/ots.mjs`; never blocking, `--no-ots` skips it, needs the `ots`
   client).
5. `npm run build:release -- --private <file>`: needs `contact.email` and
   `legal.controller`, refuses `example.invalid` test values and any
   visible `TODO(` marker.
6. Packs `dist/` into `release/<id>/site.tar.gz` with the smoke test tables
   (`redirects.tsv`, `expected-headers.tsv`, `data-path.tsv`), the server
   parts (`apply-on-server.sh`, `publish-on-server.sh`, `goldbug-publish.sh`,
   `goldbug-publish.sudoers.in`, `refresh_github.py`,
   `goldbug-refresh.service.in`, `goldbug-refresh.timer`) and `SHA256SUMS`.

`--test-only` rehearses the same pipeline with a test file. Such a release
is marked `TEST-ONLY`, does not update `release/LATEST`, and is refused by
`stage.sh`, `apply-on-server.sh` and `publish`.

## 3. Staging

```sh
deploy/stage.sh <ssh-target>
```

Reads the live Caddyfile over SSH (read-only), runs
`tools/caddy-site-block.mjs propose` on it and uploads the release to
`~/deploy-staging/<id>/` of the SSH user. It prints:

- `outside the block: byte-identical`: everything except the
  `timurmanjosov.com, www.timurmanjosov.com` block, including the whole
  `aura.timurmanjosov.com` block, is unchanged byte for byte. Otherwise it
  aborts.
- the security header comparison (it aborts on anything weaker or on a
  missing directive of the old block),
- `caddy adapt: OK` (syntax check on the server, no sudo).

Review the Caddyfile change before applying it:

```sh
less release/<id>/Caddyfile.diff
```

The revision 7 block drops the language rule for `/` and adds the
`/data/github.json` handle (same security headers, `Cache-Control: public,
max-age=300`).

## 4. Dry run, then going live

Read `deploy/apply-on-server.sh` first. It runs as root. Then, on the
server:

```sh
bash ~/deploy-staging/<id>/apply-on-server.sh --dry-run
```

`--dry-run` is evaluated before anything else, needs no sudo and only uses
reading commands. It checks the checksums of all 13 staged files, the build
(required pages, plain relative paths, only files and directories: a link
in the archive is refused), the web root and data directory from the
proposal, Python ≥ 3.11, `visudo`, the unit files (`systemd-analyze
verify`), and prints every step of a real run. Then:

```sh
sudo bash ~/deploy-staging/<id>/apply-on-server.sh
```

Options: `--yes` (no y/N question), `--without-passwordless-publish` (no
helper, no sudoers rule; removes earlier copies).

The real run:
1. repeats the checks, asks y/N,
2. records Aura's status and security headers,
3. unpacks to `<web root>/releases/<id>/` (root-owned, read-only),
4. backs up the Caddyfile (`backups/Caddyfile.<timestamp>` in Caddy's config
   directory) and validates the new one as the `caddy` user,
5. installs the server parts, each with a backup in
   `/var/backups/goldbug/<id>/` (§9):
   system user `goldbug`; `<web root>/data/` (owner `goldbug`, seeded with the
   release's `data/github.json` if empty); `/usr/local/lib/goldbug/`
   (`refresh_github.py`, `publish-on-server.sh`, `expected-headers.tsv`);
   `goldbug-refresh.service` + `.timer`; `/usr/local/sbin/goldbug-publish`;
   `/etc/sudoers.d/goldbug-publish` (checked with `visudo -cf` before and
   `visudo -c` after),
6. flips `current` atomically, installs the Caddyfile, `systemctl reload
   caddy` (never restart), enables the timer and runs the refresh once (a
   failed first refresh only warns: the seeded data stays),
7. runs the smoke tests (§5),
8. on any failure from step 3 on runs `/var/backups/goldbug/<id>/revert.sh`
   (§6) and exits non-zero.

## 5. Checks after going live

The script checks these itself; `npm run verify:live` (laptop) checks every
URL of the sitemap afterwards. By hand, if in doubt:

```sh
curl -sI https://timurmanjosov.com/                           # 200, no language redirect
curl -sI https://timurmanjosov.com/work/                      # 200
curl -s  https://timurmanjosov.com/data/github.json | head -c 200
curl -sI https://timurmanjosov.com/data/github.json | grep -i cache-control   # public, max-age=300
curl -sI https://timurmanjosov.com/de/                        # 301 → /
curl -sI https://timurmanjosov.com/blog/                      # 301 → /writing/
curl -sI https://timurmanjosov.com/does-not-exist/            # 404 "Ciphertext not found."
curl -sI https://www.timurmanjosov.com/about/                 # 308 → apex
curl -sI https://aura.timurmanjosov.com/                      # same status + headers as before
systemctl list-timers goldbug-refresh.timer
journalctl -u goldbug-refresh.service -n 20
```

What the script tests automatically: `/`, `/work/`, `/writing/`, `/about/`,
`/contact/`, the feed, sitemap, robots.txt, llms.txt, `/ledger.json`,
`/data/github.json` (schema 1, `Cache-Control`, served from the data
directory), `/` with German and English `Accept-Language` (200 both), the
404 page, www → apex, every redirect of the table (status, target, target
answers 200), the exact security headers on a page, a 404 and the GitHub
data, caching of `/_astro/*` and HTML, the timer, the sudo rule, the
helper's refusal of bad arguments, and Aura's status and headers unchanged.

## 6. Revert a go-live

**Automatic:** any failure in `apply-on-server.sh` from the unpacking on
runs the revert script and exits non-zero. The unpacked release stays in
`releases/<id>/` for inspection.

**Later, by hand — one command:**

```sh
ssh -t <ssh-target> sudo bash /var/backups/goldbug/<id>/revert.sh
```

`go-live.sh` and `apply-on-server.sh` print it with the real id. The script
is written while the changes happen (an undo log, in reverse order): it
switches `current` back to the release that was live before, restores the
Caddyfile backup, disables the timer if it was new, restores every replaced
file from `/var/backups/goldbug/<id>/files/` and removes every new one
(helper, sudoers rule, units, `/usr/local/lib/goldbug/`, the data directory
and the user `goldbug` if they were new), then `systemctl daemon-reload` and
`systemctl reload caddy`. It keeps going after a failed step and lists the
failures. `check:apply-stage` runs this mechanism against a scratch tree
(replaced, created and removed files come back exactly).

After a revert the old site is live with the old Caddyfile; the old
Eleventy build expects exactly that Caddyfile (its inline script hash).

**Only the content back** (keep the server parts): `npm run publish --
--rollback`, or by hand:

```sh
cd <web root>
ls -1 releases/ && readlink current
sudo ln -sfn releases/<previous-id> current.next && sudo mv -T current.next current
```

## 7. Later releases and housekeeping

**Content updates** (posts, /about, projects): `npm run studio` → Publish,
or `npm run publish` (`docs/PUBLISHING.md`). After the go-live both use the
helper without a password:

```sh
ssh <ssh-target> sudo -n /usr/local/sbin/goldbug-publish apply <id> < site.tar.gz
ssh <ssh-target> sudo -n /usr/local/sbin/goldbug-publish rollback
```

The helper checks the archive (§9) and runs its own root-owned copy of
`publish-on-server.sh`, which unpacks to `releases/<id>/`, switches
`current`, checks the fixed URLs, the headers and a 404 over HTTP and
switches back on failure. It never writes the Caddyfile and never reloads
Caddy; `publish` refuses if the Caddy block would change. It keeps the
newest 5 releases (`releases/HISTORY`) and never deletes
`releases/legacy-*`. Without the helper (`--with-password`, or a server
without it) `publish` uploads to `~/deploy-staging/publish/<id>/` and runs
`publish-on-server.sh` with `sudo` as before.

**Changes to headers, redirects or caching** still go through
`./ship.sh <ssh-target>`. If the Caddy block did not change,
`apply-on-server.sh` notices it (byte-equal) and leaves the Caddyfile alone.
A second run also reinstalls the server parts from the new release (each
with its own backup and revert script).

Clean up old releases and backups from time to time:
```sh
ls -1dt <web root>/releases/* | tail -n +6     # review first
ls -1d /var/backups/goldbug/*                  # revert scripts of older go-lives
```
and `~/deploy-staging/` (plain user files).

## 8. Changing headers, redirects, caching

Never edit the site block in the live Caddyfile by hand: the next
`stage.sh` would replace it.

1. Edit `deploy/site-config.json` (headers, redirect table, GitHub data path
   and its cache) or `tools/caddy-site-block.mjs` (structure, caching, 404).
2. `npm run caddy:example` → review `deploy/Caddyfile.example`, commit.
3. `npm run check`. `tools/serve.mjs` and `tools/check-http.mjs` use the
   same JSON, so redirects and headers are tested locally.
4. `./ship.sh <ssh-target>`.

The generator refuses a proposal where a header got weaker, a CSP directive
disappeared or a directive of the old block is missing. If you **want**
that (e.g. to add access logging), change the generator, not the live file,
and update the privacy policy in the same commit.

## 9. Server parts and residual risk

**GitHub data.** `goldbug-refresh.timer` starts `goldbug-refresh.service`
every six hours (at :17, up to 10 minutes later, missed runs after boot). It
runs `/usr/bin/python3 -I /usr/local/lib/goldbug/refresh_github.py --output
<web root>/data/github.json --require-from <web root>/current/data/github.json`
as `goldbug`: public API, no token (60 requests/hour; one run needs 1 + one
per showcase repository). Any error, a rate limit or a missing repository
keeps the previous file. Hardening: `ProtectSystem=strict` with the data
directory as the only writable path, `NoNewPrivileges`, no capabilities,
private `/tmp`, devices and users, `@system-service` system calls only,
`MemoryDenyWriteExecute`, IPv4/IPv6/Unix sockets only, 256 MB, 300 s.
`systemd-analyze security` (offline, on this unit): exposure 1.1 "OK"
(measured locally, not on the server). Showcase repositories are the
public ones with the topic `showcase` (`docs/PUBLISHING.md`).

**Passwordless publish (R7 §9.2).** The web root is **not** given to the SSH
user. Instead `/etc/sudoers.d/goldbug-publish` allows exactly

```
<ssh user> ALL=(root) NOPASSWD: /usr/local/sbin/goldbug-publish apply *, /usr/local/sbin/goldbug-publish rollback
```

and the helper trusts nothing it is given: fixed `PATH`, `umask 077`, only
`apply <id>` (id `^[0-9]{8}T[0-9]{6}Z-[0-9a-f]{7,40}$`) and `rollback`; the
archive comes on stdin into a root-only directory, at most 200 MB packed,
1 GB unpacked and 20,000 entries, only regular files and directories under
plain relative names (no links, devices, `..`, absolute paths, spaces or
non-ASCII), listed with a time limit; it uses its own root-owned copies of
`publish-on-server.sh` and the expected headers, reads the web root from the
Caddyfile and never writes it; one run at a time (`flock`).

**Residual risk** (named, accepted): whoever holds the SSH user's key can put
any static content live without a password and can roll back to an older
release. That is what staging already allowed with the password one step
later. They cannot write outside `<web root>/releases/`, change the
Caddyfile or the headers (so not the CSP), or run code as root through the
helper. Further: up to 5 × 1 GB of disk; the `goldbug` user could, if the
refresh script were compromised, put a symlink into the data directory, and
Caddy (user `caddy`) would follow it for `/data/github.json`, i.e. expose
one file Caddy can read. Opt out of the helper with
`--without-passwordless-publish`, or later:
`sudo rm /etc/sudoers.d/goldbug-publish /usr/local/sbin/goldbug-publish`.

## 10. PGP key via WKD (optional)

Once you have a key and an address at this domain:
```sh
gpg --list-keys --with-wkd-hash <address>   # shows the z-base-32 hash
mkdir -p public/.well-known/openpgpkey/hu
gpg --export <address> > public/.well-known/openpgpkey/hu/<hash>
touch public/.well-known/openpgpkey/policy
```
The Caddy block already sends `Access-Control-Allow-Origin: *` for
`/.well-known/openpgpkey/*`. Test with `gpg --locate-keys --auto-key-locate
clear,wkd <address>`.

## 11. Security notes

- `apply-on-server.sh` runs as root. Read every new version before running
  it, especially when it was not written by you. Run `--dry-run` first.
- Releases are root-owned and read-only, so the SSH user cannot modify
  what is served except through the helper (§9). The staging copy is
  verified by checksum right before use.
- `release/`, `private/`, `deploy/Caddyfile.proposed` and
  `deploy/Caddyfile.current` are git-ignored: they contain private data or
  other sites' configuration.
- Aura (`aura.timurmanjosov.com`) has its own block and containers: the
  scripts never touch them, the generator proves the rest of the Caddyfile
  stays byte-identical, and the smoke tests compare Aura before and after.
