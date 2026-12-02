# Configuration

## API (`gemini-backend`)

All settings are read in [`src/config/index.ts`](../gemini-backend/src/config/index.ts).
Locally they come from `gemini-backend/.env` (template: `.env.example`); in
production from Fly.io secrets (`fly secrets set`) and the `[env]` block of
`fly.toml`. Secrets override `[env]`.

### Server

| Variable | Default | Description |
|---|---|---|
| `NODE_ENV` | `development` | `production` on Fly (set in `fly.toml`). Turns on WAL, hides stack traces, uses the production site URL. |
| `PORT` | `3001` | |
| `FRONTEND_URL` (or `SITE_URL`) | `https://geminisoftware.mx` in production, `http://localhost:4321` otherwise | Links in emails and in the assistant's answers; always allowed by CORS. |
| `CORS_ORIGIN` (or `CORS_ORIGINS`) | localhost 4321-4323 and 3000 | Comma-separated browser origins. `*.vercel.app` and, outside production, any `localhost` port are allowed too. |
| `APP_VERSION` | `FLY_IMAGE_REF` or `dev` | Shown by `/api/health`; CI passes the commit SHA as a build argument. |

### Storage

| Variable | Default | Description |
|---|---|---|
| `DATABASE_URL` | — (required) | `file:./dev.db` locally (relative to `prisma/`); in production a file on `/data`. |
| `DATA_DIR` | `/data` if it exists, else the backend folder | Base for the next two. |
| `UPLOAD_DIR` | `$DATA_DIR/uploads` | Uploaded images; served at `/uploads`. |
| `BACKUP_DIR` | `$DATA_DIR/backups` | Database snapshots. |
| `BACKUPS` | `true` | `false` disables the scheduled backups (pre-migration ones still run). |
| `BACKUP_KEEP` | `14` | Newest files kept. |
| `BACKUP_INTERVAL_HOURS` | `24` | |
| `SQLITE_JOURNAL_MODE` | `WAL` in production, `DELETE` otherwise | See [DATABASE.md](DATABASE.md#journal-mode-why-wal-only-in-production). |
| `RUN_MIGRATIONS` | `true` | Container only: `false` skips backup + `migrate deploy` on start. |
| `MAX_FILE_SIZE` | `5242880` (5 MB) | Upload limit. |
| `PRISMA_LOG_QUERIES` | `false` | `true` logs every SQL query. |

### Admin accounts

| Variable | Default | Description |
|---|---|---|
| `JWT_SECRET` | insecure placeholder (warning logged) | Signs admin sessions. 32+ random characters. Changing it logs everyone out. |
| `JWT_EXPIRES_IN` | `7d` | |
| `ADMIN_EMAIL` | `admin@geminisoftware.mx` | First admin, created at start-up if missing. Also receives lead alerts. |
| `ADMIN_PASSWORD` | insecure placeholder (warning logged) | Only used when that account is created. Change it later in the admin panel. |

### Email

| Variable | Default | Description |
|---|---|---|
| `SMTP_HOST` | `smtp.hostinger.com` | |
| `SMTP_PORT` | `465` | 465 always uses TLS. |
| `SMTP_SECURE` | — | `true` forces TLS on other ports. |
| `SMTP_USER` (or `EMAIL_USER`) | — | Without user and password no email is sent (warning logged). |
| `SMTP_PASS` (or `EMAIL_PASS`) | — | |
| `EMAIL_FROM` | `Gemini Software <SMTP_USER>` | May include a display name. |
| `SMTP_TLS_REJECT_UNAUTHORIZED` | `true` | `false` only for a server with a broken certificate (warning logged). |
| `NOTIFY_EMAILS` | `SMTP_USER` + `ADMIN_EMAIL` | Recipients of contact and quote notifications. |
| `LEAD_NOTIFY_EMAILS` | `ADMIN_EMAIL` | Recipients of chat lead alerts. |

### AI assistant

See [AI.md](AI.md#configuration) for details.

| Variable | Default |
|---|---|
| `GEMINI_API_KEY` | — |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` |
| `GEMINI_FALLBACK_MODELS` | `gemini-3.1-flash-lite` |
| `GEMINI_ANALYSIS_MODEL` | `GEMINI_MODEL` |
| `GEMINI_THINKING_LEVEL` | `MINIMAL` |
| `GEMINI_API_VERSION` | SDK default (`v1`) |
| `GEMINI_TIMEOUT_MS` | `25000` |
| `GEMINI_MAX_OUTPUT_TOKENS` | `700` |
| `AI_HISTORY_MESSAGES` | `16` |
| `AI_MAX_MESSAGES_PER_CONVERSATION` | `60` |
| `AI_LEAD_ANALYSIS` | `true` |
| `LEAD_ALERT_LEVEL` | `POTENTIAL_LEAD` |
| `COMPANY_EMAIL` (or `CONTACT_EMAIL`) | `contact@geminisoftware.mx` |
| `COMPANY_WHATSAPP` | `+52 81 3660 0062` |
| `COMPANY_HOURS` | Lunes a viernes de 9:00 a 18:00 (hora del centro de México) |

### Website republishing

| Variable | Default | Description |
|---|---|---|
| `VERCEL_DEPLOY_HOOK_URL` | — | When set, project/service edits rebuild the site. |
| `SITE_REBUILD_DELAY_SECONDS` | `120` | Wait after the last edit before building. |

### Start-up warnings

The API prints a `⚠️` line at start for: missing or short `JWT_SECRET`, missing
`ADMIN_PASSWORD`, missing SMTP credentials, missing `GEMINI_API_KEY`, and TLS
verification turned off. Read them in `fly logs` after each deploy.

## Website (`gemini-astro`)

Values starting with `PUBLIC_` are compiled into the pages and visible to
anyone. Never put secrets here.

| Variable | Where | Description |
|---|---|---|
| `PUBLIC_API_URL` | `.env` (local), `.env.production` (build) | API base, e.g. `https://gemini-backend.fly.dev/api`. Read in `src/lib/config.ts`. |
| `PUBLIC_SITE_URL` | same | Canonical site URL. |
| `PUBLIC_GA_ID` | `.env.production` | Google Analytics 4 id (the tag itself is in `BaseLayout.astro`). |

Contact details shown on the site (email, WhatsApp, social links) are in
`src/lib/config.ts`.
