#!/bin/sh
# Restore one backup made by docker/backup.sh.
#   docker/restore.sh postgres backups/tallyhand-STAMP.sql
#   docker/restore.sh documents backups/documents-STAMP.tar.gz
#   docker/restore.sh bigcapital backups/bigcapital-STAMP.sql
set -eu
kind="${1:?usage: docker/restore.sh postgres|documents|bigcapital FILE}"
file="${2:?usage: docker/restore.sh postgres|documents|bigcapital FILE}"
root="$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)"
cd "$root"
case "$kind" in
  postgres)
    docker compose --env-file .env -f docker/compose.yml exec -T postgres \
      psql -U tallyhand -d tallyhand < "$file"
    ;;
  documents)
    docker run --rm \
      -v tallyhand_documents:/data \
      -v "$root":/src:ro \
      alpine:3.22 \
      tar xzf "/src/${file#./}" -C /data
    ;;
  bigcapital)
    docker compose --env-file .env --env-file docker/bigcapital.env \
      -f docker/compose.yml -f docker/compose.bigcapital.yml \
      exec -T bigcapital-mysql \
      sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD"' < "$file"
    ;;
  *)
    echo "Unknown backup kind: $kind" >&2
    exit 1
    ;;
esac
