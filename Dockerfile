FROM node:22-bookworm-slim AS pnpm-base
WORKDIR /app
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable && corepack prepare pnpm@10.33.0 --activate

FROM pnpm-base AS builder
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY patches ./patches
COPY apps/server/package.json ./apps/server/package.json
COPY apps/web/package.json ./apps/web/package.json
COPY packages/db/package.json ./packages/db/package.json
COPY packages/i18n/package.json ./packages/i18n/package.json
COPY packages/labels/package.json ./packages/labels/package.json
COPY packages/session/package.json ./packages/session/package.json
COPY packages/sync/package.json ./packages/sync/package.json
COPY packages/tokens/package.json ./packages/tokens/package.json
RUN pnpm install --frozen-lockfile --filter @hum/server... --filter @hum/web... --filter @hum/db...
COPY apps/server ./apps/server
COPY apps/web ./apps/web
COPY packages ./packages
RUN pnpm build

FROM pnpm-base AS prod-deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches ./patches
COPY apps/server/package.json ./apps/server/package.json
COPY packages/db/package.json ./packages/db/package.json
COPY packages/i18n/package.json ./packages/i18n/package.json
COPY packages/labels/package.json ./packages/labels/package.json
COPY packages/session/package.json ./packages/session/package.json
COPY packages/sync/package.json ./packages/sync/package.json
COPY packages/tokens/package.json ./packages/tokens/package.json
RUN pnpm install --prod --frozen-lockfile --filter @hum/server... --filter @hum/db...

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production \
  HOST=0.0.0.0 \
  PORT=4000

COPY --chown=node:node --from=prod-deps /app/package.json /app/pnpm-workspace.yaml ./
COPY --chown=node:node --from=prod-deps /app/node_modules ./node_modules
COPY --chown=node:node --from=prod-deps /app/apps/server/package.json ./apps/server/package.json
COPY --chown=node:node --from=prod-deps /app/apps/server/node_modules ./apps/server/node_modules
COPY --chown=node:node --from=prod-deps /app/packages/db/node_modules ./packages/db/node_modules
COPY --chown=node:node --from=prod-deps /app/packages/labels/node_modules ./packages/labels/node_modules
COPY --chown=node:node --from=prod-deps /app/packages/session/node_modules ./packages/session/node_modules
COPY --chown=node:node --from=prod-deps /app/packages/sync/node_modules ./packages/sync/node_modules

COPY --chown=node:node --from=builder /app/apps/server/dist ./apps/server/dist
COPY --chown=node:node --from=builder /app/apps/server/data ./apps/server/data
COPY --chown=node:node --from=builder /app/apps/web/dist ./apps/web/dist

COPY --chown=node:node --from=builder /app/packages/db/package.json ./packages/db/package.json
COPY --chown=node:node --from=builder /app/packages/db/src ./packages/db/src
COPY --chown=node:node --from=builder /app/packages/db/migrations ./packages/db/migrations

COPY --chown=node:node --from=builder /app/packages/i18n/package.json ./packages/i18n/package.json
COPY --chown=node:node --from=builder /app/packages/i18n/src ./packages/i18n/src

COPY --chown=node:node --from=builder /app/packages/labels/package.json ./packages/labels/package.json
COPY --chown=node:node --from=builder /app/packages/labels/src ./packages/labels/src
COPY --chown=node:node --from=builder /app/packages/labels/fonts ./packages/labels/fonts

COPY --chown=node:node --from=builder /app/packages/session/package.json ./packages/session/package.json
COPY --chown=node:node --from=builder /app/packages/session/src ./packages/session/src

COPY --chown=node:node --from=builder /app/packages/sync/package.json ./packages/sync/package.json
COPY --chown=node:node --from=builder /app/packages/sync/src ./packages/sync/src

COPY --chown=node:node --from=builder /app/packages/tokens/package.json ./packages/tokens/package.json
COPY --chown=node:node --from=builder /app/packages/tokens/src ./packages/tokens/src

ARG HUM_RELEASE_VERSION=""
ARG HUM_RELEASE_REVISION=""
ARG HUM_RELEASE_CREATED=""
LABEL org.opencontainers.image.title="Hum" \
  org.opencontainers.image.description="Hum CMMS server and web application" \
  org.opencontainers.image.source="https://github.com/akinduroifedayo/hum" \
  org.opencontainers.image.version="${HUM_RELEASE_VERSION}" \
  org.opencontainers.image.revision="${HUM_RELEASE_REVISION}" \
  org.opencontainers.image.created="${HUM_RELEASE_CREATED}"
ENV HUM_VERSION="${HUM_RELEASE_VERSION}"

USER node
EXPOSE 4000
CMD ["node", "apps/server/dist/index.js"]
