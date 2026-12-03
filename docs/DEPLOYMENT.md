# Deployment

| Part | Host | Deploys when |
|---|---|---|
| Website + admin (`gemini-astro/`) | Vercel | A push to `main` (Git integration) |
| API (`gemini-backend/`) | Railway, service `gemini-backend` | A push to `main` that changes `gemini-backend/`, after CI passes |
| Database | Railway Postgres (same project) | Migrations run before each API deploy |
| Images and backups | Railway Storage Bucket (same project) | Written by the API |

Production API: `https://api.geminisoftware.mx/api` (a custom domain on the
Railway service; DNS at Cloudflare).

```mermaid
flowchart LR
  PR[Pull request] --> CI[GitHub Actions CI<br/>backend · Docker image · frontend]
  CI -->|merge to main| M[main]
  M --> V[Vercel builds gemini-astro]
  M -->|gemini-backend/** changed,<br/>waits for CI| R[Railway builds the Dockerfile]
  R --> P[pre-deploy: npm run db:release<br/>backup → prisma migrate deploy]
  P -->|ok| H[new container, healthcheck /api/health]
  H --> L[traffic switches to it]
  P -->|fails| X[deploy stops,<br/>old version keeps running]
```

Nothing is deployed from a laptop and nothing needs SSH. Railway's dashboard
shows the logs, the database tables (Postgres → **Data**) and the stored files
(Bucket → **Files**).

## What lives where in Railway

One project, `gemini-software`, in the personal **Gemini Software** workspace
(Hobby plan). Keep it out of any employer's workspace: that workspace's owner
pays for it and can see it. It has three services:

| Service | What it is | Look at it |
|---|---|---|
| `gemini-backend` | The API, built from `gemini-backend/Dockerfile` | **Deployments** (build and runtime logs), **Metrics**, **Variables** |
| `Postgres` | The database | **Data** (browse and edit tables), **Metrics** |
| Bucket | Uploaded images (`projects/`) and the API's backups (`backups/`) | **Files** (browse, upload, download) |

## One-time setup

Order: database and bucket first, then the API, then data, then the domain.

### 1. Project, database and bucket

1. [railway.com](https://railway.com) → pick the personal workspace (top left)
   → **New Project → Deploy PostgreSQL**.
2. In the project: **Create → Bucket**. Any name; these docs call it `Bucket`.
   A project with a bucket cannot be moved to another workspace later, so check
   the workspace first.
3. On the Pro plan only: Postgres → **Backups** → enable **Daily** and
   **Weekly**. On Hobby the API's own backups are the only ones (see
   [DATABASE.md](DATABASE.md#backups)).

### 2. The API service

1. **Create → GitHub Repo → `CesarTrev26/GeminiSoftware`**.
2. Service **Settings**:
   | Setting | Value |
   |---|---|
   | Source → Root Directory | `/gemini-backend` |
   | Source → Branch | `main` |
   | Source → Watch Paths | `/gemini-backend/**` (frontend-only commits do not redeploy the API) |
   | Source → Wait for CI | on (only shown once the repo has a workflow that runs on push to `main`; `ci.yml` does) |
   | Deploy → Pre-deploy Command | `npm run db:release` |
   | Deploy → Healthcheck Path | `/api/health` |
   | Networking | **Generate Domain** (a `*.up.railway.app` address for testing) |
   | Service name | `gemini-backend` |

   Railway finds the `Dockerfile` in the root directory by itself.
3. **Variables** → **Raw Editor**, paste and fill in the values:
   ```bash
   NODE_ENV=production
   DATABASE_URL=${{Postgres.DATABASE_URL}}
   S3_BUCKET=${{Bucket.BUCKET}}
   S3_ENDPOINT=${{Bucket.ENDPOINT}}
   S3_REGION=${{Bucket.REGION}}
   S3_ACCESS_KEY_ID=${{Bucket.ACCESS_KEY_ID}}
   S3_SECRET_ACCESS_KEY=${{Bucket.SECRET_ACCESS_KEY}}
   FRONTEND_URL=https://geminisoftware.mx
   CORS_ORIGIN=https://geminisoftware.mx,https://www.geminisoftware.mx
   JWT_SECRET=
   ADMIN_EMAIL=
   ADMIN_PASSWORD=
   RESEND_API_KEY=
   EMAIL_FROM=Gemini Software <contact@geminisoftware.mx>
   GEMINI_API_KEY=
   ```
   Replace `Bucket` with the bucket's name if it differs. The `${{…}}` values
   are references: Railway fills them in and keeps them up to date. Optional
   variables (`VERCEL_DEPLOY_HOOK_URL`, `LEAD_ALERT_LEVEL`…) are in
   [CONFIGURATION.md](CONFIGURATION.md).

   `ADMIN_EMAIL` is the address you log in to the admin with. The API creates
   that account on start only if it does not exist (and, in production, only
   when `ADMIN_PASSWORD` is set). A restore never duplicates it: rows from a
   backup that belong to a user with the same email are attached to the
   existing account.
   Email needs `RESEND_API_KEY`: see [Email (Resend)](#email-resend) below.
4. Deploy. In the deploy logs, the pre-deploy step prints
   `All migrations have been successfully applied`, then the API prints
   `storage: Railway bucket`. Open `https://<generated domain>/api/health`:
   `"status":"ok"`.

### 3. Domain

1. API service → **Settings → Networking → Custom Domain** →
   `api.geminisoftware.mx`. Railway shows a **CNAME** and a **TXT** record.
2. Cloudflare → `geminisoftware.mx` → **DNS → Add record** for each one, with
   **Proxy status: DNS only** (grey cloud). Railway issues the HTTPS
   certificate itself; the Cloudflare proxy is not needed and would buffer the
   chat's streaming replies.
3. When Railway shows the domain as verified,
   `https://api.geminisoftware.mx/api/health` answers.

### 4. Vercel

1. Project → **Settings → General → Root Directory**: `gemini-astro`.
2. **Settings → Git → Ignored Build Step**, so backend-only commits do not
   rebuild the site:
   ```bash
   git diff --quiet HEAD^ HEAD -- .
   ```
3. Environment variables: none. Public values (including `PUBLIC_API_URL`) are
   in `gemini-astro/.env.production`. If the Vercel project defines
   `PUBLIC_API_URL`, it overrides that file: delete it there.

### 5. GitHub (optional, recommended)

**Settings → Branches → Add rule** for `main`: require the `CI` checks to pass
before merging.

## Email (Resend)

Railway's Hobby plan blocks outgoing SMTP (ports 25, 465, 587, 2525), so the API
sends email through Resend's HTTPS API instead. The free plan allows 3,000
emails a month, 100 a day. The inbox stays at Hostinger: Resend only sends.

1. Create an account at [resend.com](https://resend.com) (a personal one, not
   an employer's).
2. **Domains → Add Domain** → `geminisoftware.mx`.
3. Add every record Resend shows in Cloudflare → `geminisoftware.mx` → **DNS**,
   exactly as shown, **DNS only**. They usually are a DKIM TXT at
   `resend._domainkey` and an MX plus an SPF TXT at `send`. They live on those
   subdomains: the root domain's MX and SPF records (Hostinger's inbox) do not
   change. Do not edit or delete existing records.
4. Wait until Resend shows the domain as **Verified** (usually minutes, up to
   72 hours).
5. **API Keys → Create API Key**: permission **Sending access**, domain
   `geminisoftware.mx`. Copy the key.
6. Railway → API service → **Variables** → `RESEND_API_KEY` = the key. Railway
   redeploys.
7. Admin → **Estado del sistema → Probar correo**, then send a real test (for
   example the chat form). The logs show `[mail] Sent "…" via resend`.

`EMAIL_FROM` must use the verified domain. The `SMTP_*` variables can stay:
while `RESEND_API_KEY` is set they are not used to send, but `SMTP_USER` is
still a default recipient of contact and quote notifications (unless
`NOTIFY_EMAILS` is set).

## Automatic republishing

Home-page services, `/servicios` and the first paint of the portfolio grid are
built ahead of time. To publish admin edits without a manual redeploy:

1. Vercel → Project → **Settings → Git → Deploy Hooks** → create one for `main`.
2. Railway → `gemini-backend` → **Variables** → `VERCEL_DEPLOY_HOOK_URL=<hook url>`.

From then on, creating, editing or deleting a project or service triggers a
build `SITE_REBUILD_DELAY_SECONDS` (120) after the last change. The admin
overview shows the state under **Sitio web**.

## Day to day

1. Work on a branch, open a pull request: CI runs, Vercel posts a preview.
2. Merge: the site deploys; if `gemini-backend/` changed, Railway waits for CI,
   migrates and deploys the API.
3. Redeploy the API by hand: service → **Deployments** → latest → **Redeploy**.
4. Changing a variable in Railway stages a change: click **Deploy** to apply it.

## Rollbacks

**API:** service → **Deployments** → an earlier successful deployment → **⋮ →
Rollback**. Migrations only move forward, so rolling back code that needed a
new column fails. If the migration itself was the problem, restore the
database (below) and then roll back.

**Database:** two options, both in [DATABASE.md](DATABASE.md#restoring):
Postgres → **Backups → Restore** (whole database to that day), or the API's own
`backups/*.json.gz` files (rows from that moment, added to a database).

**Website:** Vercel → Deployments → the previous production deployment →
**Instant Rollback**.

## Troubleshooting a deploy

| Symptom | Where to look | Fix |
|---|---|---|
| Deploy skipped | Deployment says "Waiting for CI" / skipped | A CI workflow failed on that commit: fix it and push. CI runs over two hours also skip the deploy. |
| Deploy failed in **Pre-deploy** | Deploy logs | `prisma migrate deploy` failed: read the SQL error. The previous version keeps serving. |
| `[backup] Failed` in the pre-deploy logs | Deploy logs | The migrations still ran, without a fresh backup; the newest `-scheduled` backup is the fallback. Before the 2026-12-03 fix, every migration that added a column failed this way (P2022). |
| Deploy failed on **Healthcheck** | Deploy logs (runtime) | The API crashed on start: usually a missing variable. `⚠️` lines list configuration problems. |
| `/api/health` 503 | Logs, Postgres → Metrics | The database is unreachable: check `DATABASE_URL=${{Postgres.DATABASE_URL}}` and that Postgres is running. |
| Admin → Estado del sistema → Imágenes says "Sin bucket" | Variables | The `S3_*` variables are missing: images would be written to the container and lost on the next deploy. |
| Site works, browser calls fail with CORS | Browser console | Add the origin to `CORS_ORIGIN`. Preview URLs on `*.vercel.app` are allowed automatically. |
| Docker build fails | CI job "Backend Docker image" | Same `Dockerfile` as Railway; fix it there first. |
| CI takes much longer than ~2 min | The slow job's log | Railway waits for CI, so the deploy waits too. Every job stops after 15 minutes; re-run it from the run's page (**Re-run failed jobs**). Slow downloads from GitHub's side are usually temporary. |

## Costs

Railway Hobby plan: $5 a month, which includes $5 of usage. A small Node API
plus a small Postgres usually fits in that. Bucket storage is $0.015 per GB a
month, its own traffic is free; images served to visitors go through the API and
count as service egress. Vercel stays on its current plan. Resend's free plan
covers the site's email (3,000 a month).

## History: Fly.io (until December 2026)

The API used to run on Fly.io: SQLite on a volume, deploys with `flyctl` and
`fly ssh console`. It moved to Railway for a dashboard with logs, a table
browser and a file browser, managed Postgres backups, and deploys without a
CLI. The old configuration is kept in [archive/fly.toml](archive/fly.toml);
the data was moved with `npm run db:from-sqlite` and `npm run db:restore`
([DATABASE.md](DATABASE.md#moving-data-from-the-old-sqlite-database)).

## Next improvements

1. **Uptime monitoring** on `https://api.geminisoftware.mx/api/health` (Better
   Stack, UptimeRobot): Railway only checks health during a deploy.
2. **Error tracking** (Sentry) for the API and the site.
3. **Staging environment**: Railway → **Environments → New** gives a copy of
   the project (own database and bucket) for pull requests.
4. **Dependabot** for npm and GitHub Actions updates.
5. Upgrade path, when time allows: Node 24 LTS, Prisma 6/7 (config changes
   required), Express 5.
