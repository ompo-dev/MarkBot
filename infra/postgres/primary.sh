#!/bin/sh
set -eu
# Existing clusters and first boot use identical replication auth.
line='host replication markbot all scram-sha-256'
if [ -s "$PGDATA/PG_VERSION" ]; then
  grep -qxF "$line" "$PGDATA/pg_hba.conf" || printf '\n%s\n' "$line" >> "$PGDATA/pg_hba.conf"
else
  printf '#!/bin/sh\nprintf "\\n%%s\\n" "%s" >> "$PGDATA/pg_hba.conf"\n' "$line" > /docker-entrypoint-initdb.d/05-markbot-replication.sh
  chmod +x /docker-entrypoint-initdb.d/05-markbot-replication.sh
fi
exec docker-entrypoint.sh postgres -c wal_level=replica -c max_wal_senders=5 -c wal_keep_size=256MB
