import { createDatabaseClient } from '@accesspulse/db';
import { SCAN_QUEUE_NAME, SCAN_QUEUE_POLICY, scanJobSchema } from '@accesspulse/shared';
import { rm, writeFile } from 'node:fs/promises';
import { Worker } from 'bullmq';
import { S3ArtifactStorage } from '@accesspulse/storage';

import { ArtifactRetentionCleaner } from './artifact-retention.js';
import { DatabaseArtifactEntitlementResolver } from './artifact-entitlements.js';
import { ArtifactWriter } from './artifact-writer.js';
import { parseWorkerEnvironment } from './config.js';
import { ScanProcessor } from './scan-processor.js';

function bootstrap(): void {
  const environment = parseWorkerEnvironment(process.env);
  const redisUrl = new URL(environment.REDIS_URL);
  const database = createDatabaseClient(environment.DATABASE_URL);
  const storage = new S3ArtifactStorage({
    endpoint: environment.S3_ENDPOINT,
    region: environment.S3_REGION,
    bucket: environment.S3_BUCKET,
    accessKeyId: environment.S3_ACCESS_KEY_ID,
    secretAccessKey: environment.S3_SECRET_ACCESS_KEY,
    forcePathStyle: environment.S3_FORCE_PATH_STYLE,
  });
  const artifactEntitlements = new DatabaseArtifactEntitlementResolver(database, {
    maximumBytes: environment.ARTIFACT_MAX_BYTES,
    organizationQuotaBytes: environment.ARTIFACT_ORG_QUOTA_BYTES,
    retentionDays: environment.ARTIFACT_RETENTION_DAYS,
  });
  const artifactWriter = new ArtifactWriter(database, storage, artifactEntitlements);
  const processor = new ScanProcessor(
    database,
    undefined,
    environment.ORCHESTRATION_LEASE_MS,
    undefined,
    undefined,
    artifactWriter,
  );
  const retention = new ArtifactRetentionCleaner(database, storage);
  const retentionTimer = setInterval(
    () => void retention.runOnce().catch(() => undefined),
    60 * 60 * 1_000,
  );
  retentionTimer.unref();
  setTimeout(() => void retention.runOnce().catch(() => undefined), 5_000).unref();

  const redisConnectionOptions = {
    host: redisUrl.hostname,
    port: Number(redisUrl.port || 6379),
    username: redisUrl.username || undefined,
    password: redisUrl.password || undefined,
    tls: redisUrl.protocol === 'rediss:' ? {} : undefined,
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
    keepAlive: 30_000,
    connectTimeout: 10_000,
    family: 4,
    retryStrategy: (times: number) => Math.min(times * 200, 5_000),
    reconnectOnError: (err: Error) => {
      const targetErrors = ['READONLY', 'ECONNRESET', 'ETIMEDOUT', 'Connection is closed'];
      return targetErrors.some((target) => err.message.includes(target));
    },
  };

  const worker = new Worker(
    SCAN_QUEUE_NAME,
    async (job) => {
      const payload = scanJobSchema.parse(job.data);
      return processor.process(payload, job.id ?? `scan-${payload.scanId}`, job.attemptsMade);
    },
    {
      concurrency: environment.WORKER_CONCURRENCY,
      lockDuration: SCAN_QUEUE_POLICY.workerLockDurationMs,
      maxStalledCount: SCAN_QUEUE_POLICY.workerMaxStalledCount,
      connection: redisConnectionOptions,
    },
  );

  const markReady = async (): Promise<void> => {
    if (shuttingDown) return;
    if (!worker.isRunning() || worker.isPaused()) return;
    await writeFile(environment.WORKER_READINESS_FILE, new Date().toISOString(), {
      encoding: 'utf8',
      mode: 0o600,
    });
  };
  worker.once('ready', () => void markReady().catch(() => undefined));
  worker.on('error', (error: unknown) => {
    const errorName = error instanceof Error ? error.name : 'UnknownError';
    const rawMessage = error instanceof Error ? error.message : String(error);
    const errorMessage = rawMessage.replace(/:\/\/[^@]+@/, '://[REDACTED]@').slice(0, 300);
    console.error(
      JSON.stringify({
        event: 'worker_error',
        failureCategory: 'QUEUE_CONNECTION',
        errorName,
        errorMessage,
      }),
    );
  });
  const readinessTimer = setInterval(() => void markReady().catch(() => undefined), 10_000);
  readinessTimer.unref();

  let shuttingDown = false;
  const shutdown = async (): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    clearInterval(retentionTimer);
    clearInterval(readinessTimer);
    await rm(environment.WORKER_READINESS_FILE, { force: true }).catch(() => undefined);

    await worker.pause(true).catch(() => undefined);

    const gracefulBudgetMs = Math.max(
      2000,
      Math.floor(environment.WORKER_SHUTDOWN_TIMEOUT_MS * 0.7),
    );
    const graceful = (async () => {
      const closePromise = worker.close(false);
      const closeTimeout = new Promise<void>((resolve) => {
        setTimeout(resolve, gracefulBudgetMs).unref();
      });
      await Promise.race([
        closePromise,
        closeTimeout.then(async () => {
          await worker.close(true).catch(() => undefined);
        }),
      ]);
      await database.$disconnect().catch(() => undefined);
    })();
    const timeout = new Promise<never>((_, reject) => {
      setTimeout(
        () => reject(new Error('WORKER_SHUTDOWN_TIMEOUT')),
        environment.WORKER_SHUTDOWN_TIMEOUT_MS,
      ).unref();
    });
    try {
      await Promise.race([graceful, timeout]);
      console.info(JSON.stringify({ event: 'worker_stopped' }));
      process.exit(0);
    } catch {
      console.error(
        JSON.stringify({ event: 'worker_shutdown_failed', failureCategory: 'SHUTDOWN_TIMEOUT' }),
      );
      process.exit(1);
    }
  };

  process.once('SIGINT', () => void shutdown());
  process.once('SIGTERM', () => void shutdown());
}

bootstrap();
