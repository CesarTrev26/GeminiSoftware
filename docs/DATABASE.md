# Database

PostgreSQL through Prisma 5.22: version 18 on Railway and in CI, 17 locally (the schema uses nothing that differs between them). Schema: [`gemini-backend/prisma/schema.prisma`](../gemini-backend/prisma/schema.prisma).

| Environment | Where | `DATABASE_URL` |
|---|---|---|
| Production | Railway Postgres service | `${{Postgres.DATABASE_URL}}` (reference variable) |
| Local | `npm run db:dev` (port 5434, data in `%LOCALAPPDATA%\gemini-software\pgdata`) | `postgresql://postgres:postgres@localhost:5434/gemini` |
| CI | `postgres:18` service container | set in `.github/workflows/ci.yml` |

## Local database

`npm run db:dev` starts a private PostgreSQL 17 from the `embedded-postgres`
packages: no Docker, no installer, no admin rights. Leave it running in its own
terminal (Ctrl+C stops it), or use the VS Code task **Start Local Database**
(**Start Gemini Backend** starts it first).

```bash
cd gemini-backend
npm run db:dev              # first run creates the cluster
npx prisma migrate deploy   # first run: creates the "gemini" database and tables
npm run db:seed             # optional sample content (needs ADMIN_PASSWORD)
```

- Port 5434 so it never clashes with an installed PostgreSQL (5432/5433).
  Another port: `DEV_DB_PORT=5435 npm run db:dev`.
- The data lives outside the repository so OneDrive never syncs a running
  database. Another folder: `DEV_DB_DIR`.
- The cluster is UTF-8 like Railway's. On Windows, paths with accents (`C:\Users\JOSÉ`)
  are converted to their short form, which PostgreSQL requires.
- To browse it: `npm run db:studio`, or any client (TablePlus, DBeaver, pgAdmin)
  with the URL above.
- To start from scratch: stop it and delete the data folder.

## Models

| Model (table) | Holds | Notes |
|---|---|---|
| `User` (`users`) | Admin accounts | `role`: `ADMIN` or `EDITOR`. Password hashed with bcrypt. Login ignores capitals in the email. |
| `Project` (`projects`) | Portfolio | `tags`, `results` are JSON strings; `longDescription` is JSON content blocks (or legacy HTML). `published`, `featured`, `order` drive the site. |
| `ProjectImage` (`project_images`) | Gallery images | `onDelete: Cascade` with the project. First image (lowest `order`) is the cover. |
| `Service` (`services`) | Service cards | `features` JSON string; `icon` also decides the `/servicios` anchor. |
| `Contact` (`contacts`) | Contact form messages | Status workflow below. |
| `QuoteRequest` (`quote_requests`) | `/cotizar` questionnaire | List answers stored as JSON strings; `quotedAmount` Decimal. |
| `ChatConversation` (`chat_conversations`) | One per chat session | `sessionId` unique (random id from the browser). Lead fields: `leadScore`, `leadSummary`, `interests`, `visitorPhone`, `visitorCompany`, `notifiedStatus`, `analyzedAt`, `lastMessageAt`. From the chat's form: `visitorName`, `visitorPhone`, `visitorInterest`, `intakeAt` (migration `20261203064228_chat_intake`). |
| `ChatMessage` (`chat_messages`) | Messages | `role` `user` / `assistant`; assistant rows record `model`, `latencyMs`, `tokensIn`, `tokensOut`. Cascade with the conversation. |
| `Testimonial`, `Setting` | Not used yet | |

Indexes cover how the data is read: published projects by `featured, order`;
images by `projectId, order`; contacts and quotes by `status, createdAt`;
conversations by `status, updatedAt`; messages by `conversationId, createdAt`;
services by `published, order`.

### Status values

Validated by the API (`src/constants/statuses.ts`) and used by the admin panel
(`gemini-astro/src/scripts/admin/data.ts`). Keep both lists in sync.

| Table | Allowed | Old spellings still accepted |
|---|---|---|
| contacts | `NEW`, `IN_PROGRESS`, `CONTACTED`, `CONVERTED`, `ARCHIVED` | `PENDING` → `NEW`, `RESOLVED` → `CONVERTED` |
| quote_requests | `NEW`, `REVIEWING`, `QUOTED`, `WON`, `LOST` | `pending` → `NEW`, `accepted` → `WON`, `rejected` → `LOST` |
| chat_conversations | `ACTIVE`, `POTENTIAL_LEAD`, `HOT_LEAD`, `CONVERTED`, `CLOSED` | — |

## Changing the schema

1. Edit `prisma/schema.prisma`.
2. `cd gemini-backend && npm run db:migrate -- --name short_description`
   creates `prisma/migrations/<timestamp>_short_description/migration.sql`,
   applies it to the local database and regenerates the client. Read the SQL.
3. Commit the migration folder with the code that uses it.
4. CI fails if the schema and migrations disagree. On deploy, Railway's
   pre-deploy command (`npm run db:release`) backs up and applies pending
   migrations before the new version gets traffic; if a migration fails, the
   deploy stops and the old version keeps running.

Rules:

- **Never run `prisma db push` against production.** It changes tables without
  recording a migration.
- Make new columns optional or give them a default, so existing rows are valid.
- Data fixes go in the same `migration.sql`, after the generated statements.
- On Windows, `prisma generate` / `db:migrate` fail with
  `EPERM ... query_engine-windows.dll.node` while the API runs (it holds that
  file). Stop the API, run the command, start it again.

The migrations from the SQLite era are kept, unused, in `prisma/sqlite-migrations/`.

## Backups

The project is on Railway's Hobby plan, where the API's own backups are the
backups: Railway's database backups (Postgres → **Backups**) need the Pro plan.

| | The API's backups |
|---|---|
| What | Every table as JSON (`backups/gemini-<date>-<reason>.json.gz`) |
| Where | Bucket → **Files** → `backups/` (local: `gemini-backend/uploads/backups/`) |
| When | Before every deploy's migrations (`-pre-migrate`: only the columns the database has before migrating), every 24 h (`-scheduled`), admin **Crear respaldo** (`-manual`) |
| Kept | Newest `BACKUP_KEEP` (14) |
| Restore | `npm run db:restore`: into an empty database for an exact copy, or into the live one to add back missing rows. Backups from an older version restore too: newer columns get their defaults, removed columns are left out (and listed). |

Railway does not snapshot buckets, so these files live in one place. Now and
then download a recent one and keep it somewhere private: it contains customer
names, emails, phones and password hashes. Never commit one (the repository is
public).

On the Pro plan, also turn on Postgres → **Backups** → **Daily** and **Weekly**:
one-click restores of the whole database to a past day.

## Restoring

Download the file from the bucket (or use its name), then:

```bash
cd gemini-backend
# into the local database (DATABASE_URL in .env)
npm run db:restore -- C:\Users\me\Downloads\gemini-2026-12-02_09-00-00-scheduled.json.gz
```

Into production: the database has no public address until you give it one.

1. Postgres → **Settings → Networking → TCP Proxy**, port `5432`. Its
   `DATABASE_PUBLIC_URL` variable now resolves.
2. From Git Bash, with the Railway CLI linked to the project
   (`npm i -g @railway/cli`, `railway login`, `railway link`):
   ```bash
   railway run -s Postgres -- bash -c 'DATABASE_URL="$DATABASE_PUBLIC_URL" npm run db:restore -- <file>'
   ```
3. Remove the TCP proxy.

`db:restore` inserts rows whose id is missing and skips the rest, then prints
a table with the counts before and after. It never deletes or overwrites.

**Whole database back to a backup's state:** restore into an empty database.
In the project, **Create → Database → PostgreSQL** (a second service), then run
the steps above against it with `npx prisma migrate deploy` before
`npm run db:restore`. Point the API's `DATABASE_URL` at it
(`${{<new service name>.DATABASE_URL}}`) and delete the old database service
once the site looks right.

## Looking at production data

- Postgres → **Data**: browse tables, run queries, edit a value. Careful:
  changes are live.
- Read-only habits: download an API backup and restore it into the local
  database, then browse it with `npm run db:studio`.

## Moving data from the old SQLite database

The API used SQLite on Fly.io until December 2026. `scripts/sqlite-to-dataset.mjs`
reads a SQLite file (read-only) and writes the same JSON format as the backups,
fixing old values on the way (dates stored as numbers, `0/1` booleans, old
status spellings):

```bash
cd gemini-backend
flyctl ssh sftp get /data/database.db ./old.db -a gemini-backend   # Git Bash: prefix MSYS_NO_PATHCONV=1
npm run db:from-sqlite -- ./old.db ./old-dataset.json.gz
npm run db:restore -- ./old-dataset.json.gz
```

Running it again later only adds the rows created since.

## Personal data

`contacts`, `quote_requests` and `chat_conversations` hold names, emails,
phones and free text from visitors. Deleting a record in the admin panel removes
it from the database; copies remain in backups until they rotate out (the
newest 14 API backups are kept).
