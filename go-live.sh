#!/usr/bin/env bash
# Runs LOCALLY. The Gold-Bug go-live in one command (R7 §9.3):
#
#   ./go-live.sh <ssh-target>
#
#   1. preflight: tools, GitHub login, clean tree, the pull request of
#      branch redesign-gold-bug, SSH without a password, the private file;
#      writes private/studio.env (git-ignored) if it is missing
#   2. one confirmation
#   3. merges the pull request (a merge commit; skipped if already merged),
#      then main, fast-forward only
#   4. deploy/build-release.sh (clean install, `npm run check`, release
#      build, fresh GitHub data, OpenTimestamps) and deploy/stage.sh
#   5. the dry run of apply-on-server.sh on the server (no sudo)
#   6. `ssh -t <ssh-target> sudo bash …/apply-on-server.sh`: the one sudo
#      password; it asks y/N once more after printing what it found
#   7. npm run verify:live, then the revert command
#
# Safe to run again: a merged pull request is not merged twice, each run
# builds and stages a new release id, and apply-on-server.sh refuses a
# release that is already applied. It never pushes and never tags.
#
# Revert the go-live: the command printed at the end, also in docs/DEPLOY.md.
#
# Usage: ./go-live.sh <ssh-target> [--branch <name>] [--private <file>]
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")"
usage() { echo "usage: ./go-live.sh <ssh-target> [--branch <name>] [--private <file>]" >&2; exit 2; }
[[ $# -ge 1 ]] || usage
target="$1"
shift
branch=redesign-gold-bug
private=private/site.private.yaml
while [[ $# -gt 0 ]]; do
  case "$1" in
    --branch) [[ $# -ge 2 ]] || usage; branch="$2"; shift ;;
    --private) [[ $# -ge 2 ]] || usage; private="$2"; shift ;;
    *) usage ;;
  esac
  shift
done
# The target ends up as an ssh argument: no options, no shell characters.
[[ "${target}" =~ ^[A-Za-z0-9][A-Za-z0-9._@-]*$ ]] || { echo "error: unusual SSH target: ${target}" >&2; exit 2; }
[[ "${branch}" =~ ^[A-Za-z0-9][A-Za-z0-9._/-]*$ ]] || { echo "error: unusual branch: ${branch}" >&2; exit 2; }

step() { printf '\n==> %s\n' "$*"; }
die() { printf 'go-live: %s\n' "$*" >&2; exit 1; }

# --- 1. preflight --------------------------------------------------------------------
step "preflight"
for tool in git gh node npm ssh scp python3 tar sha256sum; do
  command -v "${tool}" >/dev/null || die "missing tool: ${tool}"
done
gh auth status >/dev/null 2>&1 || die "gh is not logged in (gh auth login)"
[[ -z "$(git status --porcelain)" ]] || die "the working tree is not clean; commit or stash first"
[[ -f "${private}" ]] || die "${private} missing (fields: site.private.example.yaml)"
pr_state="$(gh pr view "${branch}" --json state --jq .state 2>/dev/null)" ||
  die "no pull request for branch ${branch}"
pr_url="$(gh pr view "${branch}" --json url --jq .url)"
case "${pr_state}" in
  OPEN | MERGED) echo "  pull request: ${pr_url} (${pr_state})" ;;
  *) die "the pull request ${pr_url} is ${pr_state}" ;;
esac
ssh -o BatchMode=yes -o ConnectTimeout=15 "${target}" true ||
  die "ssh ${target} does not work without a password prompt (key, agent?)"
echo "  ssh ${target}: OK"
if [[ ! -f private/studio.env ]]; then
  git check-ignore -q private/studio.env || die "private/studio.env would not be git-ignored"
  printf '# Gold-Bug Studio: where "Publish" goes (git-ignored, R7 §8).\nPUBLISH_SSH_TARGET=%s\n' "${target}" \
    >private/studio.env
  echo "  wrote private/studio.env (PUBLISH_SSH_TARGET for the studio)"
fi

# --- 2. confirmation -----------------------------------------------------------------
cat <<EOF

This will:
  - merge ${pr_url} into main (merge commit) unless it is merged already
  - check out main and fast-forward it
  - build, check and stage a release for ${target}
  - show the dry run, then run apply-on-server.sh with sudo (your password)
Nothing is pushed and nothing is tagged.
EOF
read -r -p "Go live? [y/N] " answer
[[ "${answer}" == "y" || "${answer}" == "Y" ]] || { echo "Nothing changed."; exit 1; }

# --- 3. merge -------------------------------------------------------------------------
if [[ "${pr_state}" == OPEN ]]; then
  step "merging ${pr_url}"
  gh pr merge "${branch}" --merge
fi
step "main, fast-forward only"
git fetch origin main
git checkout main
git merge --ff-only FETCH_HEAD

# --- 4. build + stage -------------------------------------------------------------------
step "building the release"
deploy/build-release.sh --private "${private}"
id="$(cat release/LATEST)"
step "staging ${id} on ${target}"
deploy/stage.sh "${target}" "${id}"

# --- 5. dry run ---------------------------------------------------------------------------
step "dry run on the server (no sudo)"
ssh "${target}" bash "deploy-staging/${id}/apply-on-server.sh" --dry-run ||
  die "the dry run found problems; nothing changed on the server"

# --- 6. apply -----------------------------------------------------------------------------
step "apply (sudo)"
ssh -t "${target}" sudo bash "deploy-staging/${id}/apply-on-server.sh" ||
  die "apply-on-server.sh did not finish; it rolled back what it changed (output above)"

# --- 7. verify ----------------------------------------------------------------------------
step "checking the live site"
verified=0
npm run -s verify:live && verified=1

echo
echo "Live: ${id}"
echo "Revert this go-live (site, Caddyfile, every installed file):"
echo "  ssh -t ${target} sudo bash /var/backups/goldbug/${id}/revert.sh"
echo "Content updates from now on: npm run studio, or npm run publish (no password)."
if [[ -n "$(git status --porcelain -- timestamps)" ]]; then
  echo "New OpenTimestamps proofs in timestamps/; commit them on main:"
  echo "  git add timestamps && git commit -m 'chore(timestamps): proofs for the articles'"
fi
[[ ${verified} -eq 1 ]] || die "verify:live reported errors (above); the site is live, decide: fix or revert"
