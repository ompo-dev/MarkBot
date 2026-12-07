#!/bin/sh
set -eu
# A replication-only identity cannot open an ordinary database connection.
# Keep the reject ahead of the default host rules.
if [ -s "$PGDATA/PG_VERSION" ]; then
  sed -i '/^host replication markbot all scram-sha-256$/d; /^host replication markbot_replication all scram-sha-256$/d; /^host all markbot_replication all reject$/d' "$PGDATA/pg_hba.conf"
  sed -i '1i\host replication markbot_replication all scram-sha-256\nhost all markbot_replication all reject' "$PGDATA/pg_hba.conf"
  chown postgres:postgres "$PGDATA/pg_hba.conf"
else
  cat > /docker-entrypoint-initdb.d/05-markbot-replication.sh <<'EOF'
#!/bin/sh
sed -i '1i\host replication markbot_replication all scram-sha-256\nhost all markbot_replication all reject' "$PGDATA/pg_hba.conf"
EOF
  chmod +x /docker-entrypoint-initdb.d/05-markbot-replication.sh
fi
exec docker-entrypoint.sh postgres -c wal_level=replica -c max_wal_senders=5 -c wal_keep_size=256MB
