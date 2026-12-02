# Architecture

## The pieces

```mermaid
flowchart TB
  subgraph Vercel
    SITE[Astro site<br/>prerendered pages + 3 on-demand routes]
    ADMIN[/admin<br/>static shell, JS app/]
  end
  subgraph Fly.io["Fly.io · app gemini-backend (1 machine)"]
    API[Express API<br/>Node 22]
    VOL[(Volume /data<br/>SQLite · uploads · backups)]
    API --- VOL
  end
  BROWSER[Visitor's browser] --> SITE
  BROWSER -->|forms, chat, search| API
  TEAM[Team] --> ADMIN -->|JWT| API
  SITE -->|build time: GET projects/services| API
  API --> GEMINI[Google Gemini API]
  API --> SMTP[Hostinger SMTP]
  API -. optional deploy hook .-> SITE
  GH[GitHub Actions] -->|flyctl deploy| API
  GH -.->|checks| SITE
```

| Component | Code | Runs on |
|---|---|---|
| Website | `gemini-astro/src/pages`, `components`, `scripts` | Vercel (static files + serverless functions) |
| Admin panel | `gemini-astro/src/pages/admin.astro`, `src/scripts/admin/*` | Vercel (static); talks to the API from the browser |
| API | `gemini-backend/src` | Fly.io, Docker image from `gemini-backend/Dockerfile` |
| Database | `gemini-backend/prisma/schema.prisma` | SQLite file on the Fly volume `/data` |
| Uploaded images | `gemini-backend/src/routes/uploadRoutes.ts` | `/data/uploads/projects`, served at `/uploads/...` |
| Backups | `gemini-backend/src/services/backup.ts` | `/data/backups` |

## How a page gets its data

Most pages are **prerendered at build time** (`export const prerender = true`):
`/`, `/servicios`, `/portfolio`, `/contacto`, `/cotizar`, `/admin`. During the
build, `src/lib/data.ts` fetches projects and services from the API (10 s
timeout, one retry, built-in fallbacks so a slow API never breaks a build).

Three routes render **on demand** in a Vercel function:

| Route | Why | Caching |
|---|---|---|
| `/portfolio/[slug]` | New projects appear without a rebuild | CDN `s-maxage=300, stale-while-revalidate=86400` |
| `/404` | Used by `Astro.rewrite` for unknown projects | none |
| `/503` | Shown when the API cannot be reached | `no-store`, `Retry-After: 120` |

Because listing pages are static, `src/scripts/portfolio.ts` refreshes the
portfolio grids in the browser when the API has newer data. Services on the
home page and `/servicios` only change with a new build: set
`VERCEL_DEPLOY_HOOK_URL` on the API and every project/service edit triggers one
automatically ([DEPLOYMENT.md](DEPLOYMENT.md#automatic-republishing)).

## Main request flows

**Contact form** (`POST /api/contacts`): validated → saved → `201` returned
immediately → notification to the team and confirmation to the visitor are sent
in the background (a slow mail server never delays the visitor).

**Quote questionnaire** (`POST /api/quotes`): same pattern; every answer is
length-limited and HTML-escaped before it reaches the email.

**AI chat** (`POST /api/ai/chat/stream`):

```mermaid
sequenceDiagram
  participant B as Browser (AIChat.tsx)
  participant A as API
  participant G as Gemini
  B->>A: message + sessionId
  A->>A: validate, save message, load last 16 messages
  A->>G: system prompt (catalog from DB) + history
  G-->>A: text chunks
  A-->>B: SSE delta, delta, ...
  A->>A: save reply, pick project cards and buttons
  A-->>B: SSE done {message, projects, actions}
  A-)G: background lead analysis (JSON)
  A-)A: update status/score, email the team once per level
```

The widget falls back to `POST /api/ai/chat` (one JSON answer) when the
streaming endpoint is not available. Details: [AI.md](AI.md).

**Admin edits**: the panel stores a JWT in `localStorage` and sends it as
`Authorization: Bearer`. Edits to projects or services clear the assistant's
catalog cache and (optionally) schedule a site rebuild.

## Start-up of the API container

`gemini-backend/docker-entrypoint.sh`, on every machine start:

1. creates `/data/uploads/projects` and `/data/backups`;
2. backs up the database (`VACUUM INTO`);
3. runs `prisma migrate deploy` (and adopts a database created with
   `prisma db push` if its schema matches the first migration);
4. starts `node dist/server.js`, which switches SQLite to WAL mode, seeds the
   first admin if missing, schedules daily backups and warms the AI catalog.

Migrations run here and not in Fly's `release_command` because release
machines do not mount volumes: a migration there never reached the real
database.

## Design decisions

| Decision | Reason |
|---|---|
| SQLite on a Fly volume | One small machine, low write volume, zero database cost. WAL mode + `busy_timeout` handle concurrent reads; backups are cheap file copies. Move to Postgres only with several machines. |
| One `PrismaClient` (`src/lib/prisma.ts`) | Several clients mean several connection pools on one SQLite file, which produced "database is locked". |
| Prisma CLI in `dependencies` | The container runs `prisma migrate deploy`; with the CLI pruned, `npx` downloaded the latest major version, which is not compatible. |
| React only for chat and search, loaded on intent | Keeps the initial JS small (~10 KB gzipped). The three.js hero loads after the page. |
| Streaming chat over SSE | Text appears as it is written instead of after the whole answer (first words after ~2 s in testing). |
| Lead analysis in the background | Never slows the reply; structured JSON from the model, keyword heuristic as fallback. |
| Model chain with fallback | Google retires model versions. The code used `gemini-2.0-flash`, which the API no longer offers (checked 2026-12-01), so every chat reply had become a canned keyword answer without anyone noticing. |
