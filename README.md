# Gemini Software

Website, admin panel and API of [Gemini Software](https://geminisoftware.mx), a software studio in Monterrey, México.

| Part | Folder | Stack | Hosted on |
|---|---|---|---|
| Website + admin panel | [`gemini-astro/`](gemini-astro) | Astro 5, React 19 (chat and search only), Tailwind, three.js | Vercel |
| API | [`gemini-backend/`](gemini-backend) | Node 22, Express, Prisma 5, SQLite, Google Gemini | Fly.io (`gemini-backend`, volume at `/data`) |

```mermaid
flowchart LR
  V[Visitor] --> W[Website<br/>Vercel]
  A[Team] --> P[Admin panel<br/>/admin]
  W -->|build time + browser| API[API<br/>Fly.io]
  P --> API
  API --> DB[(SQLite<br/>/data volume)]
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
# API: http://localhost:3001
cd gemini-backend
cp .env.example .env          # then fill JWT_SECRET, ADMIN_PASSWORD, GEMINI_API_KEY…
npm install
npx prisma migrate deploy     # creates prisma/dev.db
npm run dev

# Website: http://localhost:4321 (admin panel at /admin)
cd gemini-astro
cp .env.example .env
npm install
npm run dev
```

In VS Code, **Tasks: Run Task → Start Both Servers** does the same.

> The website talks to the API on `localhost:3001`. To see production data,
> start it with `PUBLIC_API_URL=https://gemini-backend.fly.dev/api npm run dev`, but
> do not send the contact form, quote form or chat from there: they write to the
> production database, send real email and call the paid AI model.

## Everyday commands

| Where | Command | What it does |
|---|---|---|
| backend | `npm run dev` | API with reload on save |
| backend | `npm test` | Unit tests (node:test) |
| backend | `npm run lint` · `npm run type-check` | Static checks |
| backend | `npm run db:migrate -- --name <change>` | New migration after editing `prisma/schema.prisma` |
| backend | `npm run db:backup` | Snapshot of the local database into `backups/` |
| frontend | `npm run dev` | Website with hot reload |
| frontend | `npm run build` | Lint + type-check + production build |

## Deploying

Pushing to `main` runs CI. Backend changes deploy to Fly.io automatically from
GitHub Actions; the website deploys through Vercel's Git integration. One-time
setup and rollbacks: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Security notes

- This repository is **public**. Never commit `.env` files, `secrets.txt`,
  database files or passwords. Production secrets live in Fly.io
  (`fly secrets`) and Vercel.
- Earlier versions of this README and `prisma/seed.ts` contained the admin
  password. If the production admin still uses it, change it in the admin panel
  (**Cambiar contraseña**) and set a new `ADMIN_PASSWORD` secret.
