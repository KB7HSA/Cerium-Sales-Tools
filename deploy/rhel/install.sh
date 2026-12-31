#!/usr/bin/env bash
# Full RHEL 10 host-native installer.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"
[[ "${EUID}" -eq 0 ]] || { echo "Run as root: sudo bash $0" >&2; exit 1; }

bash "$ROOT_DIR/deploy/rhel/install-prerequisites.sh"
read -rp "Set up local SQL Server in Docker? [Y/n] " setup_db
setup_db="${setup_db:-Y}"
if [[ "$setup_db" =~ ^[Yy]$ ]]; then
  bash "$ROOT_DIR/deploy/rhel/setup-database-docker.sh"
fi

if [[ ! -f "$ROOT_DIR/backend/.env" ]]; then
  cp "$ROOT_DIR/deploy/ubuntu/env.production.example" "$ROOT_DIR/backend/.env"
  chmod 600 "$ROOT_DIR/backend/.env"
  echo "Created backend/.env. Configure it, including database credentials and Azure AD settings."
  read -rp "Press Enter after configuring backend/.env..."
fi

bash "$ROOT_DIR/deploy/rhel/build-and-deploy.sh"
echo "Installation finished. See deploy/rhel/README.md for TLS, SELinux, and Azure AD setup."
