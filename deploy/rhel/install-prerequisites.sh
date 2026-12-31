#!/usr/bin/env bash
# Install native deployment prerequisites on RHEL 10.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
[[ "${EUID}" -eq 0 ]] || { echo "Run as root: sudo bash $0" >&2; exit 1; }
[[ -r /etc/os-release ]] || { echo "Cannot identify this operating system." >&2; exit 1; }
# shellcheck disable=SC1091
source /etc/os-release
case "${ID:-}:${VERSION_ID:-}" in
  rhel:10|rhel:10.*) ;;
  *) echo "This installer requires RHEL 10." >&2; exit 1 ;;
esac

dnf install -y ca-certificates curl git nodejs npm nginx firewalld policycoreutils libselinux-utils

if ! /usr/bin/node -e 'const [major, minor] = process.versions.node.split(".").map(Number); process.exit(major >= 24 || (major === 22 && minor >= 12) || (major === 20 && minor >= 19) ? 0 : 1)' ; then
  echo "The installed /usr/bin/node does not meet Angular 21's Node.js requirements." >&2
  exit 1
fi

bash "$ROOT_DIR/deploy/install-docker.sh"

echo "Prerequisites installed."
/usr/bin/node --version
npm --version
docker --version
nginx -v
