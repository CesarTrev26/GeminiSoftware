# API reference

Base URL: `https://api.geminisoftware.mx/api` (production, Railway),
`http://localhost:3001/api` (local).

## Conventions

- JSON in and out (`Content-Type: application/json`), bodies up to 2 MB.
- Success: `{ "success": true, "data": …, "pagination"?: { total, page, pages } }`.
- Error: `{ "success": false, "message": "texto para mostrar" }` with a 4xx/5xx
  status. Quote endpoints also include `error` for older clients.
- **Auth**: `Authorization: Bearer <token>` from `POST /auth/login`. Roles:
  `ADMIN` (everything) and `EDITOR` (everything except deleting projects,
  services, contacts and conversations, backups and email tests).
  401 = no/expired token, 403 = role not allowed.
- **Rate limits** (per IP, `RateLimit-*` headers, 429 when exceeded):

| Scope | Limit |
|---|---|
| All `/api` routes | 500 / 15 min |
| `POST /auth/login` | 10 failed attempts / 15 min |
| `POST /contacts`, `POST /quotes`, `POST /ai/chat/intake` | 10 / hour, counted together |
| `POST /ai/chat`, `POST /ai/chat/stream` | 40 / 10 min |
| `POST /ai/search` | 60 / min |

## Health

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/health` (also served without `/api`) | — | `200 {status:"ok"\|"degraded", database:"ok", migrations, version, uptimeSeconds}`; `503` when the database cannot be queried. `migrations` is `ok`, `baselined`, `failed`, `skipped` or `not-run` (local). |

## Auth

| Method | Path | Auth | Body → result |
|---|---|---|---|
| POST | `/auth/login` | — | `{email, password}` → `{token, user:{id,email,name,role}}` |
| GET | `/auth/me` | any | current user |
| PUT | `/auth/password` | any | `{currentPassword, newPassword}` (8+ chars); 401 if the current one is wrong |

## Projects

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/projects` | — | Published projects, featured first, then `order`. With a valid token: drafts too. Query: `category`, `featured=true`, `limit`, `page`. |
| GET | `/projects/categories` | — | Distinct categories of published projects |
| GET | `/projects/:slug` | — | One published project (slug or id) with images; 404 otherwise |
| POST | `/projects` | ADMIN, EDITOR | Create. Required: `title`, `category`, `description`. Optional: `slug`, `subtitle`, `client`, `longDescription` (JSON blocks), `tags[]`, `results[{value,label}]`, `images[{url,alt,caption}]`, `year`, `duration`, `website`, `projectType`, `inProgress`, `featured`, `published`, `order`. |
| PUT | `/projects/:id` | ADMIN, EDITOR | Partial update. `images` replaces the whole gallery (removed files are deleted from disk). The slug only changes when `slug` is sent. |
| DELETE | `/projects/:id` | ADMIN | Deletes the project, its image rows and unused image files |
| POST | `/projects/:id/images` | ADMIN, EDITOR | Add one image `{url, alt, caption, order}` |
| DELETE | `/projects/images/:imageId` | ADMIN, EDITOR | Remove one image row |

Every create/update/delete refreshes the assistant's catalog and, when
configured, schedules a site rebuild.

## Services

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/services` | — | Published services by `order`; drafts too with a valid token |
| GET | `/services/:slug` | — | One service |
| POST | `/services` | ADMIN, EDITOR | `{title, description, slug?, icon?, features?, published?, order?}`; `features` as an array or JSON string. 409 if the slug exists. |
| PUT | `/services/:id` | ADMIN, EDITOR | Partial update |
| DELETE | `/services/:id` | ADMIN | |

## Contact form

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/contacts` | — | `{name, email, message, phone?, service?}` (limits: 120 / 254 / 5,000 / 40 / 120 chars). 201 immediately; team notification and visitor confirmation are emailed in the background. |
| GET | `/contacts` | ADMIN, EDITOR | Newest first. Query: `status`, `limit` (≤100), `page`. |
| PUT | `/contacts/:id` | ADMIN, EDITOR | `{status?, notes?, assignedToId?}`; status must be a [valid value](DATABASE.md#status-values) |
| DELETE | `/contacts/:id` | ADMIN | |

## Quote questionnaire

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/quotes` | — | Required `companyName`, `businessType`. Text answers: `websiteGoal, platform, platformReason, hasDesign, inspirationUrls, pageCount, customPages, customFeatures, productCount, contentProvider, supportPeriod, launchDate, budget, additionalInfo, contactEmail, contactPhone`. Lists (array, JSON or comma text): `visualIdentity, pages, features, storeFeatures`. Yes/no (`"Sí"`/`"No"`): `hasStore, needsTraining`. Returns `{success, id}`; the team email goes out in the background. |
| GET | `/quotes` | ADMIN, EDITOR | Query: `status`, `limit` (≤100), `page` |
| GET | `/quotes/:id` | ADMIN, EDITOR | `{success, data}` |
| PATCH | `/quotes/:id` | ADMIN, EDITOR | `{status?, notes?, quotedAmount? (number ≥ 0 or null), assignedToId?}` |
| DELETE | `/quotes/:id` | ADMIN, EDITOR | |

## Image uploads

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/upload` | ADMIN, EDITOR | `multipart/form-data`, field `image` (JPG, PNG, GIF, WebP; ≤ 5 MB; 413 if bigger). Writes WebP variants at 400/800/1200/1920 px (EXIF rotation applied). → `{url, responsive:{sm, md, lg, original}}` with paths like `/uploads/projects/<name>-<time>-<rand>.webp` |
| DELETE | `/upload/:filename` | ADMIN, EDITOR | Deletes a file and its variants |
| GET | `/uploads/projects/<file>` (no `/api`) | — | The files, streamed from the bucket; cached for a year (names are unique), `ETag` / `304` supported. Nothing outside `projects/` is served. |

## AI assistant

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/ai/chat` | — | `{message (≤2,000), sessionId ([A-Za-z0-9_-]{8,100})}` → `{message, projects?:[{slug,title,category,description}], actions?:[{type:"link"\|"whatsapp", label, href}], sessionId, isAI}` |
| POST | `/ai/chat/stream` | — | Same body; answers with Server-Sent Events (below) |
| POST | `/ai/chat/intake` | — | The form before the first message: `{sessionId, name, phone, interest}` → `{sessionId, name, interest}` (name as stored). 400 with a message for the visitor when a field is wrong (rules and interest list in [AI.md](AI.md#the-form-before-chatting)). Emails the team once per person, in the background. |
| GET | `/ai/history/:sessionId` | — | Last 50 messages of that session (`projects` as cards) |
| POST | `/ai/search` | — | `{query}` → `{projects, message?}`. Keyword search over the published portfolio; no AI call. |
| GET | `/ai/status` | ADMIN, EDITOR | Model, last success/error, last 7 days usage |
| GET | `/ai/conversations` | ADMIN, EDITOR | Query: `status`, `limit` (≤200), `page`. Each item includes `leadScore`, `leadSummary`, `interests`, contact fields, `visitorInterest` and `intakeAt` (from the chat's form), `messageCount`, `lastMessage`. |
| GET | `/ai/conversations/:id` | ADMIN, EDITOR | Full transcript (assistant messages include `model`, `latencyMs`) |
| PATCH | `/ai/conversations/:id` | ADMIN, EDITOR | `{status?, notes?}` |
| DELETE | `/ai/conversations/:id` | ADMIN | |
| GET | `/ai/test-email` | ADMIN | Verifies the SMTP connection |

### Streaming format

`POST /ai/chat/stream` returns `Content-Type: text/event-stream`:

```
event: start
data: {"sessionId":"session_…"}

event: delta
data: {"text":"En Gemini Software "}

event: delta
data: {"text":"ofrecemos…"}

event: done
data: {"message":"<full reply>","projects":[…],"actions":[…],"sessionId":"…","isAI":true}
```

`event: error` with `{message}` replaces `done` on failure. Validation errors
(bad session id, empty or long message) come back as normal JSON 400 before
the stream starts. The full text of `done.message` equals the concatenated
deltas; clients should render `done` as the final version.

## Admin overview

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/stats` | ADMIN, EDITOR | Counts: projects (total/published/featured/in progress), services, and contacts/quotes/conversations by status |
| GET | `/system/status` | ADMIN, EDITOR | Version, uptime, database (engine, size, last migration), backups, uploads (`storage`: `bucket` or `disk`, files, bytes), email, site rebuild and AI state |
| POST | `/system/backup` | ADMIN | Creates a database backup now |
| POST | `/system/test-email` | ADMIN | Opens an SMTP session to check credentials |
