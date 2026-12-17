#!/bin/sh
# Nightly backup: Postgres dump, document volume, and the Bigcapital MySQL dump
# when that service is running. Run from a checkout on the host:
#   docker/backup.sh ./backups
set -eu
root="$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)"
cd "$root"
out="${1:-$root/backups}"
mkdir -p "$out"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"

docker compose --env-file .env -f docker/compose.yml exec -T postgres \
  pg_dump -U tallyhand -d tallyhand > "$out/tallyhand-$stamp.sql"

docker run --rm \
  -v tallyhand_documents:/data:ro \
  -v "$out":/backup \
  alpine:3.22 \
  tar czf "/backup/documents-$stamp.tar.gz" -C /data .

if docker compose --env-file .env --env-file docker/bigcapital.env \
  -f docker/compose.yml -f docker/compose.bigcapital.yml \
  ps --services --status running 2>/dev/null | grep -qx bigcapital-mysql
then
  docker compose --env-file .env --env-file docker/bigcapital.env \
    -f docker/compose.yml -f docker/compose.bigcapital.yml \
    exec -T bigcapital-mysql \
    sh -c 'mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" --all-databases' \
    > "$out/bigcapital-$stamp.sql"
fi

echo "Wrote backups in $out"
