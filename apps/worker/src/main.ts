import { createDatabaseClient } from '@accesspulse/db';
import { SCAN_QUEUE_NAME, SCAN_QUEUE_POLICY, scanJobSchema } from '@accesspulse/shared';
import { Worker } from 'bullmq';

import { parseWorkerEnvironment } from './config.js';
import { ScanProcessor } from './scan-processor.js';

function bootstrap(): void {
  const environment = parseWorkerEnvironment(process.env);
  const redisUrl = new URL(environment.REDIS_URL);
  const database = createDatabaseClient(environment.DATABASE_URL);
  const processor = new ScanProcessor(database, undefined, environment.ORCHESTRATION_LEASE_MS);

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

  const shutdown = async (): Promise<void> => {
    await worker.close();
    await database.$disconnect();
  };

  process.once('SIGINT', () => void shutdown());
  process.once('SIGTERM', () => void shutdown());
}

bootstrap();
