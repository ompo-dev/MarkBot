#!/bin/sh
set -eu
mkdir -p "$PGDATA"
chown postgres:postgres "$PGDATA"
chmod 700 "$PGDATA"
export PGPASSFILE=/tmp/markbot-replication.pgpass
umask 077
printf 'postgres:5432:*:markbot:%s\n' "$POSTGRES_PASSWORD" > "$PGPASSFILE"
chown postgres:postgres "$PGPASSFILE"
if [ ! -s "$PGDATA/PG_VERSION" ]; then
  until pg_isready -h postgres -U markbot; do sleep 2; done
  gosu postgres pg_basebackup -h postgres -U markbot -D "$PGDATA" -Fp -Xs -R --no-password
fi
test -f "$PGDATA/standby.signal"
exec docker-entrypoint.sh postgres -c hot_standby=on -c default_transaction_read_only=on
