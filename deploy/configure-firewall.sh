#!/usr/bin/env bash
# Allow application traffic through UFW or firewalld.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck disable=SC1091
source "${SCRIPT_DIR}/lib/common.sh"

configure_firewalld() {
  local http_port="$1" https_port="$2"
  command -v firewall-cmd >/dev/null 2>&1 || die "firewalld is not installed"
  firewall-cmd --state >/dev/null || die "firewalld is not running; start it and verify SSH access before configuring application ports"
  firewall-cmd --permanent --add-port="${http_port}/tcp"
  if [[ -n "${https_port}" ]]; then
    firewall-cmd --permanent --add-port="${https_port}/tcp"
  fi
  firewall-cmd --reload
  firewall-cmd --list-ports
  warn "Docker-published ports can bypass host firewall rules; also restrict access at the network perimeter."
}

configure_ufw() {
  local http_port="$1" https_port="$2"
  command -v ufw >/dev/null 2>&1 || die "ufw is not installed"
  ufw allow OpenSSH
  ufw allow "${http_port}/tcp"
  if [[ -n "${https_port}" ]]; then
    ufw allow "${https_port}/tcp"
    log "Firewall configured — ports ${http_port}/tcp and ${https_port}/tcp are open"
  else
    log "Firewall configured — port ${http_port}/tcp is open"
  fi
  ufw --force enable
  ufw status
}

main() {
  local port="${HTTP_PORT:-80}" https_port="${HTTPS_PORT:-}" os_id=""
  [[ "${EUID:-$(id -u)}" -eq 0 ]] || die "Run as root: sudo ./deploy/configure-firewall.sh"
  if [[ -f "${PROJECT_ROOT}/.env" ]]; then
    port="$(read_env_value "${PROJECT_ROOT}/.env" HTTP_PORT 2>/dev/null || printf '%s' "${port}")"
    https_port="$(read_env_value "${PROJECT_ROOT}/.env" HTTPS_PORT 2>/dev/null || printf '%s' "${https_port}")"
  fi
  if [[ "${https_port}" == "0" ]]; then
    https_port=""
  elif [[ -z "${https_port}" && -f "${PROJECT_ROOT}/deploy/ssl/server.crt" ]]; then
    https_port="443"
  fi
  if [[ -r /etc/os-release ]]; then
    # shellcheck disable=SC1091
    source /etc/os-release
    os_id="${ID:-}"
  fi
  if [[ "${os_id}" == "rhel" ]]; then
    configure_firewalld "${port}" "${https_port}"
  else
    configure_ufw "${port}" "${https_port}"
  fi
  log "Firewall configured"
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  main "$@"
fi
