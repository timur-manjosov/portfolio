#!/usr/bin/env bash
# goldbug-publish: content updates without a sudo password (R7 §9.2).
#
# Installed by deploy/apply-on-server.sh as /usr/local/sbin/goldbug-publish
# (root:root 755) with /etc/sudoers.d/goldbug-publish allowing the SSH user
# exactly this:
#
#   sudo -n /usr/local/sbin/goldbug-publish apply <release-id>  < site.tar.gz
#   sudo -n /usr/local/sbin/goldbug-publish rollback
#
# It trusts nothing it is given:
#   - fixed PATH and umask, a clean environment (sudo's env_reset), no options
#   - exactly these two commands; the id must match the release-id format
#   - the archive comes on stdin, at most MAX_ARCHIVE bytes, into a directory
#     only root can read; it may contain only regular files and directories
#     (no symlinks, hard links or devices), plain relative paths without "..",
#     at most MAX_ENTRIES entries and MAX_UNPACKED bytes unpacked
#   - the web root is read from the generated block of /etc/caddy/Caddyfile
#     (by publish-on-server.sh); the Caddyfile is never written, Caddy never
#     reloaded
#   - the switch, the HTTP checks and the switch back on a failure are the
#     ones of deploy/publish-on-server.sh, installed root-owned next to the
#     expected headers in /usr/local/lib/goldbug/ (not the SSH user's copy)
#
# Residual risk (docs/DEPLOY.md): whoever holds the SSH user's key can put any
# static content live without a password, as they could stage it before. They
# cannot write outside <web root>/releases/, change the Caddyfile or the
# headers, or run code as root through this helper.
set -euo pipefail
umask 077
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
export LC_ALL=C

LIB=/usr/local/lib/goldbug
WORKBASE=/var/lib/goldbug-publish
KEEP=5
MAX_ARCHIVE=$((200 * 1024 * 1024))
MAX_UNPACKED=$((1024 * 1024 * 1024))
MAX_ENTRIES=20000
ID_RE='^[0-9]{8}T[0-9]{6}Z-[0-9a-f]{7,40}$'

die() { printf 'goldbug-publish: %s\n' "$*" >&2; exit 1; }
usage() { printf 'usage: goldbug-publish apply <release-id> < site.tar.gz | goldbug-publish rollback\n' >&2; exit 2; }

[[ ${EUID} -eq 0 ]] || die "run through sudo"
[[ $# -ge 1 ]] || usage
case "$1" in
  apply) [[ $# -eq 2 && "$2" =~ ${ID_RE} ]] || usage ;;
  rollback) [[ $# -eq 1 ]] || usage ;;
  *) usage ;;
esac
for f in publish-on-server.sh expected-headers.tsv; do
  [[ -f "${LIB}/${f}" && ! -L "${LIB}/${f}" ]] || die "${LIB}/${f} missing (installed by apply-on-server.sh)"
  [[ "$(stat -c '%u' "${LIB}/${f}")" == 0 ]] || die "${LIB}/${f} is not owned by root"
done

mkdir -p "${WORKBASE}"
chmod 700 "${WORKBASE}"
[[ -d "${WORKBASE}" && ! -L "${WORKBASE}" && "$(stat -c '%u' "${WORKBASE}")" == 0 ]] || die "${WORKBASE} is not a root directory"
exec 8>"${WORKBASE}/.lock"
flock -n 8 || die "another publish is running"

# A fresh, root-only directory named like the release: publish-on-server.sh
# takes the id from its directory name.
NAME="${2:-rollback}"
STAGE="${WORKBASE}/${NAME}"
rm -rf -- "${STAGE}"
mkdir -m 700 "${STAGE}"
trap 'rm -rf -- "${STAGE}"' EXIT
install -o root -g root -m 600 "${LIB}/publish-on-server.sh" "${STAGE}/publish-on-server.sh"
install -o root -g root -m 600 "${LIB}/expected-headers.tsv" "${STAGE}/expected-headers.tsv"

if [[ "$1" == rollback ]]; then
  bash "${STAGE}/publish-on-server.sh" --rollback --keep "${KEEP}"
  exit $?
fi

# --- apply: the archive from stdin -------------------------------------------------
head -c $((MAX_ARCHIVE + 1)) >"${STAGE}/site.tar.gz"
size="$(stat -c '%s' "${STAGE}/site.tar.gz")"
[[ ${size} -gt 0 ]] || die "no archive on stdin"
[[ ${size} -le ${MAX_ARCHIVE} ]] || die "archive larger than ${MAX_ARCHIVE} bytes"

# Verbose listing: type in column 1 of the mode, size in column 3, name last.
# GNU tar prints names with escapes for unusual characters; such names fail
# the name check below, which is what we want. The listing goes to a file and
# stops after MAX_ENTRIES + 1 lines, and tar gets a time limit, so a
# compressed archive of millions of tiny entries cannot exhaust memory or hang.
set +o pipefail
timeout 300 tar --quoting-style=escape -tvzf "${STAGE}/site.tar.gz" 2>/dev/null |
  head -n $((MAX_ENTRIES + 1)) >"${STAGE}/listing"
statuses=("${PIPESTATUS[@]}")
set -o pipefail
entries="$(wc -l <"${STAGE}/listing")"
[[ ${entries} -le ${MAX_ENTRIES} ]] || die "more than ${MAX_ENTRIES} entries"
[[ ${statuses[0]} -eq 0 && ${entries} -gt 0 ]] || die "not a readable gzip tar archive"
total=0
while IFS= read -r line; do
  type="${line:0:1}"
  [[ "${type}" == "-" || "${type}" == "d" ]] || die "archive entry that is not a file or directory: ${line}"
  read -r _mode _owner bytes _date _time name extra <<<"${line}"
  [[ -z "${extra:-}" ]] || die "archive entry with a space or link target: ${line}"
  [[ "${bytes}" =~ ^[0-9]{1,12}$ ]] || die "unreadable archive entry: ${line}"
  total=$((total + 10#${bytes}))
  [[ ${total} -le ${MAX_UNPACKED} ]] || die "more than ${MAX_UNPACKED} bytes unpacked"
  [[ "${name}" =~ ^\./([A-Za-z0-9._~@+-]+/?)*$ ]] || die "unexpected path in the archive: ${name}"
  [[ "/${name}/" != */../* ]] || die "path with .. in the archive: ${name}"
done <"${STAGE}/listing"
rm -f -- "${STAGE}/listing"

: >"${STAGE}/check-urls.txt"
(cd "${STAGE}" && sha256sum site.tar.gz expected-headers.tsv check-urls.txt publish-on-server.sh >PUBLISH.SHA256SUMS)
bash "${STAGE}/publish-on-server.sh" --apply --keep "${KEEP}"
