#!/usr/bin/env bash
# Offline tests; all Docker and firewall calls are mocked.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
# shellcheck disable=SC1091
source "$ROOT_DIR/deploy/configure-firewall.sh"

calls=()
firewall-cmd() {
  calls+=("$*")
  [[ "${FIREWALL_DOWN:-0}" != 1 || "$1" != "--state" ]]
}
ufw() { calls+=("$*"); }

configure_firewalld 8080 8443 >/dev/null
[[ " ${calls[*]} " == *" --add-port=8080/tcp "* ]]
[[ " ${calls[*]} " == *" --add-port=8443/tcp "* ]]
[[ " ${calls[*]} " == *" --reload "* ]]

calls=()
configure_firewalld 80 "" >/dev/null
[[ " ${calls[*]} " != *" --add-port=443/tcp "* ]]
if (FIREWALL_DOWN=1; configure_firewalld 80 "" >/dev/null 2>&1); then
  echo "A stopped firewalld must fail." >&2
  exit 1
fi

calls=()
configure_ufw 8080 8443 >/dev/null
[[ " ${calls[*]} " == *" allow OpenSSH "* ]]
[[ " ${calls[*]} " == *" allow 8080/tcp "* ]]
[[ " ${calls[*]} " == *" allow 8443/tcp "* ]]
calls=()
configure_ufw 80 "" >/dev/null
[[ " ${calls[*]} " != *" allow 443/tcp "* ]]

test_dir="$(mktemp -d)"
trap 'rm -f -- "$test_dir/log" "$test_dir/output"; rmdir -- "$test_dir"' EXIT
export TEST_LOG="$test_dir/log"
export SA_PASSWORD='Test-password-123'

uname() {
  if [[ "$1" == "-m" ]]; then printf '%s\n' x86_64; else command uname "$@"; fi
}
docker() {
  case "$1" in
    pull) return 0 ;;
    container) [[ "${MOCK_CONTAINER_EXISTS:-0}" == 1 ]] ;;
    inspect) printf '%s\n' "${MOCK_LABEL:-true}" ;;
    start|run) printf '%s\n' "$1" >> "$TEST_LOG" ;;
    exec)
      case "$*" in
        *sys.databases*) printf '%s\n' "${MOCK_DATABASE_EXISTS:-0}" ;;
        *"SELECT 1"*) return 0 ;;
        *)
          cat >/dev/null
          printf '%s\n' apply >> "$TEST_LOG"
          [[ "${MOCK_APPLY_FAIL:-0}" != 1 ]]
          ;;
      esac
      ;;
    *) echo "Unexpected mock Docker command." >&2; return 1 ;;
  esac
}
export -f uname docker

run_sql_setup() {
  bash -c 'declare -F docker >/dev/null && declare -F uname >/dev/null || exit 99; source "$1"' \
    bash "$ROOT_DIR/deploy/rhel/setup-database-docker.sh"
}

: > "$TEST_LOG"
MOCK_CONTAINER_EXISTS=1 MOCK_DATABASE_EXISTS=1
export MOCK_CONTAINER_EXISTS MOCK_DATABASE_EXISTS
if run_sql_setup >"$test_dir/output" 2>&1; then
  echo "An existing database must not be reinitialized." >&2
  exit 1
fi
grep -q 'refusing to reapply' "$test_dir/output"
if grep -q '^apply$' "$TEST_LOG"; then
  echo "Existing database scripts were unexpectedly applied." >&2
  exit 1
fi

: > "$TEST_LOG"
export MOCK_LABEL=unrelated
if run_sql_setup >"$test_dir/output" 2>&1; then
  echo "An unrelated container must not be used." >&2
  exit 1
fi
grep -q 'not managed by this installer' "$test_dir/output"
if grep -q '^start$' "$TEST_LOG"; then
  echo "An unrelated container was unexpectedly started." >&2
  exit 1
fi
unset MOCK_LABEL

: > "$TEST_LOG"
MOCK_CONTAINER_EXISTS=0 MOCK_DATABASE_EXISTS=0
run_sql_setup >"$test_dir/output" 2>&1
expected="$(find "$ROOT_DIR/db/migrations" -maxdepth 1 -name '*.sql' | wc -l)"
actual="$(grep -c '^apply$' "$TEST_LOG")"
[[ "$actual" -eq "$((expected + 2))" ]]
grep -q '^run$' "$TEST_LOG"

: > "$TEST_LOG"
export MOCK_APPLY_FAIL=1
if run_sql_setup >"$test_dir/output" 2>&1; then
  echo "A failed SQL script must fail initialization." >&2
  exit 1
fi

echo "RHEL deployment mock tests passed."
