FROM node:22.22.0-bookworm-slim AS build
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable && corepack prepare pnpm@11.19.0 --activate
WORKDIR /workspace
COPY . .
RUN --mount=type=cache,id=accesspulse-pnpm,target=/pnpm/store pnpm install --frozen-lockfile --fetch-timeout=300000 --network-concurrency=4
RUN DATABASE_URL=postgresql://build:build@127.0.0.1:5432/build pnpm db:generate && pnpm --filter @accesspulse/shared build && pnpm --filter @accesspulse/db build && pnpm --filter @accesspulse/storage build && pnpm --filter @accesspulse/worker build
RUN pnpm --filter @accesspulse/worker deploy --prod --legacy /out/worker
RUN pnpm --filter @accesspulse/db deploy --prod --legacy /out/internal/db && \
    pnpm --filter @accesspulse/shared deploy --prod --legacy /out/internal/shared && \
    pnpm --filter @accesspulse/storage deploy --prod --legacy /out/internal/storage
RUN rm -f /out/worker/node_modules/@accesspulse/db /out/worker/node_modules/@accesspulse/shared /out/worker/node_modules/@accesspulse/storage && \
    mkdir -p /out/worker/node_modules/@accesspulse/db /out/worker/node_modules/@accesspulse/shared /out/worker/node_modules/@accesspulse/storage && \
    cp packages/db/package.json /out/worker/node_modules/@accesspulse/db/ && \
    cp -R packages/db/dist packages/db/generated /out/worker/node_modules/@accesspulse/db/ && \
    cp -R /out/internal/db/node_modules /out/worker/node_modules/@accesspulse/db/ && \
    cp packages/shared/package.json /out/worker/node_modules/@accesspulse/shared/ && \
    cp -R packages/shared/dist /out/worker/node_modules/@accesspulse/shared/ && \
    cp -R /out/internal/shared/node_modules /out/worker/node_modules/@accesspulse/shared/ && \
    cp packages/storage/package.json /out/worker/node_modules/@accesspulse/storage/ && \
    cp -R packages/storage/dist /out/worker/node_modules/@accesspulse/storage/ && \
    cp -R /out/internal/storage/node_modules /out/worker/node_modules/@accesspulse/storage/

FROM node:22.22.0-bookworm-slim AS runtime
ENV NODE_ENV=production
ENV WORKER_READINESS_FILE=/tmp/accesspulse-worker-ready
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
ENV CHROME_DEVEL_SANDBOX=/usr/local/sbin/chrome-devel-sandbox
WORKDIR /app
COPY --from=build --chown=node:node /out/worker/ ./
ARG PLAYWRIGHT_BROWSER_CACHE_BUST=1
RUN mkdir -p /ms-playwright && npx playwright install --with-deps chromium && \
    sandbox_path="$(find /ms-playwright -name chrome_sandbox -print -quit)" && \
    test -n "$sandbox_path" && chown root:root "$sandbox_path" && chmod 4755 "$sandbox_path" && \
    ln -s "$sandbox_path" /usr/local/sbin/chrome-devel-sandbox && \
    chown -R node:node /ms-playwright && apt-get update && apt-get upgrade -y && \
    rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/pnpm \
      /usr/local/bin/yarn /usr/local/bin/yarnpkg /var/lib/apt/lists/*
USER node
HEALTHCHECK --interval=15s --timeout=3s --start-period=30s --retries=3 CMD ["node", "dist/healthcheck.js"]
CMD ["node", "dist/main.js"]
