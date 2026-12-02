#!/bin/sh
# Container start-up for Fly.io (and local Docker).
#
# 1. Create the folders on the data volume.
# 2. Back up the database, then apply pending Prisma migrations.
#    This must happen here and not in fly.toml's release_command: release
#    machines do not mount the volume, so migrations run there never reached
#    the real database.
# 3. Start the API. If migrations fail the API still starts (the site keeps
#    working) and /api/health reports "migrations": "failed".
set -u

DATA_DIR="${DATA_DIR:-/data}"
PRISMA="./node_modules/.bin/prisma"
mkdir -p "${UPLOAD_DIR:-$DATA_DIR/uploads}/projects" "${BACKUP_DIR:-$DATA_DIR/backups}"

MIGRATIONS_STATUS="skipped"

if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
  echo "[entrypoint] Backing up the database before migrations"
  node dist/scripts/backup.js pre-migrate || echo "[entrypoint] Backup failed, continuing"

  echo "[entrypoint] Applying migrations"
  if OUTPUT=$("$PRISMA" migrate deploy 2>&1); then
    echo "$OUTPUT"
    MIGRATIONS_STATUS="ok"
  else
    echo "$OUTPUT"
    MIGRATIONS_STATUS="failed"

    # P3005: the database has tables but no migration history (it was created
    # with `prisma db push`). Adopt it only if its schema is exactly what the
    # first migration creates; otherwise leave it for a person to check.
    if echo "$OUTPUT" | grep -q "P3005"; then
      FIRST=$(ls prisma/migrations | grep -v migration_lock | sort | head -n 1)
      BASELINE=/tmp/prisma-baseline
      rm -rf "$BASELINE" && mkdir -p "$BASELINE/migrations"
      cp -r "prisma/migrations/$FIRST" "$BASELINE/migrations/"
      cp prisma/migrations/migration_lock.toml "$BASELINE/migrations/"
      echo "[entrypoint] Comparing the database with migration $FIRST"
      if "$PRISMA" migrate diff --from-url "$DATABASE_URL" --to-migrations "$BASELINE/migrations" \
        --shadow-database-url "file:$BASELINE/shadow.db" --exit-code > /dev/null 2>&1; then
        echo "[entrypoint] Schema matches: marking $FIRST as applied"
        if "$PRISMA" migrate resolve --applied "$FIRST" && "$PRISMA" migrate deploy; then
          MIGRATIONS_STATUS="baselined"
        fi
      else
        echo "[entrypoint] The database schema differs from $FIRST. Not changing anything."
        echo "[entrypoint] See docs/DEPLOYMENT.md, section 'Migrations failed'."
      fi
      rm -rf "$BASELINE"
    fi
  fi
  echo "[entrypoint] Migrations: $MIGRATIONS_STATUS"
fi

export MIGRATIONS_STATUS
exec node dist/server.js
