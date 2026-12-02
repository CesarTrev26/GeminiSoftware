# Deployment

## From SSH to push-to-deploy

| Before | Now |
|---|---|
| `fly deploy` from a laptop, then `fly ssh console` to run migrations, seed or unzip images | Merge to `main`: GitHub Actions checks, builds and deploys; the container migrates itself |
| `release_command = "npx prisma migrate deploy"`. Release machines do not mount the volume, so it never touched the real database, and `npx` downloaded the latest Prisma (a different major version) | No `release_command`. `docker-entrypoint.sh` backs up and migrates on the volume before the API starts, with the Prisma version pinned in `package.json` |
| Uploads written to `/app/uploads`, inside the container: lost on every deploy or restart | `/data/uploads` on the volume (`UPLOAD_DIR`) |
| `secrets.txt` and `prisma/dev.db` were copied into the Docker image | Excluded by `.dockerignore` |
| No health check | Fly checks `/api/health` (database query); the workflow verifies the new version and the migration result |
| No tests before deploying | Lint, type-check, unit tests, build, migration sync, Docker build on every push |

```mermaid
flowchart LR
  PR[Pull request] --> CI[CI workflow<br/>backend · Docker image · frontend]
  CI -->|merge to main| M[main]
  M --> V[Vercel builds gemini-astro]
  M -->|gemini-backend/** changed| D[Deploy backend workflow]
  D --> T[verify: lint · types · tests · build · migrations]
  T --> F[flyctl deploy --remote-only]
  F --> E[container start:<br/>backup → migrate → start]
  E --> S[smoke test /api/health:<br/>version · database · migrations]
```

Files: [`.github/workflows/ci.yml`](../.github/workflows/ci.yml),
[`.github/workflows/deploy-backend.yml`](../.github/workflows/deploy-backend.yml),
[`gemini-backend/fly.toml`](../gemini-backend/fly.toml),
[`gemini-backend/Dockerfile`](../gemini-backend/Dockerfile),
[`gemini-backend/docker-entrypoint.sh`](../gemini-backend/docker-entrypoint.sh).

## One-time setup

> **Windows:** the Fly installer puts `flyctl.exe` in `%USERPROFILE%\.fly\bin`,
> without a `fly` alias and sometimes without adding it to `PATH`. Use `flyctl`
> wherever these docs say `fly`, and add it to `PATH` once (PowerShell):
> ```powershell
> $fly = "$env:USERPROFILE\.fly\bin"; $env:Path += ";$fly"
> [Environment]::SetEnvironmentVariable('Path', [Environment]::GetEnvironmentVariable('Path','User') + ";$fly", 'User')
> flyctl auth login
> ```

### 1. GitHub

1. Create a deploy token (needs `flyctl` logged in to the account that owns the app):
   ```bash
   fly tokens create deploy -a gemini-backend -x 8760h
   ```
2. Repository → **Settings → Secrets and variables → Actions → New repository
   secret**: `FLY_API_TOKEN` = the token. Until it exists, the deploy job is
   skipped with a warning and only the checks run.
3. Optional, recommended: **Settings → Environments → production → Required
   reviewers**. Every backend deploy then waits for a click in GitHub.
4. Optional: **Settings → Branches → Add rule** for `main`: require the `CI`
   checks to pass before merging.

### 2. Fly.io secrets

Check the names (values are hidden): `fly secrets list -a gemini-backend`.

| Secret | Required | Notes |
|---|---|---|
| `DATABASE_URL` | yes | Must point to the volume, e.g. `file:/data/gemini.db`. A path outside `/data` is lost on every deploy. |
| `JWT_SECRET` | yes | 32+ random characters. The API logs a warning if it is missing or short. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | yes | First admin account, created only if it does not exist. |
| `SMTP_USER`, `SMTP_PASS` | yes | Hostinger mailbox. `EMAIL_USER` / `EMAIL_PASS` (the names the old guide used) also work. |
| `GEMINI_API_KEY` | yes | Google AI Studio key. |
| `CORS_ORIGIN` | recommended | `https://geminisoftware.mx,https://www.geminisoftware.mx`. `CORS_ORIGINS` also works; the site URL is always allowed. |
| `FRONTEND_URL` | optional | Defaults to `https://geminisoftware.mx`. |
| `VERCEL_DEPLOY_HOOK_URL` | optional | Automatic republishing, below. |
| `LEAD_ALERT_LEVEL` | optional | `HOT_LEAD` for fewer chat alerts. |

Everything else has a default; `fly.toml` sets `NODE_ENV`, `DATA_DIR`,
`UPLOAD_DIR` and `BACKUP_DIR`. Full list: [CONFIGURATION.md](CONFIGURATION.md).
Setting a secret restarts the machine: `fly secrets set NAME=value -a gemini-backend`.

### 3. Vercel

1. Project → **Settings → Git**: connect `CesarTrev26/GeminiSoftware` if the
   site is still deployed with the `vercel` CLI. Pushes to `main` then deploy to
   production and every pull request gets a preview URL.
2. **Settings → General → Root Directory**: `gemini-astro`.
3. Node.js version: `package.json` sets `22.x`; the project setting follows it.
4. **Settings → Git → Ignored Build Step**, so backend-only commits do not
   rebuild the site:
   ```bash
   git diff --quiet HEAD^ HEAD -- .
   ```
5. Environment variables: none needed; public values are in `.env.production`.

### Automatic republishing

Home-page services, `/servicios` and the first paint of the portfolio grid are
built ahead of time. To publish admin edits without a manual redeploy:

1. Vercel → Project → **Settings → Git → Deploy Hooks** → create one for `main`.
2. `fly secrets set VERCEL_DEPLOY_HOOK_URL=<hook url> -a gemini-backend`.

From then on, creating, editing or deleting a project or service triggers a
build `SITE_REBUILD_DELAY_SECONDS` (120) after the last change. The admin
overview shows the state under **Sitio web**.

## First deploy of this version

Order matters: the new site works with the old API, not the other way round
for every feature.

1. **Merge / push.** Vercel deploys the site. The chat falls back to the old
   endpoint and the admin hides the cards the old API cannot fill.
2. **Deploy the API.** With `FLY_API_TOKEN` set this happens automatically;
   otherwise run once from `gemini-backend/`: `fly deploy`.
3. **Watch the start:** `fly logs -a gemini-backend` should show
   `[entrypoint] Migrations: ok` (or `baselined` if the database was created
   with `db push`; see [DATABASE.md](DATABASE.md#adopting-a-database-created-with-db-push)).
4. **Check** `https://gemini-backend.fly.dev/api/health`: `"status":"ok"`.
5. **Admin → Resumen → Estado del sistema**: database, backups, images,
   email and AI should be green. If **Correo** says "Sin configurar", the SMTP
   secrets have other names or are missing; production may never have sent the
   contact and quote emails.
6. **Change the admin password** (sidebar → Cambiar contraseña). An earlier
   version of this public repository published the default one.
7. **Images:** uploads now live on the volume. Project images uploaded before
   were stored inside the old containers and are gone; files you unzipped into
   `/data/uploads/projects` are now served. Re-upload missing images from the
   admin panel (projects without images show the bundled screenshots or a
   generated cover meanwhile).

## Day to day

1. Work on a branch, open a pull request: CI runs, Vercel posts a preview.
2. Merge: the site and, when `gemini-backend/` changed, the API deploy.
3. Manual backend deploy: GitHub → **Actions → Deploy backend → Run workflow**,
   or `fly deploy` from `gemini-backend/`.

You should no longer need `fly ssh console` for deploys. It remains useful for
reading logs on the machine, listing backups and restores
([DATABASE.md](DATABASE.md#backups)).

## Rollbacks

**API:**

```bash
fly releases -a gemini-backend --image          # find the previous image
fly deploy -a gemini-backend --image registry.fly.io/gemini-backend:deployment-<id>
```

Migrations only move forward. If a migration itself was the problem, restore
the `-pre-migrate.db` backup taken by that start
([DATABASE.md](DATABASE.md#restoring-a-backup-in-production)) and deploy the
previous image.

**Website:** Vercel → Deployments → pick the previous production deployment →
**Instant Rollback**.

## Troubleshooting a deploy

| Symptom | Where to look | Fix |
|---|---|---|
| Workflow: "The new version did not come up" | `fly logs -a gemini-backend` | Usually a crash on start: missing secret, bad `DATABASE_URL`. |
| Workflow: "Migrations failed on start" | Logs around `[entrypoint]` | P3005 with a different schema, or a failing SQL statement. See [DATABASE.md](DATABASE.md). The API still runs on the old schema meanwhile. |
| `/api/health` 503 | Logs | Database file missing or unreadable: check `DATABASE_URL` and the volume (`fly volumes list`). |
| Site works, browser calls fail with CORS | Browser console | Add the origin to `CORS_ORIGIN`. Preview URLs on `*.vercel.app` are allowed automatically. |
| Images 404 after deploy | Admin → Estado del sistema → Imágenes | Must say "Correctas"; "Fuera del volumen" means `UPLOAD_DIR` is not under `/data`. |
| Docker build fails | CI job "Backend Docker image" | Same Dockerfile as Fly; fix there first. |

## Next improvements

In rough order of value:

1. **Off-site, continuous backups**: Litestream replicating the SQLite file to
   Tigris (`fly storage create` creates the bucket and its secrets). Restores
   to any second, survives losing the volume.
2. **Uptime monitoring** on `https://gemini-backend.fly.dev/api/health` (Better
   Stack, UptimeRobot) with an email/WhatsApp alert.
3. **Error tracking** (Sentry) for the API and the site.
4. **Staging API** (`gemini-backend-staging`) deployed from pull requests, so
   Vercel previews talk to it instead of production.
5. **Dependabot** for npm and GitHub Actions updates.
6. Upgrade path, when time allows: Node 24 LTS, Prisma 6/7 (config changes
   required), Express 5.
