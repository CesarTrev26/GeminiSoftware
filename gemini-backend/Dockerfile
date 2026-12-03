# Gemini Software API image. Railway builds it from this folder on every push
# to main; it works the same with plain Docker. See docs/DEPLOYMENT.md.
#
# Migrations are not run here: Railway's pre-deploy command
# (`npm run db:release`) applies them before the new version gets traffic.

FROM node:22-slim AS base
# OpenSSL for the Prisma engines, CA certificates for SMTP, S3 and the Gemini API
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app

# ---------- build ----------
FROM base AS build
COPY package*.json ./
COPY prisma ./prisma
RUN npm ci --include=dev
COPY . .
RUN npm run build \
  && npm prune --omit=dev

# ---------- runtime ----------
FROM base
# Railway passes RAILWAY_GIT_COMMIT_SHA at runtime, which the API shows as its
# version. APP_VERSION (empty by default, so it does not hide that) is for
# other hosts: docker build --build-arg APP_VERSION=<sha>
ARG APP_VERSION=
ENV NODE_ENV=production \
    APP_VERSION=$APP_VERSION

COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/prisma ./prisma

# Never run as root. ./uploads is only used without a bucket (plain Docker).
RUN mkdir -p uploads && chown node:node uploads
USER node

EXPOSE 3001

# Railway uses the healthcheck path set on the service; this one is for plain Docker
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s \
  CMD node -e "require('http').get('http://localhost:' + (process.env.PORT || 3001) + '/health', (r) => process.exit(r.statusCode === 200 ? 0 : 1)).on('error', () => process.exit(1))"

CMD ["node", "dist/server.js"]
