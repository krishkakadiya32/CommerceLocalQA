import { createDatabaseClient, type DatabaseClient } from '@accesspulse/db';
import {
  MVP_SCAN_LIMITS,
  SCAN_CONTRACT_VERSION,
  SCAN_QUEUE_NAME,
  scanJobSchema,
  type ScanBudget,
  type ScanJob,
} from '@accesspulse/shared';
import { NetworkSecurityError } from '@accesspulse/shared/network-security';
import { Queue, QueueEvents, Worker } from 'bullmq';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  ScanProcessor,
  type SafeWorkerLogger,
  type WorkerDestinationValidator,
} from './scan-processor.js';
import type { SinglePageScannerContract } from './single-page-scanner.js';

const databaseUrl =
  process.env.DATABASE_URL ??
  'postgresql://accesspulse:accesspulse_local_only@localhost:5432/accesspulse?schema=public';
const redisUrl = new URL(process.env.REDIS_URL ?? 'redis://localhost:6379');
const runId = `${Date.now()}-${Math.random().toString(16).slice(2)}`;

const budget: ScanBudget = {
  version: 1,
  maximumPages: MVP_SCAN_LIMITS.maximumPages,
  maximumCrawlDepth: MVP_SCAN_LIMITS.maximumCrawlDepth,
  maximumRedirects: MVP_SCAN_LIMITS.maximumRedirects,
  maximumTotalRuntimeMs: MVP_SCAN_LIMITS.maximumTotalRuntimeMs,
  perPageTimeoutMs: MVP_SCAN_LIMITS.perPageTimeoutMs,
  maximumResponseBytes: MVP_SCAN_LIMITS.maximumResponseBytes,
  maximumRequestsPerPage: MVP_SCAN_LIMITS.maximumRequestsPerPage,
  crawlerConcurrency: MVP_SCAN_LIMITS.crawlerConcurrency,
};

class FixtureDestination implements WorkerDestinationValidator {
  fail = false;

  validate(): Promise<void> {
    return this.fail
      ? Promise.reject(new NetworkSecurityError('DNS_LOOKUP_FAILED', 'fixture failure'))
      : Promise.resolve();
  }
}

class FixtureLogger implements SafeWorkerLogger {
  readonly entries: Array<Record<string, string | number | null>> = [];

  info(fields: Record<string, string | number | null>): void {
    this.entries.push(fields);
  }

  error(fields: Record<string, string | number | null>): void {
    this.entries.push(fields);
  }
}

const fixtureScanner: SinglePageScannerContract = {
  scan: (_siteId, origin) =>
    Promise.resolve({
      normalizedRoute: '/',
      finalUrl: origin,
      httpStatus: 200,
      title: 'M3 fixture',
      durationMs: 1,
      requestCount: 1,
      responseBytes: 100,
      blockedRequestCount: 0,
      discoveredLinks: [],
      findings: [],
    }),
};

describe('M3 worker state machine and BullMQ delivery', () => {
  let database: DatabaseClient;
  let organizationId: string;
  let siteId: string;
  const destination = new FixtureDestination();
  const logger = new FixtureLogger();

  beforeAll(async () => {
    database = createDatabaseClient(databaseUrl);
    const organization = await database.organization.create({
      data: { name: 'M3 Worker Fixture', slug: `m3-worker-${runId}` },
    });
    organizationId = organization.id;
    const site = await database.site.create({
      data: {
        organizationId,
        name: 'M3 Worker Site',
        origin: 'https://93.184.216.34',
        normalizedOrigin: 'https://93.184.216.34',
        status: 'active',
        verifiedAt: new Date(),
        verificationExpiresAt: new Date(Date.now() + 60 * 60 * 1_000),
      },
    });
    siteId = site.id;
  });

  afterAll(async () => {
    if (database) {
      await database.organization.deleteMany({ where: { id: organizationId } });
      await database.$disconnect();
    }
  });

  async function createScan(suffix: string, status: 'queued' | 'running' = 'queued') {
    return database.scan.create({
      data: {
        organizationId,
        siteId,
        idempotencyKey: `worker-${suffix}-${runId}`,
        trigger: 'manual',
        status,
        configSnapshot: budget,
        ...(status === 'running'
          ? {
              startedAt: new Date(Date.now() - 120_000),
              leaseToken: 'expired-lease',
              leaseExpiresAt: new Date(Date.now() - 60_000),
            }
          : {}),
      },
    });
  }

  const payloadFor = (scanId: string): ScanJob =>
    scanJobSchema.parse({
      schemaVersion: SCAN_CONTRACT_VERSION,
      organizationId,
      siteId,
      scanId,
      budget,
    });

  it('atomically transitions queued -> running -> completed and never restarts completion', async () => {
    destination.fail = false;
    const scan = await createScan('completed');
    const processor = new ScanProcessor(database, destination, 60_000, logger, fixtureScanner);
    await expect(
      processor.process(payloadFor(scan.id), `scan-${scan.id}`, 0),
    ).resolves.toMatchObject({ state: 'completed', duplicateDelivery: false });
    const stored = await database.scan.findUniqueOrThrow({ where: { id: scan.id } });
    expect(stored).toMatchObject({ status: 'completed', attemptCount: 1, errorCode: null });
    expect(stored.startedAt).not.toBeNull();
    expect(stored.completedAt).not.toBeNull();
    expect(stored.finishedAt).not.toBeNull();
    expect(stored.leaseToken).toBeNull();

    await expect(
      processor.process(payloadFor(scan.id), `scan-${scan.id}`, 1),
    ).resolves.toMatchObject({ state: 'completed', duplicateDelivery: true });
    await expect(
      database.auditLog.count({
        where: { organizationId, targetId: scan.id, action: 'scan.completed' },
      }),
    ).resolves.toBe(1);
  });

  it('persists a structured failure and makes retry delivery terminal-safe', async () => {
    const scan = await createScan('failed');
    destination.fail = true;
    const processor = new ScanProcessor(database, destination, 60_000, logger, fixtureScanner);
    await expect(
      processor.process(payloadFor(scan.id), `scan-${scan.id}`, 0),
    ).rejects.toMatchObject({
      code: 'DNS_LOOKUP_FAILED',
    });
    const stored = await database.scan.findUniqueOrThrow({ where: { id: scan.id } });
    expect(stored).toMatchObject({ status: 'failed', errorCode: 'NETWORK_DNS_LOOKUP_FAILED' });
    expect(stored.failedAt).not.toBeNull();
    await expect(
      processor.process(payloadFor(scan.id), `scan-${scan.id}`, 1),
    ).resolves.toMatchObject({ state: 'failed', duplicateDelivery: true });
    expect(JSON.stringify(logger.entries).toLowerCase()).not.toMatch(
      /password|cookie|authorization|token/,
    );
    destination.fail = false;
  });

  it('recovers an expired lease but rejects an identifier/tenant mismatch', async () => {
    const scan = await createScan('lease-recovery', 'running');
    const processor = new ScanProcessor(database, destination, 60_000, logger, fixtureScanner);
    await expect(
      processor.process(payloadFor(scan.id), `scan-${scan.id}`, 1),
    ).resolves.toMatchObject({ state: 'completed' });
    await expect(
      processor.process(
        { ...payloadFor(scan.id), organizationId: 'foreign-organization' },
        'bad-job',
        0,
      ),
    ).rejects.toThrow('SCAN_TENANT_RELATION_MISMATCH');
  });

  it('allows only one concurrent worker to hold the Scan lease', async () => {
    const scan = await createScan('concurrent-delivery');
    let releaseValidation: (() => void) | undefined;
    let signalStarted: (() => void) | undefined;
    const validationStarted = new Promise<void>((resolve) => {
      signalStarted = resolve;
    });
    const validationReleased = new Promise<void>((resolve) => {
      releaseValidation = resolve;
    });
    const delayedDestination: WorkerDestinationValidator = {
      validate: () => {
        signalStarted?.();
        return validationReleased;
      },
    };
    const processor = new ScanProcessor(
      database,
      delayedDestination,
      60_000,
      logger,
      fixtureScanner,
    );
    const first = processor.process(payloadFor(scan.id), `scan-${scan.id}`, 0);
    await validationStarted;
    await expect(
      processor.process(payloadFor(scan.id), `scan-${scan.id}`, 0),
    ).resolves.toMatchObject({ state: 'running', duplicateDelivery: true });
    releaseValidation?.();
    await expect(first).resolves.toMatchObject({ state: 'completed', duplicateDelivery: false });
    await expect(
      database.scan.findUniqueOrThrow({ where: { id: scan.id } }),
    ).resolves.toMatchObject({ status: 'completed', attemptCount: 1 });
  });

  it('consumes a real BullMQ job and exercises safe retry behavior', async () => {
    const prefix = `accesspulse-m3-${runId}`;
    const connection = {
      host: redisUrl.hostname,
      port: Number(redisUrl.port || 6379),
      username: redisUrl.username || undefined,
      password: redisUrl.password || undefined,
    };
    const queue = new Queue<ScanJob>(SCAN_QUEUE_NAME, { connection, prefix });
    const events = new QueueEvents(SCAN_QUEUE_NAME, { connection, prefix });
    const workerDestination = new FixtureDestination();
    const processor = new ScanProcessor(
      database,
      workerDestination,
      60_000,
      logger,
      fixtureScanner,
    );
    const worker = new Worker<ScanJob>(
      SCAN_QUEUE_NAME,
      (job) =>
        processor.process(
          scanJobSchema.parse(job.data),
          job.id ?? 'missing-job-id',
          job.attemptsMade,
        ),
      { connection, prefix, concurrency: 1 },
    );
    await Promise.all([events.waitUntilReady(), worker.waitUntilReady()]);
    try {
      const successful = await createScan('real-queue-success');
      const successJob = await queue.add('orchestrate-scan', payloadFor(successful.id), {
        jobId: `scan-${successful.id}`,
        attempts: 2,
        backoff: { type: 'fixed', delay: 10 },
      });
      await expect(successJob.waitUntilFinished(events, 10_000)).resolves.toMatchObject({
        state: 'completed',
      });
      await expect(
        database.scan.findUniqueOrThrow({ where: { id: successful.id } }),
      ).resolves.toMatchObject({ status: 'completed' });

      const failed = await createScan('real-queue-failure');
      workerDestination.fail = true;
      const failedJob = await queue.add('orchestrate-scan', payloadFor(failed.id), {
        jobId: `scan-${failed.id}`,
        attempts: 2,
        backoff: { type: 'fixed', delay: 10 },
      });
      await expect(failedJob.waitUntilFinished(events, 10_000)).resolves.toMatchObject({
        state: 'failed',
        duplicateDelivery: true,
      });
      await expect(
        database.scan.findUniqueOrThrow({ where: { id: failed.id } }),
      ).resolves.toMatchObject({ status: 'failed', errorCode: 'NETWORK_DNS_LOOKUP_FAILED' });
    } finally {
      await worker.close();
      await events.close();
      await queue.close();
    }
  }, 20_000);
});
