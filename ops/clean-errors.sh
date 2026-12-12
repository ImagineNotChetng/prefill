#!/bin/sh
# Daily: deletes error reports older than 90 days from Bugsink.
set -eu
cd "$(dirname "$0")/.."
days="${ERRORS_KEEP_DAYS:-90}"
docker compose --env-file .env -f compose.prod.yml exec -T bugsink bugsink-manage delete_old_events --days "$days"
echo "$(date -u +%FT%TZ) removed error reports older than $days days"
