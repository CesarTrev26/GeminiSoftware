# Archive

Superseded documents and scripts, kept for reference. **Do not follow them for
new deploys**: the current process is in [../DEPLOYMENT.md](../DEPLOYMENT.md).

| File | What it was | Replaced by |
|---|---|---|
| `CLOUD_DEPLOYMENT.md` | First Vercel + Fly.io + Cloudflare setup guide (January 2026). Its Fly secret names (`EMAIL_USER`, `EMAIL_PASS`, `CORS_ORIGINS`) did not match what the code read; the API now accepts both. | [DEPLOYMENT.md](../DEPLOYMENT.md), [CONFIGURATION.md](../CONFIGURATION.md) |
| `DEPLOYMENT_CHECKLIST.md` | Pre-launch checklist for VPS / Railway / Render hosting. | [DEPLOYMENT.md](../DEPLOYMENT.md) |
| `deploy.sh`, `ecosystem.config.js`, `nginx.conf` | Build-on-the-server deploy over SSH with PM2 and nginx. | GitHub Actions + Fly.io + Vercel |
| `RESPONSIVE-IMAGES.md` | Notes on the old `ResponsiveImage` component, since removed. | [FRONTEND.md](../FRONTEND.md) (Images) |
