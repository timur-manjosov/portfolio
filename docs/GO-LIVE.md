# Go-live: Gold-Bug in one command

For Timur. The pull request "feat: Gold-Bug – new design, English only,
GitHub data, studio" (branch `redesign-gold-bug`) holds revision 7. Going
live is one command and one sudo password. Details, placeholders
(`<ssh-target>`, `<web root>`, `<id>`) and the server parts: `docs/DEPLOY.md`.

> Nothing of revision 7 has run against the server yet. The real run of
> `apply-on-server.sh` happens for the first time here.

## 0. Once, before: showcase topics on GitHub

The work table lists the public repositories with the topic `showcase`.
The run that built this branch could not set topics (only the portfolio
repository was reachable). Set them yourself:

```sh
for repo in git-obit vector-calculator aporia epiphyte gauss-trainer aura saeculum; do
  gh repo edit "timur-manjosov/${repo}" --add-topic showcase
done
```

(`tulipa` deliberately not.) Without the topics the release build and the
server timer keep the snapshot data (`--require-from`): nothing breaks, the
numbers only stay at the snapshot's day.

## 1. Private files

`private/site.private.yaml` as before (fields: `site.private.example.yaml`).
`private/studio.env` (the SSH target for the studio's Publish button) is
written by `go-live.sh` if it is missing.

## 2. The command

```sh
./go-live.sh <ssh-target>
```

1. **Preflight:** tools (git, gh, node, npm, ssh, scp, python3, …), `gh`
   logged in, a clean tree, the pull request of `redesign-gold-bug` open or
   merged, `ssh <ssh-target>` without a password prompt, the private file.
2. **One question:** "Go live? [y/N]".
3. Merges the pull request (merge commit; skipped if already merged), checks
   out `main` and fast-forwards it. Nothing is pushed, nothing tagged.
4. `deploy/build-release.sh`: `npm ci`, the full `npm run check`, fresh
   GitHub data, OpenTimestamps proofs for every article (needs the `ots`
   client: `pip install opentimestamps-client`; without it the step warns
   and goes on), the release build.
5. `deploy/stage.sh`: upload to `~/deploy-staging/<id>/`, Caddyfile proposal
   (`release/<id>/Caddyfile.diff`), `caddy adapt` on the server.
6. The dry run on the server (no sudo). A problem stops here.
7. `ssh -t <ssh-target> sudo bash …/apply-on-server.sh`: **your sudo
   password**, then the script's own y/N after its checks. It installs the
   server parts, switches, reloads Caddy, runs the smoke tests and reverts
   everything itself on any failure.
8. `npm run verify:live`, then the revert command with the real id.

Safe to run again: a merged pull request is not merged twice; each run
builds a new release id.

## 3. Afterwards

- The new OpenTimestamps proofs are in `timestamps/` (uncommitted). Commit
  them on `main`:
  ```sh
  git add timestamps && git commit -m "chore(timestamps): proofs for the articles"
  ```
  A few hours later (once Bitcoin confirmed them) `npm run ots -- upgrade`
  and commit again; the next publish carries the confirmed proofs.
- `systemctl list-timers goldbug-refresh.timer` on the server shows the next
  GitHub refresh.
- Push `main` when you want (`npm run check:prepush` first; it must say GO).

## 4. Undo

```sh
ssh -t <ssh-target> sudo bash /var/backups/goldbug/<id>/revert.sh
```

Restores the previous site, the Caddyfile and every file the go-live
replaced, removes everything it added (`docs/DEPLOY.md` §6).

## 5. Every later update

`npm run studio` (write, preview, commit, Publish) or `npm run publish`:
no password, through the helper installed by the go-live
(`docs/PUBLISHING.md`). Headers, redirects or caching: `./ship.sh
<ssh-target>`.

## The same by hand

If you prefer single steps (each one is what `go-live.sh` runs):

```sh
gh pr merge redesign-gold-bug --merge
git checkout main && git pull --ff-only
deploy/build-release.sh --private private/site.private.yaml
deploy/stage.sh <ssh-target>
ssh <ssh-target> bash deploy-staging/$(cat release/LATEST)/apply-on-server.sh --dry-run
ssh -t <ssh-target> sudo bash deploy-staging/$(cat release/LATEST)/apply-on-server.sh
npm run verify:live
```
