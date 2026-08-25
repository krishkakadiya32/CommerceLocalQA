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
      connection: {
        host: redisUrl.hostname,
        port: Number(redisUrl.port || 6379),
        username: redisUrl.username || undefined,
        password: redisUrl.password || undefined,
        tls: redisUrl.protocol === 'rediss:' ? {} : undefined,
      },
    },
  );

  const markReady = async (): Promise<void> => {
    await writeFile(environment.WORKER_READINESS_FILE, new Date().toISOString(), {
      encoding: 'utf8',
      mode: 0o600,
    });
  };
  worker.once('ready', () => void markReady().catch(() => undefined));
  worker.on('error', () => {
    console.error(JSON.stringify({ event: 'worker_error', failureCategory: 'QUEUE_CONNECTION' }));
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
    const graceful = (async () => {
      await worker.close();
      await database.$disconnect();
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
    } catch {
      console.error(
        JSON.stringify({ event: 'worker_shutdown_failed', failureCategory: 'SHUTDOWN_TIMEOUT' }),
      );
      process.exitCode = 1;
    }
  };

  process.once('SIGINT', () => void shutdown());
  process.once('SIGTERM', () => void shutdown());
}

bootstrap();
