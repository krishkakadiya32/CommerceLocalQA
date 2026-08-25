import { SCAN_AUDIT_ACTIONS, SCAN_CONTRACT_VERSION, scanJobSchema } from '@accesspulse/shared';
import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';

import { APP_ENVIRONMENT, type AppEnvironment } from '../config.js';
import { DatabaseService } from '../database/database.service.js';
import { ScanQueueService } from './scan-queue.service.js';

@Injectable()
export class ScanQueueReconciler implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ScanQueueReconciler.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly database: DatabaseService,
    private readonly queue: ScanQueueService,
    @Inject(APP_ENVIRONMENT) private readonly environment: AppEnvironment,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(
      () => void this.runOnce().catch(() => undefined),
      this.environment.QUEUE_RECONCILIATION_INTERVAL_MS,
    );
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async runOnce(): Promise<number> {
    const scans = await this.database.client.scan.findMany({
      where: { status: 'queued', enqueuedAt: null },
      orderBy: { queuedAt: 'asc' },
      take: this.environment.QUEUE_RECONCILIATION_BATCH_SIZE,
      select: { id: true, organizationId: true, siteId: true, configSnapshot: true },
    });
    let repaired = 0;
    for (const scan of scans) {
      try {
        const payload = scanJobSchema.parse({
          schemaVersion: SCAN_CONTRACT_VERSION,
          scanId: scan.id,
          organizationId: scan.organizationId,
          siteId: scan.siteId,
          budget: scan.configSnapshot,
        });
        await this.queue.enqueue(payload);
        await this.database.client.$transaction(async (transaction) => {
          const marked = await transaction.scan.updateMany({
            where: {
              id: scan.id,
              organizationId: scan.organizationId,
              siteId: scan.siteId,
              status: 'queued',
              enqueuedAt: null,
            },
            data: { enqueuedAt: new Date() },
          });
          if (marked.count === 1) {
            await transaction.auditLog.create({
              data: {
                organizationId: scan.organizationId,
                action: SCAN_AUDIT_ACTIONS.queued,
                targetType: 'Scan',
                targetId: scan.id,
                metadata: { siteId: scan.siteId, reconciled: true },
                correlationId: 'queue-reconciler',
              },
            });
            repaired += 1;
          }
        });
      } catch {
        this.logger.error({
          event: 'scan_queue_reconciliation_failed',
          scanId: scan.id,
          siteId: scan.siteId,
          organizationId: scan.organizationId,
        });
      }
    }
    if (repaired > 0) this.logger.log({ event: 'scan_queue_reconciled', count: repaired });
    return repaired;
  }
}
