#!/usr/bin/env bash
# Start a local SQL Server container and apply the database scripts.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
CONTAINER_NAME="${CONTAINER_NAME:-cerium-mssql}"
HOST_PORT="${HOST_PORT:-1433}"
SQL_IMAGE="mcr.microsoft.com/mssql/server@sha256:e07b9699a2b749969f19d86563ceeea22bd3a69f7f1db85a8d1ac4bdaf0c6f56"

[[ "$(uname -m)" == "x86_64" ]] || { echo "The SQL Server container requires an x86_64 host." >&2; exit 1; }
command -v docker >/dev/null 2>&1 || { echo "Docker is required." >&2; exit 1; }
if [[ -z "${SA_PASSWORD:-}" ]]; then
  read -rsp "Enter SQL Server SA password: " SA_PASSWORD
  echo
fi
[[ ${#SA_PASSWORD} -ge 8 ]] || { echo "SQL Server requires a password of at least 8 characters." >&2; exit 1; }

docker pull "$SQL_IMAGE"
if docker container inspect "$CONTAINER_NAME" >/dev/null 2>&1; then
  label="$(docker inspect --format '{{ index .Config.Labels "cerium-sales-tools.sqlserver" }}' "$CONTAINER_NAME")"
  [[ "$label" == "true" ]] || { echo "Existing container $CONTAINER_NAME is not managed by this installer." >&2; exit 1; }
  docker start "$CONTAINER_NAME" >/dev/null
else
  docker run -d \
    --name "$CONTAINER_NAME" \
    --label cerium-sales-tools.sqlserver=true \
    --restart unless-stopped \
    -e ACCEPT_EULA=Y \
    -e "MSSQL_SA_PASSWORD=${SA_PASSWORD}" \
    -p "127.0.0.1:${HOST_PORT}:1433" \
    -v cerium-mssql-data:/var/opt/mssql \
    "$SQL_IMAGE"
fi

sqlcmd() {
  docker exec -i -e "SQLCMDPASSWORD=${SA_PASSWORD}" "$CONTAINER_NAME" \
    /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -C -b "$@"
}

for attempt in $(seq 1 60); do
  if sqlcmd -Q 'SELECT 1' </dev/null >/dev/null 2>&1; then
    break
  fi
  if [[ "$attempt" -eq 60 ]]; then
    echo "SQL Server did not become ready; verify the container and SA password." >&2
    exit 1
  fi
  sleep 2
done

database_exists="$(sqlcmd -d master -h -1 -W -Q "SET NOCOUNT ON; SELECT COUNT(*) FROM sys.databases WHERE name = N'CeriumSalesTools';" </dev/null | tr -d '[:space:]')"
case "$database_exists" in
  0) ;;
  1) echo "CeriumSalesTools already exists; refusing to reapply initialization scripts to existing data." >&2; exit 1 ;;
  *) echo "Could not determine whether CeriumSalesTools already exists." >&2; exit 1 ;;
esac

apply_sql() {
  local file="$1"
  shift
  echo "Applying $(basename "$file")"
  sqlcmd "$@" -i /dev/stdin < "$file"
}

apply_sql "$ROOT_DIR/db/mssql-schema.sql"
apply_sql "$ROOT_DIR/db/mssql-triggers.sql" -d CeriumSalesTools
shopt -s nullglob
for file in "$ROOT_DIR"/db/migrations/*.sql; do
  apply_sql "$file" -d CeriumSalesTools
done
shopt -u nullglob

echo "Database initialized. Configure backend/.env with the database credentials and a trusted SQL Server certificate."
