FROM node:22.22.0-bookworm-slim AS build
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable && corepack prepare pnpm@11.19.0 --activate
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /workspace
COPY . .
RUN --mount=type=cache,id=accesspulse-pnpm,target=/pnpm/store pnpm install --frozen-lockfile --fetch-timeout=300000 --network-concurrency=4
RUN DATABASE_URL=postgresql://build:build@127.0.0.1:5432/build pnpm db:generate && pnpm --filter @accesspulse/shared build && pnpm --filter @accesspulse/db build && pnpm --filter @accesspulse/storage build && pnpm --filter @accesspulse/api build
RUN pnpm --filter @accesspulse/api deploy --prod --legacy /out/api
RUN pnpm --filter @accesspulse/db deploy --prod --legacy /out/internal/db && \
    pnpm --filter @accesspulse/shared deploy --prod --legacy /out/internal/shared && \
    pnpm --filter @accesspulse/storage deploy --prod --legacy /out/internal/storage
RUN pnpm --filter @accesspulse/db deploy --prod --legacy /out/migrate && \
    cp pnpm-workspace.yaml /out/migrate/ && \
    pnpm --dir /out/migrate add --workspace-root --prod --allow-build=prisma --allow-build=@prisma/engines prisma@7.9.1 dotenv@17.4.2 && \
    cp -R packages/db/prisma packages/db/prisma.config.ts /out/migrate/
RUN rm -f /out/api/node_modules/@accesspulse/db /out/api/node_modules/@accesspulse/shared /out/api/node_modules/@accesspulse/storage && \
    mkdir -p /out/api/node_modules/@accesspulse/db /out/api/node_modules/@accesspulse/shared /out/api/node_modules/@accesspulse/storage && \
    cp packages/db/package.json /out/api/node_modules/@accesspulse/db/ && \
    cp -R packages/db/dist packages/db/generated /out/api/node_modules/@accesspulse/db/ && \
    cp -R /out/internal/db/node_modules /out/api/node_modules/@accesspulse/db/ && \
    cp packages/shared/package.json /out/api/node_modules/@accesspulse/shared/ && \
    cp -R packages/shared/dist /out/api/node_modules/@accesspulse/shared/ && \
    cp -R /out/internal/shared/node_modules /out/api/node_modules/@accesspulse/shared/ && \
    cp packages/storage/package.json /out/api/node_modules/@accesspulse/storage/ && \
    cp -R packages/storage/dist /out/api/node_modules/@accesspulse/storage/ && \
    cp -R /out/internal/storage/node_modules /out/api/node_modules/@accesspulse/storage/

FROM node:22.22.0-bookworm-slim AS migrate
ENV NODE_ENV=production
WORKDIR /migration
COPY --from=build --chown=node:node /out/migrate/ ./
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl && \
    apt-get upgrade -y && \
    rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/pnpm \
      /usr/local/bin/yarn /usr/local/bin/yarnpkg /var/lib/apt/lists/*
USER node
CMD ["node", "node_modules/prisma/build/index.js", "migrate", "deploy"]

FROM node:22.22.0-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out/api/ ./
RUN apt-get update && apt-get upgrade -y && \
    rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/pnpm \
      /usr/local/bin/yarn /usr/local/bin/yarnpkg /var/lib/apt/lists/*
USER node
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 CMD ["node", "-e", "fetch('http://127.0.0.1:4000/health/live').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"]
CMD ["node", "dist/main.js"]
