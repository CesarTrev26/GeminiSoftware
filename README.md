# Gemini Software

Website, admin panel and API of [Gemini Software](https://geminisoftware.mx), a software studio in Monterrey, México.

| Part | Folder | Stack | Hosted on |
|---|---|---|---|
| Website + admin panel | [`gemini-astro/`](gemini-astro) | Astro 5, React 19 (chat and search only), Tailwind, three.js | Vercel |
| API | [`gemini-backend/`](gemini-backend) | Node 22, Express, Prisma 5, PostgreSQL, Google Gemini | Railway (API + Postgres + Storage Bucket), `api.geminisoftware.mx` |

```mermaid
flowchart LR
  V[Visitor] --> W[Website<br/>Vercel]
  A[Team] --> P[Admin panel<br/>/admin]
  W -->|build time + browser| API[API<br/>Railway]
  P --> API
  API --> DB[(PostgreSQL<br/>Railway)]
  API --> B[(Bucket<br/>images · backups)]
  API --> AI[Google Gemini]
  API --> M[Hostinger SMTP]
```

## Documentation

| Read this | For |
|---|---|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How the pieces fit, request flows, design decisions |
| [docs/FRONTEND.md](docs/FRONTEND.md) | Website structure, design system, 3D, performance rules |
| [docs/ADMIN.md](docs/ADMIN.md) | Using and extending the admin panel |
| [docs/API.md](docs/API.md) | Every endpoint, auth, rate limits, response shapes |
| [docs/DATABASE.md](docs/DATABASE.md) | Schema, migrations, backups and restores |
| [docs/AI.md](docs/AI.md) | The chat assistant, lead scoring, models and costs |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | CI/CD, first-time setup, rollbacks |
| [docs/CONFIGURATION.md](docs/CONFIGURATION.md) | All environment variables |
| [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) | Known errors and how to fix them |

## Run it locally

Requirements: Node.js 22 (see [`.nvmrc`](.nvmrc)) and npm.

```bash
# Database: PostgreSQL on localhost:5434, no install needed (keep it running)
cd gemini-backend
npm install
npm run db:dev

# API: http://localhost:3001 (second terminal)
cd gemini-backend
cp .env.example .env          # then fill JWT_SECRET, ADMIN_PASSWORD, GEMINI_API_KEY…
npx prisma migrate deploy     # first time: creates the database and tables
npm run dev

# Website: http://localhost:4321 (admin panel at /admin)
cd gemini-astro
cp .env.example .env
npm install
npm run dev
```

In VS Code, **Tasks: Run Task → Start Both Servers** does the same (database
included).

> The website talks to the API on `localhost:3001`. To work with real content,
> download a backup from the Railway bucket and load it locally
> (`npm run db:restore -- <file>`). Pointing the local site at the production
> API (`PUBLIC_API_URL=https://api.geminisoftware.mx/api`) also works, but then
> the contact form, quote form and chat write to the production database, send
> real email and call the paid AI model.

## Everyday commands

| Where | Command | What it does |
|---|---|---|
| backend | `npm run dev` | API with reload on save |
| backend | `npm test` | Unit tests (node:test) |
| backend | `npm run lint` · `npm run type-check` | Static checks |
| backend | `npm run db:dev` | Local PostgreSQL (port 5434) |
| backend | `npm run db:migrate -- --name <change>` | New migration after editing `prisma/schema.prisma` |
| backend | `npm run db:studio` | Browse and edit the local database |
| backend | `npm run db:backup` · `npm run db:restore -- <file>` | Back up the local database to `uploads/backups/` · load a backup |
| frontend | `npm run dev` | Website with hot reload |
| frontend | `npm run build` | Lint + type-check + production build |

## Deploying

Pushing to `main` runs CI. Once it passes, Railway deploys backend changes
(migrations first) and Vercel deploys the website. No CLI or SSH involved.
One-time setup and rollbacks: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Security notes

- This repository is **public**. Never commit `.env` files, `secrets.txt`,
  database files, backups or passwords. Production secrets live in Railway
  (service variables) and Vercel.
- Earlier versions of this README and `prisma/seed.ts` contained the admin
  password. If the production admin still uses it, change it in the admin panel
  (**Cambiar contraseña**) and set a new `ADMIN_PASSWORD` secret.
