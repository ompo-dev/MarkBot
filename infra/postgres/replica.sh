#!/bin/sh
set -eu
mkdir -p "$PGDATA"
chown postgres:postgres "$PGDATA"
chmod 700 "$PGDATA"
export PGPASSFILE=/tmp/markbot-replication.pgpass
umask 077
test -n "${MARKBOT_REPLICATION_DB_PASSWORD:-}"
printf 'postgres:5432:*:markbot_replication:%s\n' "$MARKBOT_REPLICATION_DB_PASSWORD" > "$PGPASSFILE"
chown postgres:postgres "$PGPASSFILE"
if [ ! -s "$PGDATA/PG_VERSION" ]; then
  until pg_isready -h postgres -U markbot; do sleep 2; done
  gosu postgres pg_basebackup -h postgres -U markbot_replication -D "$PGDATA" -Fp -Xs -R -c fast --no-password
fi
test -f "$PGDATA/standby.signal"
exec docker-entrypoint.sh postgres -c hot_standby=on -c default_transaction_read_only=on -c "primary_conninfo=host=postgres port=5432 user=markbot_replication passfile=$PGPASSFILE application_name=markbot-read"
