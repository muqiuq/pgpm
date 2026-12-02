#!/usr/bin/env bash
# Reset a user's password on the local stack of ./start.sh (deploy/reset-password.sh is the production one): `pgpm users
# reset-password` in the app's container. A temporary password is shown once (changed at the next sign-in); the user's
# sessions end and a lockout is lifted.
#
#   ./reset-password.sh                  the user admin
#   ./reset-password.sh <username>
#   echo "$PASSWORD" | ./reset-password.sh <username> --password-stdin
#                                        a password of your choice (10–256 characters), not temporary
#   ./reset-password.sh <username> --unlock-only
#                                        only lift a lockout (5 failed sign-ins), keep the password
#   ENGINE=docker NAME=pgpm ./reset-password.sh …
#                                        the same overrides as start.sh
set -euo pipefail
cd "$(dirname "$0")"

ENGINE="${ENGINE:-podman}"
NAME="${NAME:-pgpm}"

die() { echo "reset-password.sh: $*" >&2; exit 1; }

case "${1:-}" in
  -h|--help) awk 'NR>1 && /^#/ {sub(/^# ?/, ""); print; next} NR>1 {exit}' "$0"; exit 0 ;;
esac
user="admin"
if [[ $# -gt 0 && "$1" != -* ]]; then user="$1"; shift; fi

[[ -n "$("$ENGINE" ps -q --filter "name=^${NAME}$" 2>/dev/null)" ]] || die "${NAME} is not running: ./start.sh first."

if [[ "${1:-}" == "--unlock-only" ]]; then
  [[ $# -eq 1 ]] || die "--unlock-only takes no other options"
  exec "$ENGINE" exec "$NAME" pgpm users unlock "$user"
fi
# -i: --password-stdin reads the password from this script's standard input.
exec "$ENGINE" exec -i "$NAME" pgpm users reset-password "$user" "$@"
