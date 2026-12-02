# Troubleshooting

## Local development

| Symptom | Cause | Fix |
|---|---|---|
| Browser console: `@vitejs/plugin-react can't detect preamble` when opening the chat | React's Fast Refresh preamble is only injected on pages with a `client:*` island | Fixed in `BaseLayout.astro` (dev-only preamble). If it returns, check that block is still there. |
| `The requested module '/node_modules/axobject-query/...' does not provide an export named 'AXObjectRoles'` | Stale Vite dependency cache of the Astro dev toolbar | Stop the dev server and run `npm run dev -- --force`. Harmless for the site itself. |
| Login or forms fail with CORS on `localhost:4322` | Old API builds only allowed port 4321 | The API now accepts any `localhost` port outside production. Restart the API. |
| Site calls `gemini-backend.fly.dev` instead of the local API | The dev server was started with `PUBLIC_API_URL` overridden | Restart `npm run dev` from a shell without that variable (`.env` points to `localhost:3001`). |
| Dev server stuck, or pages without Tailwind styles | `astro build` / `astro check` ran while `astro dev` was up, or `astro.config.mjs` changed | Restart with `npm run dev -- --force`. |
| `EPERM: operation not permitted, rename ... query_engine-windows.dll.node` | The running API locks Prisma's engine on Windows | Stop the API, run `npx prisma generate`, start it again. |
| `database is locked` from `prisma migrate` | Database in WAL mode with the API running | Development uses DELETE mode now (the API switches back on start). Otherwise stop the API, migrate, start. |
| Port 4321 in use, Astro moves to 4322/4323 | Another dev server is still running | Close it, or use the new port (the API accepts it). |
| PowerShell: `El término 'fly' no se reconoce` | On Windows the installer only ships `flyctl.exe` in `%USERPROFILE%\.fly\bin`, often not on `PATH` | Use `flyctl` and add the folder to `PATH` ([DEPLOYMENT.md](DEPLOYMENT.md#one-time-setup)). |
| `npm run db:seed` fails: "Set ADMIN_PASSWORD" | The seed no longer contains a password | Set `ADMIN_PASSWORD` (12+ chars) in `.env`. |

## Production

| Symptom | Where to look | Fix |
|---|---|---|
| Chat answers are generic / always the same | Admin → Resumen → Estado del sistema → Asistente IA; or conversation messages marked "respuesta automática" | The model failed. Read the error: retired model → set `GEMINI_MODEL`; 429 → quota; missing key → `GEMINI_API_KEY`. See [AI.md](AI.md#models-checking-and-changing). |
| No contact/quote/lead emails | Estado del sistema → Correo; `fly logs` lines `[mail]` | "Sin configurar": set `SMTP_USER`/`SMTP_PASS`. Errors: wrong password, or certificate (`SMTP_TLS_REJECT_UNAUTHORIZED`). **Probar correo** checks the login. |
| Too many lead emails | — | `fly secrets set LEAD_ALERT_LEVEL=HOT_LEAD` |
| Uploaded images disappear after a deploy | Estado del sistema → Imágenes | Must be on the volume (`UPLOAD_DIR=/data/uploads`, set in `fly.toml`). |
| Service changes not visible on the site | — | Prerendered pages need a build: redeploy in Vercel or set up the deploy hook ([DEPLOYMENT.md](DEPLOYMENT.md#automatic-republishing)). Project pages update within 5 minutes by themselves. |
| A project page shows "No pudimos cargar esta página" (503) | `fly logs`, `/api/health` | The API was unreachable while rendering. The error page is never cached, so reloading works once the API is back; search engines are told to retry after 2 minutes. |
| Deploy workflow fails | GitHub → Actions → the run | [DEPLOYMENT.md](DEPLOYMENT.md#troubleshooting-a-deploy). |
| `/api/health` says `"migrations": "failed"` | `fly logs` around `[entrypoint]` | [DATABASE.md](DATABASE.md#adopting-a-database-created-with-db-push). |
| Visitors get "Demasiadas solicitudes" | — | Per-IP limits ([API.md](API.md#conventions)). Offices behind one IP may hit the chat limit; raise it in `src/middleware/rateLimits.ts`. |
