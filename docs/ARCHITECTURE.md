# Architecture

## The pieces

```mermaid
flowchart TB
  subgraph Vercel
    SITE[Astro site<br/>prerendered pages + 3 on-demand routes]
    ADMIN[/admin<br/>static shell, JS app/]
  end
  subgraph Railway["Railway project"]
    API[Express API<br/>Node 22 · api.geminisoftware.mx]
    PG[(Postgres)]
    BUCKET[(Storage Bucket<br/>projects/ · backups/)]
    API --- PG
    API --- BUCKET
  end
  BROWSER[Visitor's browser] --> SITE
  BROWSER -->|forms, chat, search, images| API
  TEAM[Team] --> ADMIN -->|JWT| API
  SITE -->|build time: GET projects/services| API
  API --> GEMINI[Google Gemini API]
  API --> MAIL[Resend email API]
  API -. optional deploy hook .-> SITE
  GH[GitHub Actions CI] -.->|checks gate| API
  GH -.->|checks| SITE
```

| Component | Code | Runs on |
|---|---|---|
| Website | `gemini-astro/src/pages`, `components`, `scripts` | Vercel (static files + serverless functions) |
| Admin panel | `gemini-astro/src/pages/admin.astro`, `src/scripts/admin/*` | Vercel (static); talks to the API from the browser |
| API | `gemini-backend/src` | Railway, Docker image from `gemini-backend/Dockerfile` |
| Database | `gemini-backend/prisma/schema.prisma` | Railway Postgres |
| File storage | `gemini-backend/src/services/storage.ts` | Railway Storage Bucket (S3 API); a local folder in development |
| Uploaded images | `gemini-backend/src/routes/uploadRoutes.ts`, `services/uploads.ts` | Bucket `projects/`, streamed by the API at `/uploads/projects/...` |
| Backups | `gemini-backend/src/services/backup.ts`, `services/dataset.ts` | Bucket `backups/`, plus Railway's own Postgres backups |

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

**Emails** are built from the blocks in
`gemini-backend/src/services/emailTemplates.ts`, in the site's look: a dark
hero (eyebrow pill, headline with a colored name, key facts, pill buttons), a
light section with white cards, a dark footer. They are tables with inline
styles, so Gmail, Apple Mail and Outlook show them. Outlook for Windows shows
solid colors, without gradients or rounded corners. The logo and hero
backgrounds are PNG/JPG files in `gemini-astro/public/img/email/`, loaded from
`FRONTEND_URL`.

- **Phones:** columns wrap by themselves on a narrow screen, so the layout fits
  even in apps that drop the `<style>` block (Gmail with a non-Google account).
- **Dark mode:** Apple Mail, Outlook and Samsung Mail use the email's own dark
  version (the site's dark surfaces). Gmail recolors emails itself; white text
  on the hero is protected so it stays white in Gmail for iPhone. The
  comment at the top of `emailTemplates.ts` explains how.
- **Tests:** `emailTemplates.test.ts` checks that every visitor value is
  escaped and that every light surface has a dark-mode rule.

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

## A deploy of the API

1. Railway builds `gemini-backend/Dockerfile` once CI passed on the commit.
2. **Pre-deploy** (`npm run db:release`, separate container, same variables
   and private network): backs up every table to the bucket, then
   `prisma migrate deploy`. A failure stops the deploy; the old version keeps
   serving.
3. The new container starts `node dist/server.js`: seeds the first admin if
   missing, schedules daily backups, warms the AI catalog.
4. Railway calls `/api/health` (database query) and switches traffic once it
   answers 200. The old container gets `SIGTERM`: it finishes requests in
   flight and pending lead emails, then closes the database.

## Design decisions

| Decision | Reason |
|---|---|
| Railway (Postgres + Bucket) instead of Fly.io (SQLite on a volume) | Dashboard for logs, tables and files; managed database backups; deploys from GitHub without a CLI; migrations before traffic with automatic stop on failure. Moved December 2026. |
| Files behind a small `Storage` interface (`services/storage.ts`) | Same code for the bucket (production) and a folder (development, tests). The bucket is private: the API streams images with a one-year cache, so their URLs (`/uploads/projects/...`) never changed. |
| Backups as JSON (`services/dataset.ts`) | Portable between databases (it moved the SQLite data to Postgres), readable, restorable into any copy of the schema, checked in CI on every push. On the Hobby plan they are the only backups (Railway's database backups need Pro). |
| One `PrismaClient` (`src/lib/prisma.ts`) | Each client opens its own connection pool. |
| Prisma CLI in `dependencies` | The pre-deploy step runs `prisma migrate deploy` from the image; with the CLI pruned, `npx` would download the latest major version, which is not compatible. |
| React only for chat and search, loaded on intent | Keeps the initial JS small (~10 KB gzipped). The three.js hero loads after the page. |
| Streaming chat over SSE | Text appears as it is written instead of after the whole answer (first words after ~2 s in testing). |
| Lead analysis in the background | Never slows the reply; structured JSON from the model, keyword heuristic as fallback. |
| Model chain with fallback | Google retires model versions. The code used `gemini-2.0-flash`, which the API no longer offers (checked 2026-12-01), so every chat reply had become a canned keyword answer without anyone noticing. |
