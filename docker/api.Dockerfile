FROM node:22.22.0-bookworm-slim AS build
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable && corepack prepare pnpm@11.19.0 --activate
WORKDIR /workspace
COPY . .
RUN --mount=type=cache,id=accesspulse-pnpm,target=/pnpm/store pnpm install --frozen-lockfile --fetch-timeout=300000 --network-concurrency=4
RUN DATABASE_URL=postgresql://build:build@127.0.0.1:5432/build pnpm db:generate && pnpm --filter @accesspulse/shared build && pnpm --filter @accesspulse/db build && pnpm --filter @accesspulse/storage build && pnpm --filter @accesspulse/api build
RUN pnpm --filter @accesspulse/api deploy --prod --legacy /out/api

FROM build AS migrate
CMD ["pnpm", "db:migrate:deploy"]

FROM node:22.22.0-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out/api/ ./
USER node
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 CMD ["node", "-e", "fetch('http://127.0.0.1:4000/health/live').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"]
CMD ["node", "dist/main.js"]
