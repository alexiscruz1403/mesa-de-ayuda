# syntax=docker/dockerfile:1.7
# Production images of the monorepo. Targets: api, migrate (migrations and seed) and web.
# Build context: the repo root.

FROM node:22.20-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN apt-get update && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/* && corepack enable
WORKDIR /repo

# ── Build the whole monorepo ─────────────────────────────────────────────
FROM base AS build
COPY . .
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile
# prisma generate reads the URL from prisma.config.ts; the build never connects to a database
ENV DATABASE_URL=postgresql://build:build@localhost:5432/build
# Next fixes its /api and /socket.io rewrites at build time (internal Docker network address)
ARG API_URL=http://soporte-api:4000
ENV API_URL=$API_URL TURBO_TELEMETRY_DISABLED=1 NEXT_TELEMETRY_DISABLED=1
RUN pnpm turbo run build --filter=@helpdesk/api --filter=@helpdesk/web
# API package with only its production dependencies
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm --filter @helpdesk/api deploy --prod /out/api

# ── API (Express + Socket.IO + jobs, one instance) ───────────────────────
FROM node:22.20-bookworm-slim AS api
ENV NODE_ENV=production PORT=4000
WORKDIR /app
COPY --from=build --chown=node:node /out/api ./
USER node
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:4000/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/server.js"]

# ── Migrations and seed (uses the workspace Prisma CLI and tsx) ──────────
FROM build AS migrate
ENV NODE_ENV=production
WORKDIR /repo/apps/api
USER node
CMD ["pnpm", "exec", "prisma", "migrate", "deploy"]

# ── Web (Next.js standalone) ─────────────────────────────────────────────
FROM node:22.20-bookworm-slim AS web
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY --from=build --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=node:node /repo/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:3000/login').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/web/server.js"]
