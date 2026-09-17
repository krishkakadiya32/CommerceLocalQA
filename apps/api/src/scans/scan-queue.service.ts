import { SCAN_QUEUE_NAME, SCAN_QUEUE_POLICY, type ScanJob } from '@accesspulse/shared';
import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { Queue } from 'bullmq';

import { APP_ENVIRONMENT, type AppEnvironment } from '../config.js';

export const scanQueueJobId = (scanId: string): string => `scan-${scanId}`;

@Injectable()
export class ScanQueueService implements OnModuleDestroy {
  private readonly queue: Queue<ScanJob>;

  constructor(@Inject(APP_ENVIRONMENT) environment: AppEnvironment) {
    const redisUrl = new URL(environment.REDIS_URL);
    this.queue = new Queue<ScanJob>(SCAN_QUEUE_NAME, {
      connection: {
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
      },
    });
    this.queue.on('error', () => undefined);
  }

  async enqueue(payload: ScanJob): Promise<void> {
    await this.queue.add('orchestrate-scan', payload, {
      jobId: scanQueueJobId(payload.scanId),
      attempts: SCAN_QUEUE_POLICY.attempts,
      backoff: { type: 'exponential', delay: SCAN_QUEUE_POLICY.backoffDelayMs },
      removeOnComplete: { age: SCAN_QUEUE_POLICY.completedRetentionSeconds, count: 1_000 },
      removeOnFail: { age: SCAN_QUEUE_POLICY.failedRetentionSeconds, count: 1_000 },
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.queue.close();
  }
}
