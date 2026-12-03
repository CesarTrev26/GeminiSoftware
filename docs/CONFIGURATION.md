# Configuration

## API (`gemini-backend`)

All settings are read in [`src/config/index.ts`](../gemini-backend/src/config/index.ts).
Locally they come from `gemini-backend/.env` (template: `.env.example`); in
production from the Railway service's **Variables** (a change is applied with
**Deploy**). Variables set in the environment win over `.env`.

### Server

| Variable | Default | Description |
|---|---|---|
| `NODE_ENV` | `development` | `production` on Railway. Hides stack traces, uses the production site URL. |
| `PORT` | `3001` | Railway sets it; leave it unset there. |
| `FRONTEND_URL` (or `SITE_URL`) | `https://geminisoftware.mx` in production, `http://localhost:4321` otherwise | Links in emails and in the assistant's answers; email images load from its `/img/email/`; always allowed by CORS. |
| `CORS_ORIGIN` (or `CORS_ORIGINS`) | localhost 4321-4323 and 3000 | Comma-separated browser origins. `*.vercel.app` and, outside production, any `localhost` port are allowed too. |
| `APP_VERSION` | `RAILWAY_GIT_COMMIT_SHA` or `dev` | Shown by `/api/health` and the admin overview (first 12 characters). |

### Database and files

| Variable | Default | Description |
|---|---|---|
| `DATABASE_URL` | — (required) | PostgreSQL URL. Railway: `${{Postgres.DATABASE_URL}}`. Local: `postgresql://postgres:postgres@localhost:5434/gemini` (`npm run db:dev`). |
| `S3_BUCKET` | — | Bucket name. Railway: `${{Bucket.BUCKET}}`. |
| `S3_ENDPOINT` | — | Railway: `${{Bucket.ENDPOINT}}`. |
| `S3_REGION` | `auto` | Railway: `${{Bucket.REGION}}`. |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | — | Railway: `${{Bucket.ACCESS_KEY_ID}}`, `${{Bucket.SECRET_ACCESS_KEY}}`. |
| `S3_FORCE_PATH_STYLE` | `false` | `true` only for buckets whose Credentials tab says path-style. |
| `STORAGE_DIR` (or `UPLOAD_DIR`) | `gemini-backend/uploads` | Folder used when the four `S3_*` values above are not all set (development). In production the API warns: a container's disk is wiped on every deploy. |
| `BACKUPS` | `true` | `false` disables the scheduled backups (pre-deploy ones still run). |
| `BACKUP_KEEP` | `14` | Newest backup files kept. |
| `BACKUP_INTERVAL_HOURS` | `24` | |
| `MAX_FILE_SIZE` | `5242880` (5 MB) | Upload limit. |
| `PRISMA_LOG_QUERIES` | `false` | `true` logs every SQL query. |

The AWS SDK's own names (`AWS_S3_BUCKET_NAME`, `AWS_ENDPOINT_URL`,
`AWS_REGION`/`AWS_DEFAULT_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`)
and the bucket's plain names (`BUCKET`, `ENDPOINT`, `REGION`, `ACCESS_KEY_ID`,
`SECRET_ACCESS_KEY`) work too, so Railway's "insert variables" presets need no
renaming.

### Local database (`npm run db:dev`)

| Variable | Default | Description |
|---|---|---|
| `DEV_DB_PORT` | `5434` | |
| `DEV_DB_DIR` | `%LOCALAPPDATA%\gemini-software\pgdata` (Windows), `~/.local/share/gemini-software/pgdata` | Data folder. Keep it out of OneDrive/Dropbox. |

### Admin accounts

| Variable | Default | Description |
|---|---|---|
| `JWT_SECRET` | insecure placeholder (warning logged) | Signs admin sessions. 32+ random characters. Changing it logs everyone out. |
| `JWT_EXPIRES_IN` | `7d` | |
| `ADMIN_EMAIL` | `admin@geminisoftware.mx` | First admin, created at start-up if missing. Also receives lead alerts. |
| `ADMIN_PASSWORD` | insecure placeholder (warning logged) | Only used when that account is created. Change it later in the admin panel. |

### Email

With `RESEND_API_KEY` set, every email goes through Resend's HTTPS API and the
`SMTP_*` settings are not used for sending. Production needs it: Railway's
Hobby plan blocks outgoing SMTP (ports 25, 465, 587, 2525), so SMTP there
times out. Without it, the API sends through SMTP (local development, or a
host that allows it).

| Variable | Default | Description |
|---|---|---|
| `RESEND_API_KEY` | — | Resend API key (`re_…`). Create it with **Sending access** only. The `EMAIL_FROM` domain must be verified in Resend ([setup](DEPLOYMENT.md#email-resend)). |
| `SMTP_HOST` | `smtp.hostinger.com` | |
| `SMTP_PORT` | `465` | 465 always uses TLS. |
| `SMTP_SECURE` | — | `true` forces TLS on other ports. |
| `SMTP_USER` (or `EMAIL_USER`) | — | Without user and password no email is sent (warning logged). |
| `SMTP_PASS` (or `EMAIL_PASS`) | — | |
| `EMAIL_FROM` | `Gemini Software <SMTP_USER>`, else `contact@geminisoftware.mx` | May include a display name. With Resend, its domain must be verified there. |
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
`ADMIN_PASSWORD`, missing SMTP credentials, missing `GEMINI_API_KEY`, no bucket
in production, and TLS verification turned off. Read them in the Railway deploy
logs after each deploy.

## Website (`gemini-astro`)

Values starting with `PUBLIC_` are compiled into the pages and visible to
anyone. Never put secrets here.

| Variable | Where | Description |
|---|---|---|
| `PUBLIC_API_URL` | `.env` (local), `.env.production` (build) | API base: `https://api.geminisoftware.mx/api` in production. Read in `src/lib/config.ts` and `astro.config.mjs`. |
| `PUBLIC_SITE_URL` | same | Canonical site URL. |
| `PUBLIC_GA_ID` | `.env.production` | Google Analytics 4 id (the tag itself is in `BaseLayout.astro`). |

Contact details shown on the site (email, WhatsApp, social links) are in
`src/lib/config.ts`.
