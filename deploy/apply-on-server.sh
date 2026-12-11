#!/usr/bin/env bash
# Runs ON THE VPS, as root:   sudo bash ~/deploy-staging/<id>/apply-on-server.sh
# Rehearsal, no root, changes nothing:
#                             bash ~/deploy-staging/<id>/apply-on-server.sh --dry-run
#
# Puts a staged release (deploy/build-release.sh + deploy/stage.sh) live and
# installs the server side of Gold-Bug (R7 §9.1):
#   1. verifies every staged file against SHA256SUMS and checks the build
#   2. asks y/N (skipped with --yes), records a baseline of the Aura site
#   3. unpacks the build into <web root>/releases/<id>/
#   4. validates the proposed Caddyfile (as the caddy user) after a backup
#   5. installs, each with a backup of what it replaces:
#        - system user goldbug, data directory <web root>/data (goldbug,
#          seeded with the release's data/github.json if empty)
#        - /usr/local/lib/goldbug/refresh_github.py and the systemd service
#          and timer goldbug-refresh (every 6 h, hardened, writes only the
#          data directory)
#        - /usr/local/sbin/goldbug-publish and /etc/sudoers.d/goldbug-publish
#          (passwordless content updates, R7 §9.2; not with
#          --without-passwordless-publish, which removes earlier copies)
#   6. switches `current`, installs the Caddyfile, reloads Caddy (never a
#      restart), enables the timer and runs the refresh once (a failed first
#      refresh only warns: the seeded file stays)
#   7. smoke-tests pages, /data/github.json, redirects, www, headers, caching,
#      the 404 page, sudo rules, the timer, and that Aura answers as before
#   8. on ANY failure from step 3 on: runs the revert script it wrote while
#      changing things, which restores every replaced file and removes every
#      new one, and exits non-zero
#
# The revert script stays on the server: a later "undo this go-live" is
#   sudo bash /var/backups/goldbug/<id>/revert.sh
# (docs/DEPLOY.md, section "Revert a go-live").
#
# The web root is not written in this script (the repository is public): it
# is read from the `root * <web root>/current` line of the generated block in
# Caddyfile.proposed, which deploy/stage.sh took from the live Caddyfile.
#
# --dry-run is evaluated before anything else. It runs without sudo, uses
# only reading commands, prints every step a real run would take and exits 0
# only if all preconditions hold.
#
# Read it before running it: it runs with root privileges.
set -euo pipefail
umask 022
# A fixed PATH: an SSH session of a normal user often lacks the sbin
# directories (the dry run then failed with "missing tool: runuser"), and a
# root run must not depend on the caller's PATH either.
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

# --- arguments (first, before any other step) --------------------------------
DRY_RUN=0
YES=0
PUBLISH_HELPER=1
STAGE=""
usage() { echo "usage: [--dry-run [--stage-dir <dir>]] [--yes] [--without-passwordless-publish]" >&2; exit 2; }
while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run) DRY_RUN=1 ;;
    --yes) YES=1 ;;
    --without-passwordless-publish) PUBLISH_HELPER=0 ;;
    --stage-dir)
      # Only for rehearsing a local release directory (docs/GO-LIVE.md).
      [[ $# -ge 2 ]] || { echo "ERROR: --stage-dir needs a directory" >&2; exit 2; }
      STAGE="$2"
      shift
      ;;
    *) echo "ERROR: unknown argument: $1" >&2; usage ;;
  esac
  shift
done
if [[ -n "${STAGE}" && ${DRY_RUN} -eq 0 ]]; then
  echo "ERROR: --stage-dir is only allowed with --dry-run; a real run uses the staged copy of this script" >&2
  exit 2
fi
[[ -n "${STAGE}" ]] || STAGE="$(dirname "${BASH_SOURCE[0]}")"
STAGE="$(cd "${STAGE}" && pwd)"

CADDYFILE=/etc/caddy/Caddyfile
BACKUP_DIR=/etc/caddy/backups
SITE_HOST=timurmanjosov.com
AURA_HOST=aura.timurmanjosov.com
MARK_BEGIN="# BEGIN timurmanjosov.com"
SERVICE_USER=goldbug
LIB=/usr/local/lib/goldbug
HELPER=/usr/local/sbin/goldbug-publish
SUDOERS_FILE=/etc/sudoers.d/goldbug-publish
HELPER_WORK=/var/lib/goldbug-publish
UNIT_DIR=/etc/systemd/system
SERVICE=goldbug-refresh.service
TIMER=goldbug-refresh.timer
ID="$(basename "${STAGE}")"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
SYS_BACKUP="/var/backups/goldbug/${ID}"
STAGED_FILES=(site.tar.gz Caddyfile.proposed Caddyfile.at-staging redirects.tsv expected-headers.tsv
  data-path.tsv apply-on-server.sh publish-on-server.sh goldbug-publish.sh goldbug-publish.sudoers.in
  refresh_github.py goldbug-refresh.service.in goldbug-refresh.timer)

log() { printf '==> %s\n' "$*"; }
die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }
plan() { printf '  [plan] %s\n' "$*"; }

# --- preconditions (shared by --dry-run and the real run; read-only) --------
PROBLEMS=0
problem() {
  printf '  PROBLEM: %s\n' "$*" >&2
  PROBLEMS=$((PROBLEMS + 1))
}

log "release ${ID} in ${STAGE}"
[[ "${ID}" =~ ^[0-9]{8}T[0-9]{6}Z-[0-9a-f]{7,40}$ ]] || problem "unexpected staging directory name: ${ID}"

# A release built from test data (deploy/build-release.sh --test-only) must
# never go live, not even by accident.
[[ ! -e "${STAGE}/TEST-ONLY" ]] || problem "this is a TEST-ONLY release (test values inside); it can never be applied"

for tool in caddy curl tar sha256sum systemctl runuser getent cmp awk python3 useradd install flock timeout; do
  command -v "${tool}" >/dev/null || problem "missing tool: ${tool}"
done
if [[ ${PUBLISH_HELPER} -eq 1 ]]; then
  command -v visudo >/dev/null || problem "missing tool: visudo (or use --without-passwordless-publish)"
  command -v sudo >/dev/null || problem "missing tool: sudo (or use --without-passwordless-publish)"
fi
if command -v python3 >/dev/null; then
  # refresh_github.py needs 3.11 (datetime.UTC); the unit runs /usr/bin/python3.
  [[ -x /usr/bin/python3 ]] || problem "/usr/bin/python3 missing (the service runs it)"
  /usr/bin/python3 -I -c 'import sys; sys.exit(sys.version_info < (3, 11))' 2>/dev/null ||
    problem "Python 3.11 or newer needed for refresh_github.py"
fi

log "verifying checksums"
if [[ -f "${STAGE}/SHA256SUMS" ]]; then
  (cd "${STAGE}" && sha256sum --quiet -c SHA256SUMS) || problem "checksum mismatch"
  for f in "${STAGED_FILES[@]}"; do
    grep -q " ${f}\$" "${STAGE}/SHA256SUMS" || problem "${f} is not covered by SHA256SUMS"
  done
else
  problem "${STAGE}/SHA256SUMS missing (not a staged release)"
fi

log "checking the build archive"
if [[ -f "${STAGE}/site.tar.gz" ]]; then
  listing="$(tar -tzf "${STAGE}/site.tar.gz" 2>/dev/null || true)"
  for f in index.html 404.html work/index.html writing/index.html about/index.html contact/index.html \
    sitemap.xml feed.xml ledger.json data/github.json; do
    grep -qxF "./${f}" <<<"${listing}" || problem "build is incomplete: ${f} missing"
  done
  if grep -qvE '^\./([A-Za-z0-9._~@+-]+/?)*$' <<<"${listing}" || grep -qE '(^|/)\.\.(/|$)' <<<"${listing}"; then
    problem "archive contains unexpected paths"
  fi
  # Only regular files and directories: a symlink in the build would let
  # Caddy serve whatever it points to (file_server follows links).
  if tar --quoting-style=escape -tvzf "${STAGE}/site.tar.gz" 2>/dev/null | cut -c1 | grep -qv '^[-d]$'; then
    problem "archive contains entries that are not files or directories (links, devices)"
  fi
  if grep -q 'example\.invalid' <(tar -xzOf "${STAGE}/site.tar.gz" 2>/dev/null || true); then
    problem "the build contains test values (example.invalid)"
  fi
else
  problem "site.tar.gz missing"
fi

# The GitHub data path and its Cache-Control, from the generator.
DATA_PATH=""
DATA_CACHE=""
if [[ -f "${STAGE}/data-path.tsv" ]]; then
  IFS=$'\t' read -r DATA_PATH DATA_CACHE <"${STAGE}/data-path.tsv" || true
  [[ "${DATA_PATH}" =~ ^/[a-z0-9/-]+\.json$ && -n "${DATA_CACHE}" ]] || problem "data-path.tsv unreadable"
else
  problem "data-path.tsv missing"
fi

# The web root comes from the generated block of the proposal; the data
# directory sits next to its releases.
SITE_DIR=""
if [[ -f "${STAGE}/Caddyfile.proposed" ]]; then
  site_root="$(awk -v mark="${MARK_BEGIN}" 'index($0, mark) == 1 { inblock = 1 }
    inblock && $1 == "root" && $2 == "*" { print $3; exit }' "${STAGE}/Caddyfile.proposed")"
  if [[ "${site_root}" =~ ^/[A-Za-z0-9._/-]+/current$ && "${site_root}" != *..* ]]; then
    SITE_DIR="${site_root%/current}"
    log "web root (from Caddyfile.proposed): ${SITE_DIR}"
    awk -v mark="${MARK_BEGIN}" -v want="${SITE_DIR}/data" 'index($0, mark) == 1 { inblock = 1 }
      inblock && $1 == "root" && $2 == "*" && $3 == want { found = 1 } END { exit !found }' \
      "${STAGE}/Caddyfile.proposed" || problem "the generated block does not serve ${SITE_DIR}/data"
  else
    problem "no usable 'root * <dir>/current' in the generated block of Caddyfile.proposed"
  fi
else
  problem "Caddyfile.proposed missing"
fi
RELEASES="${SITE_DIR}/releases"
TARGET="${RELEASES}/${ID}"
DATA_DIR="${SITE_DIR}/data"

log "checking the server state"
if [[ -r "${CADDYFILE}" ]]; then
  # The proposal was generated from the Caddyfile as it was at staging time.
  # If someone changed the live file since, the proposal would silently
  # undo that change: refuse, and ask for a fresh deploy/stage.sh run.
  cmp -s "${STAGE}/Caddyfile.at-staging" "${CADDYFILE}" ||
    problem "${CADDYFILE} changed since staging; run deploy/stage.sh again"
else
  problem "${CADDYFILE} not readable"
fi
if [[ -n "${SITE_DIR}" ]]; then
  [[ -d "${SITE_DIR}" ]] || problem "web root ${SITE_DIR} does not exist"
  [[ ! -e "${TARGET}" ]] || problem "${TARGET} already exists (release applied before? build a new one)"
  if [[ -L "${SITE_DIR}/current" ]]; then
    log "current -> $(readlink "${SITE_DIR}/current") (symlink)"
  elif [[ -d "${SITE_DIR}/current" ]]; then
    log "current is a directory (legacy layout; will be kept as releases/legacy-${STAMP})"
  else
    log "current does not exist yet (first release)"
  fi
  if [[ -L "${DATA_DIR}" || ( -e "${DATA_DIR}" && ! -d "${DATA_DIR}" ) ]]; then
    problem "${DATA_DIR} exists and is not a directory"
  elif [[ -d "${DATA_DIR}" ]]; then
    log "data directory exists (owner $(stat -c '%U' "${DATA_DIR}"))"
  fi
fi
[[ ! -e "${SYS_BACKUP}" ]] || problem "${SYS_BACKUP} already exists (this release was applied before)"
if getent passwd "${SERVICE_USER}" >/dev/null; then
  log "user ${SERVICE_USER} exists"
  [[ "$(getent passwd "${SERVICE_USER}" | cut -d: -f3)" -ne 0 ]] || problem "user ${SERVICE_USER} has uid 0"
fi
for path in "${LIB}" "${HELPER}" "${SUDOERS_FILE}" "${UNIT_DIR}/${SERVICE}" "${UNIT_DIR}/${TIMER}"; do
  [[ ! -L "${path}" ]] || problem "${path} is a symlink"
done
# The SSH user who gets the sudo rule: the one who called sudo, in a dry run
# the current user.
PUBLISH_USER="${SUDO_USER:-$(id -un)}"
if [[ ${PUBLISH_HELPER} -eq 1 ]]; then
  [[ "${PUBLISH_USER}" =~ ^[a-z_][a-z0-9_-]{0,31}$ && "${PUBLISH_USER}" != root ]] ||
    problem "no usable SSH user for the sudo rule (run with sudo from that user, or --without-passwordless-publish)"
  if [[ -r /etc/sudoers ]]; then
    grep -Eq '^[@#]includedir[[:space:]]+/etc/sudoers\.d[[:space:]]*$' /etc/sudoers ||
      problem "/etc/sudoers does not include /etc/sudoers.d"
  else
    log "/etc/sudoers not readable as $(id -un); a real run checks its includedir"
  fi
fi
systemctl is-active --quiet caddy || problem "caddy service is not active"
if command -v caddy >/dev/null && [[ -f "${STAGE}/Caddyfile.proposed" ]]; then
  # adapt only parses; unlike validate it touches no storage and needs no root.
  caddy adapt --adapter caddyfile --config "${STAGE}/Caddyfile.proposed" >/dev/null 2>&1 ||
    problem "caddy adapt rejects Caddyfile.proposed"
fi
if [[ -f "${STAGE}/refresh_github.py" ]] && command -v python3 >/dev/null; then
  python3 -I -c 'import ast, sys; ast.parse(open(sys.argv[1], encoding="utf-8").read())' \
    "${STAGE}/refresh_github.py" 2>/dev/null || problem "refresh_github.py does not parse"
fi
for f in goldbug-publish.sh publish-on-server.sh; do
  [[ ! -f "${STAGE}/${f}" ]] || bash -n "${STAGE}/${f}" 2>/dev/null || problem "${f} has a syntax error"
done
render_unit() { # template → stdout, placeholders replaced
  sed -e "s|@DATA_DIR@|${DATA_DIR}|g" -e "s|@WEB_ROOT@|${SITE_DIR}|g" "$1"
}
if command -v systemd-analyze >/dev/null && [[ -n "${SITE_DIR}" && -f "${STAGE}/goldbug-refresh.service.in" ]]; then
  units="$(mktemp -d)"
  render_unit "${STAGE}/goldbug-refresh.service.in" >"${units}/${SERVICE}"
  cp "${STAGE}/goldbug-refresh.timer" "${units}/${TIMER}"
  # verify complains about the not yet existing user and script; only real
  # syntax errors count.
  out="$(systemd-analyze verify "${units}/${SERVICE}" "${units}/${TIMER}" 2>&1 || true)"
  if grep -qiE 'unknown (key|section)|failed to parse|invalid' <<<"${out}"; then
    problem "systemd-analyze verify: ${out}"
  fi
  rm -rf "${units}"
fi

if [[ ${DRY_RUN} -eq 1 ]]; then
  echo
  log "dry run: a real run (sudo) would now"
  plan "ask y/N (unless --yes)"
  plan "record status + security headers of https://${AURA_HOST}/"
  plan "unpack site.tar.gz into ${SITE_DIR:-<web root>}/releases/${ID} (root:root, dirs 755, files 644)"
  plan "back up ${CADDYFILE} to ${BACKUP_DIR}/Caddyfile.<UTC timestamp>"
  if cmp -s "${STAGE}/Caddyfile.proposed" "${STAGE}/Caddyfile.at-staging"; then
    plan "leave ${CADDYFILE} unchanged (proposal identical)"
  else
    plan "validate Caddyfile.proposed as user caddy, install it as ${CADDYFILE} (root:root 644)"
  fi
  plan "back up every file it replaces to ${SYS_BACKUP}/ and write ${SYS_BACKUP}/revert.sh"
  getent passwd "${SERVICE_USER}" >/dev/null || plan "create system user ${SERVICE_USER} (no login, no home)"
  plan "data directory ${DATA_DIR:-<web root>/data} (${SERVICE_USER}, 755), seeded with the release's data/github.json if empty"
  plan "install ${LIB}/refresh_github.py, ${UNIT_DIR}/${SERVICE} and ${TIMER} (every 6 h, writes only the data directory)"
  if [[ ${PUBLISH_HELPER} -eq 1 ]]; then
    plan "install ${HELPER} and ${SUDOERS_FILE} for ${PUBLISH_USER} (checked with visudo -cf)"
  else
    plan "no passwordless publish: remove ${HELPER} and ${SUDOERS_FILE} if present"
  fi
  plan "switch ${SITE_DIR:-<web root>}/current -> releases/${ID} (atomic rename)"
  plan "systemctl reload caddy (never restart), enable ${TIMER}, run ${SERVICE} once"
  plan "smoke tests: pages, ${DATA_PATH:-the GitHub data}, $(grep -c . "${STAGE}/redirects.tsv" 2>/dev/null || echo 0) redirects, www, headers, caching, 404, sudo rule, timer, Aura unchanged"
  plan "on any failure: run the revert script, exit 1"
  echo
  if [[ ${PROBLEMS} -gt 0 ]]; then
    echo "dry run: ${PROBLEMS} problem(s) above; a real run would stop before changing anything." >&2
    exit 1
  fi
  echo "dry run: all preconditions hold. Nothing was changed."
  exit 0
fi

# --- real run -----------------------------------------------------------------
[[ ${EUID} -eq 0 ]] || die "run with sudo (or use --dry-run)"
[[ ${PROBLEMS} -eq 0 ]] || die "${PROBLEMS} precondition(s) failed, nothing changed"
if [[ ${PUBLISH_HELPER} -eq 1 ]]; then
  grep -Eq '^[@#]includedir[[:space:]]+/etc/sudoers\.d[[:space:]]*$' /etc/sudoers ||
    die "/etc/sudoers does not include /etc/sudoers.d; nothing changed (or use --without-passwordless-publish)"
fi
if [[ ${YES} -eq 0 ]]; then
  [[ -t 0 ]] || die "no terminal to ask on; pass --yes after reading the dry run"
  read -r -p "Put ${ID} live and install the Gold-Bug server parts on this machine? [y/N] " answer
  [[ "${answer}" == "y" || "${answer}" == "Y" ]] || { echo "Nothing changed."; exit 1; }
fi
WORK="$(mktemp -d)"

# All requests go to this machine, independent of DNS.
CURL=(curl -sS --max-time 15 --resolve "${SITE_HOST}:443:127.0.0.1" --resolve "www.${SITE_HOST}:443:127.0.0.1"
  --resolve "${AURA_HOST}:443:127.0.0.1")

# Security-relevant response headers (name: value), lower-cased names, sorted.
security_headers() {
  "${CURL[@]}" -o /dev/null -D - "$1" | tr -d '\r' |
    grep -iE '^(content-security-policy|strict-transport-security|x-frame-options|x-content-type-options|referrer-policy|permissions-policy|x-robots-tag|cross-origin-[a-z-]+|access-control-allow-origin):' |
    awk -F': ' '{ printf "%s: %s\n", tolower($1), substr($0, index($0, ": ") + 2) }' | sort
}
status_of() { "${CURL[@]}" -o /dev/null -w '%{http_code}' "$1"; }

# --- the undo log ---------------------------------------------------------------
# Every change below first records how to undo it. The revert script is the
# undo log in reverse order; the automatic rollback runs exactly that script,
# so a later manual revert does the same as a failed run.
UNDO=()
undo() { # command words, quoted into one line of the revert script
  local line
  printf -v line '%q ' "$@"
  UNDO+=("step ${line% }")
}
# The echo lines below write shell code into revert.sh: their $ must reach
# that file unexpanded, so the single quotes are intended.
# shellcheck disable=SC2016
write_revert() {
  local f="${SYS_BACKUP}/revert.sh" i
  {
    echo '#!/usr/bin/env bash'
    echo "# Reverts the go-live of ${ID} (applied ${STAMP}) by deploy/apply-on-server.sh."
    echo "# Run: sudo bash ${f}"
    echo '# It undoes the changes in reverse order and keeps going after a failed step.'
    echo 'set -uo pipefail'
    echo 'export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin'
    echo '[[ ${EUID} -eq 0 ]] || { echo "run with sudo" >&2; exit 1; }'
    echo 'errors=0'
    echo 'step() { "$@" || { echo "  FAILED: $*" >&2; errors=$((errors + 1)); }; }'
    for ((i = ${#UNDO[@]} - 1; i >= 0; i--)); do echo "${UNDO[i]}"; done
    echo 'step systemctl daemon-reload'
    echo 'step systemctl reload caddy'
    echo 'if [[ ${errors} -gt 0 ]]; then echo "revert: ${errors} step(s) failed, see above" >&2; exit 1; fi'
    echo "echo 'revert: done; the site serves what it served before ${ID}'"
  } >"${f}.new"
  chmod 700 "${f}.new"
  mv -f "${f}.new" "${f}"
}
# Replace a file (or remove it, with an empty source): back up the old one,
# record the undo, install atomically.
put_file() { # <source or ""> <target> <mode> [owner:group]
  local src="$1" dst="$2" mode="$3" owner="${4:-root:root}" saved
  if [[ -e "${dst}" ]]; then
    saved="${SYS_BACKUP}/files${dst}"
    mkdir -p "$(dirname "${saved}")"
    cp -p "${dst}" "${saved}"
    undo install -o "$(stat -c '%U' "${dst}")" -g "$(stat -c '%G' "${dst}")" -m "$(stat -c '%a' "${dst}")" "${saved}" "${dst}"
  else
    undo rm -f -- "${dst}"
  fi
  if [[ -n "${src}" ]]; then
    install -o "${owner%%:*}" -g "${owner##*:}" -m "${mode}" "${src}" "${dst}.goldbug-new"
    mv -f "${dst}.goldbug-new" "${dst}"
  else
    rm -f -- "${dst}"
  fi
}

DONE=0
on_exit() {
  local code=$?
  [[ ${DONE} -eq 1 ]] && return
  trap - EXIT
  printf '\nERROR during go-live (exit %s). Rolling back.\n' "${code}" >&2
  if [[ -d "${SYS_BACKUP}" ]]; then
    write_revert
    bash "${SYS_BACKUP}/revert.sh" || echo "  WARNING: the revert reported failures (see above)" >&2
  fi
  rm -f "${CADDYFILE}.new"
  echo "  aura after rollback: HTTP $(status_of "https://${AURA_HOST}/" || echo 000)" >&2
  echo "  release left in ${TARGET} for inspection (delete when done)." >&2
  exit 1
}
trap on_exit EXIT
trap 'exit 130' INT TERM

# --- 2. baseline of the neighbour site --------------------------------------
log "recording baseline of https://${AURA_HOST}/"
AURA_STATUS_BEFORE="$(status_of "https://${AURA_HOST}/" || echo 000)"
security_headers "https://${AURA_HOST}/" >"${WORK}/aura.before" || true

mkdir -p /var/backups/goldbug
chmod 700 /var/backups/goldbug
mkdir -m 700 "${SYS_BACKUP}"

# --- 3. unpack the release ----------------------------------------------------
log "unpacking into ${TARGET}"
mkdir -p "${RELEASES}"
tar -xzf "${STAGE}/site.tar.gz" --no-same-owner --no-same-permissions -C "${WORK}" --one-top-level=site
# Releases are owned by root and read-only for everyone else: Caddy only
# needs to read them, and the SSH user cannot modify what is served.
chown -R root:root "${WORK}/site"
find "${WORK}/site" -type d -exec chmod 755 {} +
find "${WORK}/site" -type f -exec chmod 644 {} +
mv "${WORK}/site" "${TARGET}"

# --- 4. back up + validate the Caddyfile --------------------------------------
mkdir -p "${BACKUP_DIR}"
BACKUP="${BACKUP_DIR}/Caddyfile.${STAMP}"
cp -p "${CADDYFILE}" "${BACKUP}"
log "Caddyfile backed up to ${BACKUP}"

CADDY_CHANGED=0
if ! cmp -s "${STAGE}/Caddyfile.proposed" "${CADDYFILE}"; then
  CADDY_CHANGED=1
  # Same directory as the live file, so the later mv is atomic and relative
  # imports in the Caddyfile resolve the same way.
  install -o root -g root -m 644 "${STAGE}/Caddyfile.proposed" "${CADDYFILE}.new"
  CADDY_HOME="$(getent passwd caddy | cut -d: -f6)"
  [[ -n "${CADDY_HOME}" ]] || die "system user caddy not found"
  log "validating the proposed Caddyfile as user caddy"
  # As the service user with its own HOME: validate provisions modules and may
  # touch Caddy's storage; run as root it could create root-owned files there.
  (cd /tmp && runuser -u caddy -- env HOME="${CADDY_HOME}" \
    caddy validate --adapter caddyfile --config "${CADDYFILE}.new") || die "caddy validate failed"
fi

# --- 5. server components -------------------------------------------------------
if ! getent passwd "${SERVICE_USER}" >/dev/null; then
  log "creating system user ${SERVICE_USER}"
  useradd --system --user-group --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin "${SERVICE_USER}"
  undo userdel "${SERVICE_USER}"
fi
if [[ ! -d "${DATA_DIR}" ]]; then
  log "creating ${DATA_DIR}"
  install -d -o "${SERVICE_USER}" -g "${SERVICE_USER}" -m 755 "${DATA_DIR}"
  undo rm -rf -- "${DATA_DIR}"
else
  undo chown "$(stat -c '%U:%G' "${DATA_DIR}")" "${DATA_DIR}"
  chown "${SERVICE_USER}:${SERVICE_USER}" "${DATA_DIR}"
  chmod 755 "${DATA_DIR}"
fi
if [[ ! -s "${DATA_DIR}/github.json" ]]; then
  log "seeding ${DATA_DIR}/github.json with the release's data"
  put_file "${TARGET}/data/github.json" "${DATA_DIR}/github.json" 644 "${SERVICE_USER}:${SERVICE_USER}"
fi

if [[ ! -d "${LIB}" ]]; then
  install -d -o root -g root -m 755 "${LIB}"
  undo rm -rf -- "${LIB}"
fi
log "installing ${LIB}/refresh_github.py and the ${TIMER}"
put_file "${STAGE}/refresh_github.py" "${LIB}/refresh_github.py" 644
render_unit "${STAGE}/goldbug-refresh.service.in" >"${WORK}/${SERVICE}"
put_file "${WORK}/${SERVICE}" "${UNIT_DIR}/${SERVICE}" 644
put_file "${STAGE}/goldbug-refresh.timer" "${UNIT_DIR}/${TIMER}" 644
TIMER_WAS_ENABLED=0
systemctl is-enabled --quiet "${TIMER}" 2>/dev/null && TIMER_WAS_ENABLED=1
[[ ${TIMER_WAS_ENABLED} -eq 1 ]] || undo systemctl disable --now "${TIMER}"

if [[ ${PUBLISH_HELPER} -eq 1 ]]; then
  log "installing ${HELPER} and ${SUDOERS_FILE} for ${PUBLISH_USER}"
  put_file "${STAGE}/publish-on-server.sh" "${LIB}/publish-on-server.sh" 644
  put_file "${STAGE}/expected-headers.tsv" "${LIB}/expected-headers.tsv" 644
  put_file "${STAGE}/goldbug-publish.sh" "${HELPER}" 755
  [[ -d "${HELPER_WORK}" ]] || undo rm -rf -- "${HELPER_WORK}"
  sed "s|@USER@|${PUBLISH_USER}|g" "${STAGE}/goldbug-publish.sudoers.in" >"${WORK}/sudoers"
  visudo -cf "${WORK}/sudoers" >/dev/null || die "visudo rejects the generated sudoers file"
  put_file "${WORK}/sudoers" "${SUDOERS_FILE}" 440
  visudo -c >/dev/null || die "the sudo configuration does not parse with ${SUDOERS_FILE}"
else
  log "no passwordless publish: removing ${HELPER} and ${SUDOERS_FILE} if present"
  [[ ! -e "${SUDOERS_FILE}" ]] || put_file "" "${SUDOERS_FILE}" 440
  [[ ! -e "${HELPER}" ]] || put_file "" "${HELPER}" 755
fi
systemctl daemon-reload

# --- 6. switch -------------------------------------------------------------
OLD_CURRENT=""
if [[ -L "${SITE_DIR}/current" ]]; then
  OLD_CURRENT="$(readlink "${SITE_DIR}/current")"
elif [[ -d "${SITE_DIR}/current" ]]; then
  # Legacy layout: `current` is a real directory. Keep it as a release so
  # the revert can point back at it.
  OLD_CURRENT="releases/legacy-${STAMP}"
  log "migrating directory ${SITE_DIR}/current to ${SITE_DIR}/${OLD_CURRENT}"
  ln -sfn "${OLD_CURRENT}" "${SITE_DIR}/current.next"
  mv "${SITE_DIR}/current" "${SITE_DIR}/${OLD_CURRENT}"
  mv -T "${SITE_DIR}/current.next" "${SITE_DIR}/current"
fi
if [[ -n "${OLD_CURRENT}" ]]; then
  # The undo log is replayed in reverse: record the rename first.
  undo mv -T "${SITE_DIR}/current.next" "${SITE_DIR}/current"
  undo ln -sfn "${OLD_CURRENT}" "${SITE_DIR}/current.next"
else
  undo rm -f -- "${SITE_DIR}/current"
fi
log "switching current -> releases/${ID}"
ln -sfn "releases/${ID}" "${SITE_DIR}/current.next"
mv -T "${SITE_DIR}/current.next" "${SITE_DIR}/current"

if [[ ${CADDY_CHANGED} -eq 1 ]]; then
  log "installing the new Caddyfile"
  undo cp -p "${BACKUP}" "${CADDYFILE}"
  mv -f "${CADDYFILE}.new" "${CADDYFILE}"
fi
# From here on the revert script exists on disk, also if this shell dies.
write_revert
log "reloading Caddy"
systemctl reload caddy
systemctl is-active --quiet caddy

log "enabling ${TIMER} and running ${SERVICE} once"
systemctl enable --now "${TIMER}"
if ! systemctl start "${SERVICE}"; then
  echo "  WARNING: the first refresh failed (the seeded data stays online): journalctl -u ${SERVICE}" >&2
fi
sleep 1

# --- 7. smoke tests ----------------------------------------------------------
log "smoke tests"
FAILURES=0
fail() { echo "  FAIL: $*" >&2; FAILURES=$((FAILURES + 1)); }
S="https://${SITE_HOST}"

expect_status() { # url status [body-substring]
  local body code
  body="$("${CURL[@]}" -o - -w '\n%{http_code}' "$1")" || { fail "$1: request failed"; return; }
  code="${body##*$'\n'}"
  [[ "${code}" == "$2" ]] || fail "$1: HTTP ${code}, expected $2"
  if [[ -n "${3:-}" && "${body}" != *"$3"* ]]; then fail "$1: body lacks '$3'"; fi
}

expect_status "${S}/" 200 '<html lang="en"'
expect_status "${S}/work/" 200 '<html lang="en"'
expect_status "${S}/writing/" 200 '<html lang="en"'
expect_status "${S}/about/" 200
expect_status "${S}/contact/" 200
expect_status "${S}/feed.xml" 200 '<rss'
expect_status "${S}/sitemap.xml" 200 '<urlset'
expect_status "${S}/robots.txt" 200 'Sitemap:'
expect_status "${S}/llms.txt" 200 'Timur Manjosov'
expect_status "${S}/ledger.json" 200 '"genesis"'
expect_status "${S}${DATA_PATH}" 200 '"schema": 1'
expect_status "${S}/does-not-exist-${STAMP}/" 404 'Ciphertext not found'

# No language door any more: "/" answers 200 whatever the browser prefers.
for al in "de-DE,de;q=0.9" "en-US,en;q=0.9"; do
  [[ "$("${CURL[@]}" -H "Accept-Language: ${al}" -o /dev/null -w '%{http_code}' "${S}/")" == 200 ]] ||
    fail "/ with Accept-Language ${al} is not 200"
done

# The GitHub data comes from the data directory, is valid JSON, and has its
# own short cache.
"${CURL[@]}" "${S}${DATA_PATH}" | python3 -I -c 'import json, sys; d = json.load(sys.stdin); sys.exit(d.get("schema") != 1)' ||
  fail "${DATA_PATH} is not schema-1 JSON"
"${CURL[@]}" -o /dev/null -D - "${S}${DATA_PATH}" | tr -d '\r' | grep -qixF "cache-control: ${DATA_CACHE}" ||
  fail "${DATA_PATH}: Cache-Control is not '${DATA_CACHE}'"
cmp -s <("${CURL[@]}" "${S}${DATA_PATH}") "${DATA_DIR}/github.json" ||
  fail "${DATA_PATH} is not served from ${DATA_DIR}"

# www → apex
loc="$("${CURL[@]}" -o /dev/null -w '%{http_code} %{redirect_url}' "https://www.${SITE_HOST}/about/")"
[[ "${loc}" == "308 ${S}/about/" ]] || fail "www redirect: got '${loc}'"

# Every entry of the redirect table: status, location, and the target works.
while IFS=$'\t' read -r from to code; do
  [[ -n "${from}" ]] || continue
  got="$("${CURL[@]}" -o /dev/null -w '%{http_code} %{redirect_url}' "${S}${from}")"
  [[ "${got}" == "${code} ${S}${to}" ]] || fail "redirect ${from}: got '${got}', expected '${code} ${S}${to}'"
  [[ "$(status_of "${S}${to}")" == 200 ]] || fail "redirect target ${to} is not 200"
done <"${STAGE}/redirects.tsv"

# Security headers, exact values, on a page, a 404 and the GitHub data.
for url in "${S}/" "${S}/does-not-exist-${STAMP}/" "${S}${DATA_PATH}"; do
  headers="$(security_headers "${url}" || true)"
  while IFS=$'\t' read -r name value; do
    [[ -n "${name}" ]] || continue
    want="$(printf '%s: %s' "${name,,}" "${value}")"
    grep -qxF "${want}" <<<"${headers}" || fail "${url}: header ${name} missing or different"
  done <"${STAGE}/expected-headers.tsv"
done

# Caching: hashed assets immutable, HTML revalidated.
asset="$("${CURL[@]}" "${S}/" | grep -o '/_astro/[^"]*\.css' | head -n 1 || true)"
if [[ -z "${asset}" ]]; then
  fail "no /_astro/*.css referenced on /"
else
  "${CURL[@]}" -o /dev/null -D - "${S}${asset}" | tr -d '\r' | grep -qi '^cache-control: public, max-age=31536000, immutable$' ||
    fail "${asset}: not cached as immutable"
fi
"${CURL[@]}" -o /dev/null -D - "${S}/" | tr -d '\r' | grep -qi '^cache-control: public, max-age=0, must-revalidate$' ||
  fail "/: HTML Cache-Control unexpected"

# Server parts: the timer runs; the sudo rule allows exactly the helper; the
# helper refuses bad arguments (exit 2, changes nothing).
systemctl is-enabled --quiet "${TIMER}" || fail "${TIMER} is not enabled"
systemctl is-active --quiet "${TIMER}" || fail "${TIMER} is not active"
if [[ ${PUBLISH_HELPER} -eq 1 ]]; then
  sudo -n -l -U "${PUBLISH_USER}" "${HELPER}" rollback >/dev/null 2>&1 ||
    fail "sudo does not allow ${PUBLISH_USER} to run ${HELPER} rollback"
  set +e
  "${HELPER}" bogus >/dev/null 2>&1
  helper_code=$?
  set -e
  [[ ${helper_code} -eq 2 ]] || fail "${HELPER} bogus: exit ${helper_code}, expected 2"
fi

# Neighbour site unchanged.
AURA_STATUS_AFTER="$(status_of "https://${AURA_HOST}/" || echo 000)"
security_headers "https://${AURA_HOST}/" >"${WORK}/aura.after" || true
[[ "${AURA_STATUS_AFTER}" == "${AURA_STATUS_BEFORE}" ]] ||
  fail "aura: HTTP ${AURA_STATUS_BEFORE} before, ${AURA_STATUS_AFTER} after"
diff -u "${WORK}/aura.before" "${WORK}/aura.after" >&2 || fail "aura: security headers differ from the baseline"

if [[ ${FAILURES} -gt 0 ]]; then
  echo "${FAILURES} smoke test(s) failed." >&2
  exit 1 # → on_exit → revert
fi

DONE=1
trap - EXIT
rm -rf "${WORK}"
log "live: ${SITE_DIR}/current -> releases/${ID}"
log "previous: ${OLD_CURRENT:-none}; Caddyfile backup: ${BACKUP}"
echo "Revert this go-live later (restores the site, the Caddyfile and every installed file):"
echo "  sudo bash ${SYS_BACKUP}/revert.sh"
