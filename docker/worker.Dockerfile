FROM node:22.22.0-bookworm-slim AS build
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable && corepack prepare pnpm@11.19.0 --activate
WORKDIR /workspace
COPY . .
RUN --mount=type=cache,id=accesspulse-pnpm,target=/pnpm/store pnpm install --frozen-lockfile --fetch-timeout=300000 --network-concurrency=4
RUN DATABASE_URL=postgresql://build:build@127.0.0.1:5432/build pnpm db:generate && pnpm --filter @accesspulse/shared build && pnpm --filter @accesspulse/db build && pnpm --filter @accesspulse/storage build && pnpm --filter @accesspulse/worker build
RUN pnpm --filter @accesspulse/worker deploy --prod --legacy /out/worker

FROM node:22.22.0-bookworm-slim AS runtime
ENV NODE_ENV=production
ENV WORKER_READINESS_FILE=/tmp/accesspulse-worker-ready
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
ENV CHROME_DEVEL_SANDBOX=/usr/local/sbin/chrome-devel-sandbox
WORKDIR /app
COPY --from=build --chown=node:node /out/worker/ ./
ARG PLAYWRIGHT_BROWSER_CACHE_BUST=1
RUN mkdir -p /ms-playwright && npx playwright install --with-deps chromium && sandbox_path="$(find /ms-playwright -name chrome_sandbox -print -quit)" && test -n "$sandbox_path" && chown root:root "$sandbox_path" && chmod 4755 "$sandbox_path" && ln -s "$sandbox_path" /usr/local/sbin/chrome-devel-sandbox && chown -R node:node /ms-playwright && rm -rf /var/lib/apt/lists/*
USER node
HEALTHCHECK --interval=15s --timeout=3s --start-period=30s --retries=3 CMD ["node", "dist/healthcheck.js"]
CMD ["node", "dist/main.js"]
