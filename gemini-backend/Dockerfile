# Gemini Software API image (Fly.io). See docs/DEPLOYMENT.md.

FROM node:22-slim AS base
# OpenSSL for the Prisma engines, CA certificates for SMTP and the Gemini API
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
ARG APP_VERSION=dev
ENV NODE_ENV=production \
    APP_VERSION=$APP_VERSION \
    DATA_DIR=/data

COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/prisma ./prisma
COPY docker-entrypoint.sh ./docker-entrypoint.sh
# Strip Windows line endings in case the file was edited on Windows
RUN sed -i 's/\r$//' docker-entrypoint.sh && chmod +x docker-entrypoint.sh

EXPOSE 3001

# Fly.io uses the [[http_service.checks]] in fly.toml; this one is for local Docker
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s \
  CMD node -e "require('http').get('http://localhost:3001/health', (r) => process.exit(r.statusCode === 200 ? 0 : 1)).on('error', () => process.exit(1))"

CMD ["./docker-entrypoint.sh"]
