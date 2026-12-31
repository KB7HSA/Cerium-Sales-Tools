#!/usr/bin/env bash
# Build the application and install dedicated systemd services on RHEL 10.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
APP_DIR="${APP_DIR:-$ROOT_DIR}"
APP_USER="${APP_USER:-${SUDO_USER:-$USER}}"
WEB_ROOT="/var/www/html/cerium-sales-tools"

[[ "${EUID}" -eq 0 ]] || { echo "Run as root: sudo bash $0" >&2; exit 1; }
[[ -r /etc/os-release ]] || { echo "Cannot identify this operating system." >&2; exit 1; }
# shellcheck disable=SC1091
source /etc/os-release
case "${ID:-}:${VERSION_ID:-}" in
  rhel:10|rhel:10.*) ;;
  *) echo "This installer requires RHEL 10." >&2; exit 1 ;;
esac
[[ -f "$APP_DIR/backend/.env" ]] || { echo "Configure $APP_DIR/backend/.env before deploying." >&2; exit 1; }
if systemctl is-active --quiet nginx || systemctl is-enabled --quiet nginx; then
  echo "The existing nginx service is running or enabled. Stop and disable it explicitly, or configure an existing reverse proxy instead." >&2
  exit 1
fi
if [[ ! "$APP_DIR" =~ ^/[a-zA-Z0-9_./-]+$ ]]; then
  echo "APP_DIR contains characters unsupported by the systemd template." >&2
  exit 1
fi
if [[ ! "$APP_USER" =~ ^[a-zA-Z_][a-zA-Z0-9_.-]*[$]?$ ]]; then
  echo "Invalid APP_USER." >&2
  exit 1
fi

echo "Installing npm dependencies and building as $APP_USER"
sudo -u "$APP_USER" npm --prefix "$APP_DIR" ci
sudo -u "$APP_USER" npm --prefix "$APP_DIR/backend" ci
sudo -u "$APP_USER" npm --prefix "$APP_DIR" run build
sudo -u "$APP_USER" npm --prefix "$APP_DIR/backend" run build

[[ -f "$APP_DIR/dist/ng-tailadmin/browser/index.html" ]] || { echo "Frontend build output not found." >&2; exit 1; }
install -d -m 0755 "$WEB_ROOT"
cp -R "$APP_DIR/dist/ng-tailadmin/browser/." "$WEB_ROOT/"

command -v selinuxenabled >/dev/null 2>&1 || { echo "selinuxenabled is required; install the RHEL prerequisites." >&2; exit 1; }
if selinuxenabled; then
  restorecon -RF "$WEB_ROOT"
  setsebool -P httpd_can_network_connect on
fi

install -m 0644 "$APP_DIR/deploy/ubuntu/cerium-backend.service" /etc/systemd/system/cerium-backend.service
sed -i "s|__APP_DIR__|${APP_DIR}|g; s|__APP_USER__|${APP_USER}|g" /etc/systemd/system/cerium-backend.service
install -m 0644 "$APP_DIR/deploy/rhel/cerium-nginx.conf" /etc/nginx/cerium-nginx.conf
install -m 0644 "$APP_DIR/deploy/rhel/cerium-nginx.service" /etc/systemd/system/cerium-nginx.service
/usr/sbin/nginx -t -c /etc/nginx/cerium-nginx.conf
systemctl daemon-reload
systemctl enable cerium-backend cerium-nginx
systemctl restart cerium-backend
systemctl restart cerium-nginx
echo "Deployment complete. Configure trusted HTTPS before exposing the application."
