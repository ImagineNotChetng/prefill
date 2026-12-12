#!/bin/sh
# Run once on the server: writes .env with fresh secrets (kept if it exists), then creates the
# bugsink and umami logins and databases in the shared Postgres. Safe to run again.
set -eu
cd "$(dirname "$0")/.."
umask 077
pg="${POSTGRES_CONTAINER:-prefill-code-prod-postgres-1}"
admin="${POSTGRES_ADMIN:-prefill}"

[ -f .env ] || : > .env
add() { grep -q "^$1=" .env || printf '%s=%s\n' "$1" "$2" >> .env; }
add BUGSINK_SECRET_KEY "$(openssl rand -hex 48)"
add BUGSINK_DB_PASSWORD "$(openssl rand -hex 24)"
add UMAMI_APP_SECRET "$(openssl rand -hex 32)"
add UMAMI_DB_PASSWORD "$(openssl rand -hex 24)"
value() { sed -n "s/^$1=//p" .env | tail -1; }

database() { # name password
  # psql reads the statements from stdin, so no password shows up in the process list.
  docker exec -i "$pg" psql -v ON_ERROR_STOP=1 -q -U "$admin" -d postgres <<SQL
SELECT 'CREATE ROLE $1 LOGIN' WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '$1') \gexec
ALTER ROLE $1 LOGIN PASSWORD '$2';
SELECT 'CREATE DATABASE $1 OWNER $1' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = '$1') \gexec
ALTER DATABASE $1 OWNER TO $1;
REVOKE CONNECT ON DATABASE $1 FROM PUBLIC;
SQL
  echo "database $1 is ready"
}
database bugsink "$(value BUGSINK_DB_PASSWORD)"
database umami "$(value UMAMI_DB_PASSWORD)"
