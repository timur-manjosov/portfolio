#!/usr/bin/env bash
# Runs LOCALLY. Builds a checked, checksummed release of the site:
#
#   release/<id>/site.tar.gz            the release build (dist/, with private data)
#   release/<id>/redirects.tsv          redirect table for the smoke tests
#   release/<id>/expected-headers.tsv   security headers for the smoke tests
#   release/<id>/data-path.tsv          path + Cache-Control of the GitHub data
#   release/<id>/apply-on-server.sh     the script that installs it (root)
#   release/<id>/…                      the server parts it installs: refresh_github.py,
#                                       the goldbug-refresh units, goldbug-publish(.sudoers.in),
#                                       publish-on-server.sh
#   release/<id>/SHA256SUMS             checksums of all of the above
#   release/LATEST                      the newest <id>
#
# <id> = UTC timestamp + short commit hash, so every release on the server
# can be traced back to exactly one commit. release/ is git-ignored: the
# archive contains the private data rendered into the site.
#
# Usage: deploy/build-release.sh [--private <file>] [--allow-dirty] [--test-only]
#   --private <file>  private data file (default: private/site.private.yaml).
#                     The release build refuses a file without contact.email
#                     or legal.controller, with test values (example.invalid),
#                     and any output with a visible TODO( marker.
#   --allow-dirty     build from a working tree with uncommitted changes
#   --test-only       rehearse the whole pipeline with a test file: test values
#                     are allowed, the release is marked TEST-ONLY, release/LATEST
#                     is not updated, and stage.sh / apply-on-server.sh refuse it.
#   --no-github-refresh
#                     skip fetching fresh GitHub data (offline). By default the
#                     release build first runs server/refresh_github.py into
#                     .cache/github.json (git-ignored); the build renders that
#                     file, or the versioned snapshot if there is none. A failed
#                     fetch keeps the previous file and never stops the release;
#                     on the server the refresh timer replaces the data anyway.
#   --no-ots          skip OpenTimestamps. By default every article whose current
#                     text has no proof is stamped (tools/ots.mjs stamp) and
#                     pending proofs are upgraded, so the release links them.
#                     Needs the `ots` client and network; failures never stop
#                     the release. New proofs land in timestamps/: commit them.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

private_file="private/site.private.yaml"
allow_dirty=0
test_only=0
github_refresh=1
ots=1
while [[ $# -gt 0 ]]; do
  case "$1" in
    --private)
      [[ $# -ge 2 ]] || { echo "error: --private needs a file" >&2; exit 2; }
      private_file="$2"
      shift
      ;;
    --allow-dirty) allow_dirty=1 ;;
    --test-only) test_only=1 ;;
    --no-github-refresh) github_refresh=0 ;;
    --no-ots) ots=0 ;;
    *) echo "error: unknown argument: $1" >&2; exit 2 ;;
  esac
  shift
done

# A release must correspond to a commit; otherwise the id would lie. The one
# exception is timestamps/: proofs that an earlier run stamped and that are
# not committed yet (they are additive and checked against the text).
if [[ ${allow_dirty} -eq 0 && -n "$(git status --porcelain -- . ':(exclude)timestamps')" ]]; then
  echo "error: working tree is not clean. Commit first (or pass --allow-dirty for a test build)." >&2
  exit 1
fi
[[ -f "${private_file}" ]] || {
  echo "error: ${private_file} not found. Fill it in first: docs/GO-LIVE.md, step 1." >&2
  exit 1
}

# Fresh GitHub data first, so that the checks below already see what the
# release will render. Standard library Python only; no token: the public
# API allows 60 requests an hour, one refresh needs one per showcase
# repository plus one.
if [[ ${github_refresh} -eq 1 ]]; then
  mkdir -p .cache
  # --require-from: every repository of the versioned snapshot must still be
  # there (a showcase topic not yet set keeps the snapshot instead).
  if python3 -I server/refresh_github.py --output .cache/github.json \
    --require-from src/data/github-snapshot.json; then
    echo "GitHub data: fresh (.cache/github.json)"
  elif [[ -f .cache/github.json ]]; then
    echo "GitHub data: refresh failed, using the previous .cache/github.json" >&2
  else
    echo "GitHub data: refresh failed, using the versioned snapshot" >&2
  fi
fi

# Clean install from the lockfile, then the full quality gate (public mode,
# which also runs the leak check against private/). A release is only built
# from a state that passes every check.
npm ci
npm run check

# OpenTimestamps for the texts that `npm run check` just built (dist/ has
# the same twins as the release build: the ledger does not depend on the
# private data). Never fails the release.
# A --test-only rehearsal never stamps (no real proofs from a test run).
if [[ ${ots} -eq 1 && ${test_only} -eq 0 ]]; then
  node tools/ots.mjs stamp --dist dist || echo "OpenTimestamps: stamp failed, releasing without new proofs" >&2
  node tools/ots.mjs upgrade || echo "OpenTimestamps: upgrade failed" >&2
fi

# The release build: validates the private file and refuses incomplete data,
# test values and visible TODO( markers (tools/build.mjs --release).
release_args=(--private "${private_file}")
[[ ${test_only} -eq 1 ]] && release_args+=(--allow-test-values)
npm run build:release -- "${release_args[@]}"

id="$(date -u +%Y%m%dT%H%M%SZ)-$(git rev-parse --short=12 HEAD)"
out="release/${id}"
mkdir -p "${out}"

# Reproducible archive: sorted entries, no local user/group names, mtime of
# the commit. Extracted on the server with --no-same-owner anyway.
tar --sort=name --owner=0 --group=0 --numeric-owner \
  --mtime="@$(git log -1 --format=%ct)" \
  -C dist -czf "${out}/site.tar.gz" .

node tools/caddy-site-block.mjs smoke-data "${out}"
cp deploy/apply-on-server.sh deploy/publish-on-server.sh deploy/goldbug-publish.sh \
  deploy/goldbug-publish.sudoers.in deploy/systemd/goldbug-refresh.service.in deploy/systemd/goldbug-refresh.timer \
  server/refresh_github.py "${out}/"

files=(site.tar.gz redirects.tsv expected-headers.tsv data-path.tsv apply-on-server.sh publish-on-server.sh
  goldbug-publish.sh goldbug-publish.sudoers.in refresh_github.py goldbug-refresh.service.in goldbug-refresh.timer)
if [[ ${test_only} -eq 1 ]]; then
  echo "built from ${private_file} with --test-only; never stage or apply this release" >"${out}/TEST-ONLY"
  files+=(TEST-ONLY)
fi
(cd "${out}" && sha256sum "${files[@]}" >SHA256SUMS)

echo "release ${id}"
echo "  $(du -h "${out}/site.tar.gz" | cut -f1)  ${out}/site.tar.gz"
if [[ ${test_only} -eq 1 ]]; then
  echo "  TEST-ONLY: release/LATEST not updated; stage.sh and apply-on-server.sh refuse this release."
  exit 0
fi
echo "${id}" >release/LATEST
if [[ -n "$(git status --porcelain -- timestamps)" ]]; then
  echo "  new or upgraded OpenTimestamps proofs in timestamps/: commit them:"
  echo "    git add timestamps && git commit -m 'chore(timestamps): proofs for the articles'"
fi
echo "next: deploy/stage.sh <ssh-target>"
