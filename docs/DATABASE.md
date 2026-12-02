# Database

SQLite through Prisma 5.22. Schema: [`gemini-backend/prisma/schema.prisma`](../gemini-backend/prisma/schema.prisma).

| Environment | File | Journal mode |
|---|---|---|
| Production (Fly.io) | `DATABASE_URL` secret, on the `/data` volume | WAL |
| Local | `gemini-backend/prisma/dev.db` (`DATABASE_URL="file:./dev.db"`, relative to `prisma/`) | DELETE |

## Models

| Model (table) | Holds | Notes |
|---|---|---|
| `User` (`users`) | Admin accounts | `role`: `ADMIN` or `EDITOR`. Password hashed with bcrypt. |
| `Project` (`projects`) | Portfolio | `tags`, `results` are JSON strings; `longDescription` is JSON content blocks (or legacy HTML). `published`, `featured`, `order` drive the site. |
| `ProjectImage` (`project_images`) | Gallery images | `onDelete: Cascade` with the project. First image (lowest `order`) is the cover. |
| `Service` (`services`) | Service cards | `features` JSON string; `icon` also decides the `/servicios` anchor. |
| `Contact` (`contacts`) | Contact form messages | Status workflow below. |
| `QuoteRequest` (`quote_requests`) | `/cotizar` questionnaire | List answers stored as JSON strings; `quotedAmount` Decimal. |
| `ChatConversation` (`chat_conversations`) | One per chat session | `sessionId` unique (random id from the browser). Lead fields: `leadScore`, `leadSummary`, `interests`, `visitorPhone`, `visitorCompany`, `notifiedStatus`, `analyzedAt`, `lastMessageAt`. |
| `ChatMessage` (`chat_messages`) | Messages | `role` `user` / `assistant`; assistant rows record `model`, `latencyMs`, `tokensIn`, `tokensOut`. Cascade with the conversation. |
| `Testimonial`, `Setting` | Not used yet | |

Indexes (migration `20261201000000_indexes_and_ai_leads`) cover how the data is
read: published projects by `featured, order`; images by `projectId, order`;
contacts and quotes by `status, createdAt`; conversations by `status, updatedAt`;
messages by `conversationId, createdAt`; services by `published, order`.

### Status values

Validated by the API (`src/constants/statuses.ts`) and used by the admin panel
(`gemini-astro/src/scripts/admin/data.ts`). Keep both lists in sync.

| Table | Allowed | Old spellings still accepted |
|---|---|---|
| contacts | `NEW`, `IN_PROGRESS`, `CONTACTED`, `CONVERTED`, `ARCHIVED` | `PENDING` → `NEW`, `RESOLVED` → `CONVERTED` |
| quote_requests | `NEW`, `REVIEWING`, `QUOTED`, `WON`, `LOST` | `pending` → `NEW`, `accepted` → `WON`, `rejected` → `LOST` |
| chat_conversations | `ACTIVE`, `POTENTIAL_LEAD`, `HOT_LEAD`, `CONVERTED`, `CLOSED` | — |

The December 2026 migration rewrote stored rows to the current spellings.

## Changing the schema

1. Edit `prisma/schema.prisma`.
2. `cd gemini-backend && npm run db:migrate -- --name short_description`
   creates `prisma/migrations/<timestamp>_short_description/migration.sql`,
   applies it to `dev.db` and regenerates the client. Read the SQL: SQLite
   rebuilds a whole table for some changes (renaming, changing types).
3. Commit the migration folder with the code that uses it.
4. CI fails if the schema and migrations disagree. On deploy, the container
   applies pending migrations before the API starts.

Rules:

- **Never run `prisma db push` against production.** It changes tables without
  recording a migration; the next `migrate deploy` then fails with P3005.
- Make new columns optional or give them a default, so existing rows are valid.
- Data fixes go in the same `migration.sql`, after the generated statements
  (see the status clean-up at the end of the December migration).
- On Windows, stop the API before `prisma generate` / `db:migrate` if you get
  `EPERM ... query_engine-windows.dll.node`: the running server holds the file.

## Journal mode (why WAL only in production)

`src/lib/prisma.ts` sets the mode on start-up (`SQLITE_JOURNAL_MODE` overrides):

- **WAL** (production): readers and the writer do not block each other.
- **DELETE** (development): `prisma migrate` takes an exclusive lock, which in WAL
  mode fails with `database is locked` whenever another process (your running
  dev server) has the file open. In production migrations run before the server
  starts, so WAL is safe there.

In WAL mode the database is three files (`.db`, `.db-wal`, `.db-shm`). Never copy
only the `.db` file of a live database: use a backup (below).

## Backups

`src/services/backup.ts` writes consistent snapshots with SQLite's `VACUUM INTO`
to `BACKUP_DIR` (`/data/backups` in production, `gemini-backend/backups` locally):

| When | File suffix |
|---|---|
| Every container start, before migrations | `-pre-migrate.db` |
| Every `BACKUP_INTERVAL_HOURS` (24) while running | `-scheduled.db` |
| Admin overview → **Crear respaldo**, or `POST /api/system/backup` | `-manual.db` |
| `npm run db:backup` (local) | `-manual.db` |

Only the newest `BACKUP_KEEP` (14) files are kept. These protect against a bad
migration or an accidental delete. They live on the same volume as the database,
so they do not protect against losing the volume. For that:

- **Fly volume snapshots** are taken daily and kept 5 days by default:
  `fly volumes list -a gemini-backend`, then
  `fly volumes snapshots list <volume-id>`.
- **Off-site copy**: download a backup now and then (keep it private: it
  contains customer contact details and password hashes):

  ```bash
  fly ssh console -a gemini-backend -C "ls -lh /data/backups"
  fly ssh sftp get /data/backups/<file>.db ./gemini-prod-<date>.db -a gemini-backend
  ```

- Continuous replication to object storage (Litestream + Tigris) is the next
  step if the business needs point-in-time recovery; see
  [DEPLOYMENT.md](DEPLOYMENT.md#next-improvements).

### Restoring a backup in production

Point the API at a copy instead of overwriting the live file:

```bash
fly ssh console -a gemini-backend -C "cp /data/backups/<file>.db /data/restored.db"
fly secrets set DATABASE_URL=file:/data/restored.db -a gemini-backend   # restarts the machine
```

Check the site and the admin panel. The previous database file is untouched, so
going back is the same command with the old path. Migrations newer than the
backup run automatically on that restart.

### Looking at production data safely

Download a backup (above) and open it locally, never the live file:

```bash
cd gemini-backend
DATABASE_URL="file:/absolute/path/gemini-prod-<date>.db" npx prisma studio
```

## Adopting a database created with `db push`

If production was ever created with `prisma db push`, it has tables but no
`_prisma_migrations` history and `migrate deploy` fails with **P3005**. The
container entrypoint handles this: it compares the database with the first
migration and, only if they are identical, marks that migration as applied and
continues (`/api/health` then reports `"migrations": "baselined"`). If the
schemas differ it changes nothing and the API starts with `"migrations":
"failed"`. To resolve by hand:

```bash
fly ssh console -a gemini-backend
cd /app
./node_modules/.bin/prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --script
# Review the differences, back up, then fix the schema or mark migrations:
./node_modules/.bin/prisma migrate resolve --applied 20260128162231_init
./node_modules/.bin/prisma migrate deploy
```

## Personal data

`contacts`, `quote_requests` and `chat_conversations` hold names, emails,
phones and free text from visitors. Deleting a record in the admin panel removes
it from the database; copies remain in backups until they rotate out
(`BACKUP_KEEP` days with daily backups).
