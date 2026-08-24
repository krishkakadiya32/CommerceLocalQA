import { randomUUID } from 'node:crypto';

import type { DatabaseClient } from '@accesspulse/db';
import {
  CRAWL_SCOPE_VERSION,
  SCANNER_VERSION,
  SCAN_AUDIT_ACTIONS,
  scanBudgetSchema,
  type ScanJob,
} from '@accesspulse/shared';
import { FINGERPRINT_VERSION, normalizePageRoute } from '@accesspulse/shared/scanner-evidence';
import {
  NetworkSecurityError,
  validatePublicDestination,
} from '@accesspulse/shared/network-security';

import {
  PlaywrightSinglePageScanner,
  SinglePageScannerError,
  type SinglePageScannerContract,
} from './single-page-scanner.js';
import { BoundedCrawler, type CrawlResult } from './bounded-crawler.js';
import { canMarkIssueFixed, lifecycleWhenSeen } from './issue-lifecycle.js';

export interface WorkerDestinationValidator {
  validate(origin: string): Promise<void>;
}

export interface SafeWorkerLogger {
  info(fields: Record<string, string | number | null>): void;
  error(fields: Record<string, string | number | null>): void;
}

export class DefaultWorkerDestinationValidator implements WorkerDestinationValidator {
  async validate(origin: string): Promise<void> {
    await validatePublicDestination(origin);
  }
}

const jsonLogger: SafeWorkerLogger = {
  info: (fields) => console.info(JSON.stringify(fields)),
  error: (fields) => console.error(JSON.stringify(fields)),
};

export class ScanProcessor {
  constructor(
    private readonly database: DatabaseClient,
    private readonly destination: WorkerDestinationValidator = new DefaultWorkerDestinationValidator(),
    private readonly leaseMs = 60_000,
    private readonly logger: SafeWorkerLogger = jsonLogger,
    private readonly scanner: SinglePageScannerContract = new PlaywrightSinglePageScanner(),
  ) {}

  async process(payload: ScanJob, queueJobId: string, retryAttempt: number) {
    const scan = await this.database.scan.findFirst({
      where: {
        id: payload.scanId,
        organizationId: payload.organizationId,
        siteId: payload.siteId,
      },
      select: {
        id: true,
        status: true,
        configSnapshot: true,
        site: { select: { origin: true, archivedAt: true } },
      },
    });
    if (!scan) throw new Error('SCAN_TENANT_RELATION_MISMATCH');
    if (['completed', 'failed', 'cancelled'].includes(scan.status)) {
      return { scanId: scan.id, state: scan.status, duplicateDelivery: true };
    }

    const leaseToken = randomUUID();
    const now = new Date();
    const claimed = await this.database.$transaction(async (transaction) => {
      const result = await transaction.scan.updateMany({
        where: {
          id: payload.scanId,
          organizationId: payload.organizationId,
          siteId: payload.siteId,
          OR: [{ status: 'queued' }, { status: 'running', leaseExpiresAt: { lte: now } }],
        },
        data: {
          status: 'running',
          startedAt: now,
          finishedAt: null,
          errorCode: null,
          attemptCount: { increment: 1 },
          leaseToken,
          leaseExpiresAt: new Date(now.getTime() + this.leaseMs),
        },
      });
      if (result.count !== 1) return false;
      await transaction.auditLog.create({
        data: {
          organizationId: payload.organizationId,
          action: SCAN_AUDIT_ACTIONS.started,
          targetType: 'Scan',
          targetId: payload.scanId,
          metadata: { siteId: payload.siteId, retryAttempt },
          correlationId: `worker-${queueJobId}`,
        },
      });
      return true;
    });
    if (!claimed) {
      const current = await this.database.scan.findFirstOrThrow({
        where: {
          id: payload.scanId,
          organizationId: payload.organizationId,
          siteId: payload.siteId,
        },
        select: { status: true },
      });
      return { scanId: payload.scanId, state: current.status, duplicateDelivery: true };
    }

    let leaseLost = false;
    const heartbeatIntervalMs = Math.max(100, Math.min(10_000, Math.floor(this.leaseMs / 3)));
    const heartbeat = setInterval(() => {
      void this.database.scan
        .updateMany({
          where: {
            id: payload.scanId,
            organizationId: payload.organizationId,
            siteId: payload.siteId,
            status: 'running',
            leaseToken,
          },
          data: { leaseExpiresAt: new Date(Date.now() + this.leaseMs) },
        })
        .then(({ count }) => {
          if (count !== 1) leaseLost = true;
        })
        .catch(() => {
          leaseLost = true;
        });
    }, heartbeatIntervalMs);
    heartbeat.unref();

    this.logger.info({
      event: 'scan_started',
      scanId: payload.scanId,
      siteId: payload.siteId,
      organizationId: payload.organizationId,
      state: 'running',
      retryAttempt,
    });
    const started = Date.now();
    try {
      const persistedBudget = scanBudgetSchema.parse(scan.configSnapshot);
      if (JSON.stringify(persistedBudget) !== JSON.stringify(payload.budget)) {
        throw new Error('JOB_CONTRACT_MISMATCH');
      }
      if (scan.site.archivedAt) throw new Error('SITE_ARCHIVED');
      await this.destination.validate(scan.site.origin);
      const result = await new BoundedCrawler(this.scanner).crawl(
        payload.siteId,
        scan.site.origin,
        persistedBudget,
      );
      if (leaseLost) return { scanId: payload.scanId, state: 'lease_lost' as const };
      const completed = await this.persistSuccessfulScan(
        payload,
        queueJobId,
        leaseToken,
        started,
        result,
      );
      if (!completed) return { scanId: payload.scanId, state: 'lease_lost' as const };
      this.logger.info({
        event: 'scan_completed',
        scanId: payload.scanId,
        siteId: payload.siteId,
        organizationId: payload.organizationId,
        state: 'completed',
        durationMs: Date.now() - started,
        requestCount: result.requestsMade,
        issueCount: result.pages.reduce(
          (total, page) =>
            total + (page.outcome === 'completed' ? page.result.findings.length : 0),
          0,
        ),
        pagesCompleted: result.pagesCompleted,
        pagesFailed: result.pagesFailed,
      });
      return {
        scanId: payload.scanId,
        state: result.coverageComplete ? ('completed' as const) : ('partial' as const),
        duplicateDelivery: false,
      };
    } catch (error) {
      const failureCode = this.failureCode(error);
      await this.persistFailedScan(
        payload,
        queueJobId,
        leaseToken,
        retryAttempt,
        failureCode,
        error,
      );
      this.logger.error({
        event: 'scan_failed',
        scanId: payload.scanId,
        siteId: payload.siteId,
        organizationId: payload.organizationId,
        state: 'failed',
        durationMs: Date.now() - started,
        failureCategory: failureCode,
        retryAttempt,
      });
      throw error;
    } finally {
      clearInterval(heartbeat);
    }
  }

  private async persistSuccessfulScan(
    payload: ScanJob,
    queueJobId: string,
    leaseToken: string,
    started: number,
    result: CrawlResult,
  ): Promise<boolean> {
    return this.database.$transaction(async (transaction) => {
      const owned = await transaction.scan.findFirst({
        where: {
          id: payload.scanId,
          organizationId: payload.organizationId,
          siteId: payload.siteId,
          status: 'running',
          leaseToken,
        },
        select: { id: true },
      });
      if (!owned) return false;
      const completedAt = new Date();
      const page = await transaction.scannedPage.create({
        data: {
          organizationId: payload.organizationId,
          siteId: payload.siteId,
          scanId: payload.scanId,
          normalizedRoute: result.normalizedRoute,
          finalUrl: result.finalUrl,
          httpStatus: result.httpStatus,
          title: result.title,
          outcome: 'completed',
          issueCount: result.findings.length,
          requestCount: result.requestCount,
          responseBytes: result.responseBytes,
          durationMs: result.durationMs,
          startedAt: new Date(started),
          completedAt,
        },
      });
      for (const finding of result.findings) {
        const issue = await transaction.accessibilityIssue.upsert({
          where: {
            siteId_fingerprintVersion_fingerprint: {
              siteId: payload.siteId,
              fingerprintVersion: FINGERPRINT_VERSION,
              fingerprint: finding.fingerprint,
            },
          },
          create: {
            organizationId: payload.organizationId,
            siteId: payload.siteId,
            fingerprintVersion: FINGERPRINT_VERSION,
            fingerprint: finding.fingerprint,
            normalizedRoute: result.normalizedRoute,
            axeRuleId: finding.axeRuleId,
            impact: finding.impact,
            title: finding.title,
            description: finding.description,
            helpUrl: finding.helpUrl,
            axeTags: finding.tags,
            firstSeenScanId: payload.scanId,
            lastSeenScanId: payload.scanId,
          },
          update: {
            lastSeenScanId: payload.scanId,
            impact: finding.impact,
            title: finding.title,
            description: finding.description,
            helpUrl: finding.helpUrl,
            axeTags: finding.tags,
          },
        });
        await transaction.issueOccurrence.create({
          data: {
            organizationId: payload.organizationId,
            siteId: payload.siteId,
            scanId: payload.scanId,
            scannedPageId: page.id,
            issueId: issue.id,
            impact: finding.impact,
            stableLocator: finding.stableLocator,
            evidenceHash: finding.evidenceHash,
            summary: finding.failureSummary,
            htmlSnippet: finding.htmlSnippet,
            axeTarget: finding.axeTarget,
          },
        });
      }
      await transaction.scan.update({
        where: { id: payload.scanId },
        data: {
          status: 'completed',
          completedAt,
          finishedAt: completedAt,
          pagesScanned: 1,
          requestsMade: result.requestCount,
          leaseToken: null,
          leaseExpiresAt: null,
        },
      });
      await transaction.auditLog.create({
        data: {
          organizationId: payload.organizationId,
          action: SCAN_AUDIT_ACTIONS.completed,
          targetType: 'Scan',
          targetId: payload.scanId,
          metadata: {
            siteId: payload.siteId,
            durationMs: Date.now() - started,
            requestCount: result.requestCount,
            issueCount: result.findings.length,
          },
          correlationId: `worker-${queueJobId}`,
        },
      });
      return true;
    });
  }

  private async persistFailedScan(
    payload: ScanJob,
    queueJobId: string,
    leaseToken: string,
    retryAttempt: number,
    failureCode: string,
    error: unknown,
  ): Promise<void> {
    await this.database.$transaction(async (transaction) => {
      const current = await transaction.scan.findFirst({
        where: {
          id: payload.scanId,
          organizationId: payload.organizationId,
          siteId: payload.siteId,
          status: 'running',
          leaseToken,
        },
        select: { id: true },
      });
      if (!current) return;
      const failedAt = new Date();
      if (error instanceof SinglePageScannerError) {
        await transaction.scannedPage.create({
          data: {
            organizationId: payload.organizationId,
            siteId: payload.siteId,
            scanId: payload.scanId,
            normalizedRoute: normalizePageRoute(error.metrics.finalUrl),
            finalUrl: error.metrics.finalUrl,
            httpStatus: error.metrics.httpStatus,
            outcome: 'failed',
            failureCode,
            requestCount: error.metrics.requestCount,
            responseBytes: error.metrics.responseBytes,
            durationMs: error.metrics.durationMs,
            completedAt: failedAt,
          },
        });
      }
      await transaction.scan.update({
        where: { id: payload.scanId },
        data: {
          status: 'failed',
          errorCode: failureCode,
          failedAt,
          finishedAt: failedAt,
          ...(error instanceof SinglePageScannerError
            ? { requestsMade: error.metrics.requestCount }
            : {}),
          leaseToken: null,
          leaseExpiresAt: null,
        },
      });
      await transaction.auditLog.create({
        data: {
          organizationId: payload.organizationId,
          action: SCAN_AUDIT_ACTIONS.failed,
          targetType: 'Scan',
          targetId: payload.scanId,
          metadata: { siteId: payload.siteId, failureCode, retryAttempt },
          correlationId: `worker-${queueJobId}`,
        },
      });
    });
  }

  private failureCode(error: unknown): string {
    if (error instanceof SinglePageScannerError) return error.code;
    if (error instanceof NetworkSecurityError) return `NETWORK_${error.code}`;
    if (error instanceof Error && error.message === 'JOB_CONTRACT_MISMATCH') {
      return 'JOB_CONTRACT_MISMATCH';
    }
    if (error instanceof Error && error.message === 'SITE_ARCHIVED') return 'SITE_ARCHIVED';
    return 'WORKER_INTERNAL_ERROR';
  }
}
