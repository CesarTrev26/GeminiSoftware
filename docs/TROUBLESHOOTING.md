# Troubleshooting

## Local development

| Symptom | Cause | Fix |
|---|---|---|
| API exits with `Can't reach database server at localhost:5434` | The local database is not running | `cd gemini-backend && npm run db:dev` in its own terminal, or the VS Code task **Start Local Database**. |
| `npm run db:dev`: "PostgreSQL did not start … Is port 5434 in use?" | Another program uses the port | `DEV_DB_PORT=5435 npm run db:dev` and change the port in `DATABASE_URL`. |
| `npm run db:dev`: `invalid byte sequence for encoding "UTF8": 0xd1 …` | Older script version and a Windows user folder with accents (`TREVIÑO`) | Update the script (it now uses the folder's short name) or set `DEV_DB_DIR=C:\pgdata\gemini`. |
| `character with byte sequence … has no equivalent in encoding "WIN1252"` | A cluster created without UTF-8 | Stop `db:dev`, delete the data folder (`%LOCALAPPDATA%\gemini-software\pgdata`), start it again, `npx prisma migrate deploy`, restore a backup. |
| Browser console: `@vitejs/plugin-react can't detect preamble` when opening the chat | React's Fast Refresh preamble is only injected on pages with a `client:*` island | Fixed in `BaseLayout.astro` (dev-only preamble). If it returns, check that block is still there. |
| `The requested module '/node_modules/axobject-query/...' does not provide an export named 'AXObjectRoles'` | Stale Vite dependency cache of the Astro dev toolbar | Stop the dev server and run `npm run dev -- --force`. Harmless for the site itself. |
| Login or forms fail with CORS on `localhost:4322` | Old API builds only allowed port 4321 | The API accepts any `localhost` port outside production. Restart the API. |
| Site calls the production API instead of the local one | The dev server was started with `PUBLIC_API_URL` overridden | Restart `npm run dev` from a shell without that variable (`.env` points to `localhost:3001`). |
| Dev server stuck, or pages without Tailwind styles | `astro build` / `astro check` ran while `astro dev` was up, or `astro.config.mjs` changed | Restart with `npm run dev -- --force`. |
| `EPERM: operation not permitted, rename ... query_engine-windows.dll.node` | The running API locks Prisma's engine on Windows | Stop the API, run `npx prisma generate`, start it again. |
| Port 4321 in use, Astro moves to 4322/4323 | Another dev server is still running | Close it, or use the new port (the API accepts it). |
| `npm run db:seed` fails: "Set ADMIN_PASSWORD" | The seed no longer contains a password | Set `ADMIN_PASSWORD` (12+ chars) in `.env`. |
| Git Bash: `flyctl ssh sftp get /data/…` looks for `C:/Program Files/Git/data/…` | Git Bash rewrites paths that start with `/` | Prefix the command with `MSYS_NO_PATHCONV=1`. |

## Production

| Symptom | Where to look | Fix |
|---|---|---|
| Chat answers are generic / always the same | Admin → Resumen → Estado del sistema → Asistente IA; or conversation messages marked "respuesta automática" | The model failed. Read the error: retired model → set `GEMINI_MODEL`; 429 → quota; missing key → `GEMINI_API_KEY`. See [AI.md](AI.md#models-checking-and-changing). |
| No contact/quote/lead emails | Estado del sistema → Correo; Railway logs, lines `[mail]` | `Connection timeout` on Railway: SMTP is blocked on the Hobby plan; set `RESEND_API_KEY` ([setup](DEPLOYMENT.md#email-resend)). `validation_error … not verified`: finish the domain's DNS records in Resend. "Sin configurar": no `RESEND_API_KEY` nor `SMTP_USER`/`SMTP_PASS`. Locally with SMTP: wrong password, or certificate (`SMTP_TLS_REJECT_UNAUTHORIZED`). **Probar correo** checks without sending. |
| Too many lead emails | — | Railway variable `LEAD_ALERT_LEVEL=HOT_LEAD`. |
| Estado del sistema → Imágenes: "Sin bucket" | Railway → `gemini-backend` → Variables | Add the `S3_*` references to the bucket ([DEPLOYMENT.md](DEPLOYMENT.md#2-the-api-service)); images uploaded meanwhile are lost on the next deploy. |
| Estado del sistema → Imágenes: "Sin acceso" | Logs, lines `[storage]` / `[uploads]` | Wrong bucket credentials or bucket deleted: check the references point at the right bucket. |
| Service changes not visible on the site | — | Prerendered pages need a build: redeploy in Vercel or set up the deploy hook ([DEPLOYMENT.md](DEPLOYMENT.md#automatic-republishing)). Project pages update within 5 minutes by themselves. |
| A project page shows "No pudimos cargar esta página" (503) | Railway logs, `/api/health` | The API was unreachable while rendering. The error page is never cached, so reloading works once the API is back; search engines are told to retry after 2 minutes. |
| A deploy failed or was skipped | Railway → Deployments | [DEPLOYMENT.md](DEPLOYMENT.md#troubleshooting-a-deploy). |
| Visitors get "Demasiadas solicitudes" | — | Per-IP limits ([API.md](API.md#conventions)). Offices behind one IP may hit the chat limit; raise it in `src/middleware/rateLimits.ts`. |
