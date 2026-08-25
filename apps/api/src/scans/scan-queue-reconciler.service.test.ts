import { describe, expect, it, vi } from 'vitest';

import { appEnvironmentSchema } from '../config.js';
import type { DatabaseService } from '../database/database.service.js';
import { ScanQueueReconciler } from './scan-queue-reconciler.service.js';
import type { ScanQueueService } from './scan-queue.service.js';

const budget = {
  version: 1,
  maximumPages: 5,
  maximumCrawlDepth: 1,
  maximumRedirects: 3,
  maximumTotalRuntimeMs: 120_000,
  perPageTimeoutMs: 15_000,
  maximumResponseBytes: 2 * 1024 * 1024,
  maximumRequestsPerPage: 50,
  crawlerConcurrency: 1,
};

describe('ScanQueueReconciler', () => {
  it('republishes a stranded queued Scan with the deterministic contract and marks it once', async () => {
    const findMany = vi
      .fn()
      .mockResolvedValueOnce([
        {
          id: 'scan-reconcile-1',
          siteId: 'site-reconcile-1',
          organizationId: 'org-reconcile-1',
          configSnapshot: budget,
        },
      ])
      .mockResolvedValueOnce([]);
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const auditCreate = vi.fn().mockResolvedValue({ id: 'audit-1' });
    const database = {
      client: {
        scan: { findMany },
        $transaction: (callback: (transaction: unknown) => unknown) =>
          callback({ scan: { updateMany }, auditLog: { create: auditCreate } }),
      },
    } as unknown as DatabaseService;
    const enqueue = vi.fn().mockResolvedValue(undefined);
    const queue = { enqueue } as unknown as ScanQueueService;
    const environment = appEnvironmentSchema.parse({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://example.invalid/accesspulse',
      QUEUE_RECONCILIATION_BATCH_SIZE: '10',
    });
    const reconciler = new ScanQueueReconciler(database, queue, environment);

    await expect(reconciler.runOnce()).resolves.toBe(1);
    await expect(reconciler.runOnce()).resolves.toBe(0);
    expect(enqueue).toHaveBeenCalledOnce();
    expect(enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        schemaVersion: 2,
        scanId: 'scan-reconcile-1',
        siteId: 'site-reconcile-1',
        organizationId: 'org-reconcile-1',
        budget,
      }),
    );
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ enqueuedAt: null }) }),
    );
    expect(auditCreate).toHaveBeenCalledOnce();
  });
});
