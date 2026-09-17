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
import type { ArtifactWriter } from './artifact-writer.js';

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
    private readonly artifacts?: ArtifactWriter,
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
    if (['completed', 'partial', 'failed', 'cancelled'].includes(scan.status)) {
      return { scanId: scan.id, state: scan.status, duplicateDelivery: true };
    }

    const leaseToken = randomUUID();
    const now = new Date();
    const claimed = await this.database.$transaction(
      async (transaction) => {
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
      },
      { maxWait: 10_000, timeout: 15_000 },
    );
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
      const incomingBudget = scanBudgetSchema.parse(payload.budget);
      if (JSON.stringify(persistedBudget) !== JSON.stringify(incomingBudget)) {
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
      const persistence = await this.persistSuccessfulScan(
        payload,
        queueJobId,
        leaseToken,
        started,
        result,
      );
      if (!persistence.completed) return { scanId: payload.scanId, state: 'lease_lost' as const };
      if (this.artifacts) {
        for (const screenshot of persistence.screenshots) {
          await this.artifacts
            .persistScreenshot({
              organizationId: payload.organizationId,
              siteId: payload.siteId,
              scanId: payload.scanId,
              scannedPageId: screenshot.scannedPageId,
              body: screenshot.body,
              contentType: screenshot.contentType,
            })
            .catch((error: unknown) => {
              this.logger.error({
                event: 'artifact_storage_failed',
                scanId: payload.scanId,
                siteId: payload.siteId,
                organizationId: payload.organizationId,
                state: 'scan_results_preserved',
                failureCategory: error instanceof Error ? error.message.slice(0, 100) : 'UNKNOWN',
              });
            });
        }
      }
      this.logger.info({
        event: 'scan_completed',
        scanId: payload.scanId,
        siteId: payload.siteId,
        organizationId: payload.organizationId,
        state: result.coverageComplete ? 'completed' : 'partial',
        durationMs: Date.now() - started,
        requestCount: result.requestsMade,
        issueCount: result.pages.reduce(
          (total, page) => total + (page.outcome === 'completed' ? page.result.findings.length : 0),
          0,
        ),
        pagesCompleted: result.pagesCompleted,
        pagesFailed: result.pagesFailed,
        partialReason: result.partialReason,
      });
      return {
        scanId: payload.scanId,
        state: result.coverageComplete ? ('completed' as const) : ('partial' as const),
        duplicateDelivery: false,
      };
    } catch (error) {
      const failureCode = this.failureCode(error);
      const errorDetails = {
        name: error instanceof Error ? error.name : 'UnknownError',
        message: error instanceof Error ? error.message.slice(0, 300) : String(error).slice(0, 300),
      };
      await this.persistFailedScan(
        payload,
        queueJobId,
        leaseToken,
        retryAttempt,
        failureCode,
        error,
      ).catch((persistErr: unknown) => {
        this.logger.error({
          event: 'persist_failed_scan_error',
          scanId: payload.scanId,
          siteId: payload.siteId,
          organizationId: payload.organizationId,
          state: 'failed',
          failureCategory: failureCode,
          errorMessage: persistErr instanceof Error ? persistErr.message.slice(0, 300) : 'UNKNOWN',
        });
      });
      this.logger.error({
        event: 'scan_failed',
        scanId: payload.scanId,
        siteId: payload.siteId,
        organizationId: payload.organizationId,
        state: 'failed',
        durationMs: Date.now() - started,
        failureCategory: failureCode,
        errorName: errorDetails.name,
        errorMessage: errorDetails.message,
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
  ): Promise<{
    completed: boolean;
    screenshots: Array<{
      scannedPageId: string;
      body: Uint8Array;
      contentType: 'image/png';
    }>;
  }> {
    return this.database.$transaction(
      async (transaction) => {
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
        if (!owned) return { completed: false, screenshots: [] };
        const completedAt = new Date();
        const screenshots: Array<{
          scannedPageId: string;
          body: Uint8Array;
          contentType: 'image/png';
        }> = [];
        const successfullyScannedRoutes = new Set<string>();
        const knownIssuesByFingerprint = new Map<string, { id: string }>();
        let issueCount = 0;
        let newIssues = 0;
        let fixedIssues = 0;
        let regressedIssues = 0;
        for (const crawledPage of result.pages) {
          if (crawledPage.outcome === 'failed') {
            await transaction.scannedPage.create({
              data: {
                organizationId: payload.organizationId,
                siteId: payload.siteId,
                scanId: payload.scanId,
                normalizedRoute: normalizePageRoute(crawledPage.metrics.finalUrl),
                finalUrl: crawledPage.metrics.finalUrl,
                outcome: 'failed',
                failureCode: crawledPage.failureCode,
                requestCount: crawledPage.metrics.requestCount,
                responseBytes: crawledPage.metrics.responseBytes,
                durationMs: crawledPage.metrics.durationMs,
                depth: crawledPage.depth,
                discoveryParentUrl: crawledPage.parentUrl,
                crawlKey: crawledPage.crawlKey,
                completedAt,
              },
            });
            continue;
          }
          const pageResult = crawledPage.result;
          successfullyScannedRoutes.add(pageResult.normalizedRoute);
          const page = await transaction.scannedPage.create({
            data: {
              organizationId: payload.organizationId,
              siteId: payload.siteId,
              scanId: payload.scanId,
              normalizedRoute: pageResult.normalizedRoute,
              finalUrl: pageResult.finalUrl,
              httpStatus: pageResult.httpStatus,
              title: pageResult.title,
              outcome: 'completed',
              issueCount: pageResult.findings.length,
              requestCount: pageResult.requestCount,
              responseBytes: pageResult.responseBytes,
              durationMs: pageResult.durationMs,
              depth: crawledPage.depth,
              discoveryParentUrl: crawledPage.parentUrl,
              crawlKey: crawledPage.crawlKey,
              startedAt: new Date(completedAt.getTime() - pageResult.durationMs),
              completedAt,
            },
          });
          if (pageResult.screenshot) {
            screenshots.push({ scannedPageId: page.id, ...pageResult.screenshot });
          }
          for (const finding of pageResult.findings) {
            issueCount += 1;
            let issueId = knownIssuesByFingerprint.get(finding.fingerprint)?.id;
            if (!issueId) {
              const existing = await transaction.accessibilityIssue.findUnique({
                where: {
                  siteId_fingerprintVersion_fingerprint: {
                    siteId: payload.siteId,
                    fingerprintVersion: FINGERPRINT_VERSION,
                    fingerprint: finding.fingerprint,
                  },
                },
              });
              const transition = existing
                ? lifecycleWhenSeen(existing.status, existing.ignoredPreviousStatus)
                : null;
              if (!existing) newIssues += 1;
              if (transition?.regressed) regressedIssues += 1;
              const issue = existing
                ? await transaction.accessibilityIssue.update({
                    where: { id: existing.id },
                    data: {
                      status: transition!.status,
                      ignoredPreviousStatus: transition!.ignoredPreviousStatus,
                      lastSeenScanId: payload.scanId,
                      lastSeenAt: completedAt,
                      regressedAt: transition!.regressed ? completedAt : existing.regressedAt,
                      fixedAt: transition!.regressed ? null : existing.fixedAt,
                      impact: finding.impact,
                      title: finding.title,
                      description: finding.description,
                      helpUrl: finding.helpUrl,
                      axeTags: finding.tags,
                    },
                  })
                : await transaction.accessibilityIssue.create({
                    data: {
                      organizationId: payload.organizationId,
                      siteId: payload.siteId,
                      fingerprintVersion: FINGERPRINT_VERSION,
                      fingerprint: finding.fingerprint,
                      normalizedRoute: pageResult.normalizedRoute,
                      axeRuleId: finding.axeRuleId,
                      impact: finding.impact,
                      title: finding.title,
                      description: finding.description,
                      helpUrl: finding.helpUrl,
                      axeTags: finding.tags,
                      firstSeenScanId: payload.scanId,
                      lastSeenScanId: payload.scanId,
                      firstSeenAt: completedAt,
                      lastSeenAt: completedAt,
                    },
                  });
              issueId = issue.id;
              knownIssuesByFingerprint.set(finding.fingerprint, { id: issue.id });
            }
            await transaction.issueOccurrence.create({
              data: {
                organizationId: payload.organizationId,
                siteId: payload.siteId,
                scanId: payload.scanId,
                scannedPageId: page.id,
                issueId,
                impact: finding.impact,
                stableLocator: finding.stableLocator,
                evidenceHash: finding.evidenceHash,
                summary: finding.failureSummary,
                htmlSnippet: finding.htmlSnippet,
                axeTarget: finding.axeTarget,
              },
            });
          }
        }
        const currentComparable = {
          status: result.coverageComplete ? 'completed' : 'partial',
          coverageComplete: result.coverageComplete,
          scannerVersion: SCANNER_VERSION,
          fingerprintVersion: FINGERPRINT_VERSION,
          crawlScopeVersion: CRAWL_SCOPE_VERSION,
          configSnapshot: payload.budget,
        };
        const missingCandidates = await transaction.accessibilityIssue.findMany({
          where: {
            organizationId: payload.organizationId,
            siteId: payload.siteId,
            fingerprintVersion: FINGERPRINT_VERSION,
            status: { in: ['open', 'regressed'] },
            lastSeenScanId: { not: payload.scanId },
            normalizedRoute: { in: [...successfullyScannedRoutes] },
          },
          include: { lastSeenScan: true },
        });
        for (const issue of missingCandidates) {
          if (
            canMarkIssueFixed({
              current: currentComparable,
              previous: issue.lastSeenScan,
              issueFingerprintVersion: issue.fingerprintVersion,
              issueRoute: issue.normalizedRoute,
              successfullyScannedRoutes,
              parseBudget: (value) => scanBudgetSchema.safeParse(value).data ?? null,
            })
          ) {
            await transaction.accessibilityIssue.update({
              where: { id: issue.id },
              data: { status: 'fixed', fixedAt: completedAt },
            });
            fixedIssues += 1;
          }
        }
        const terminalStatus = result.coverageComplete ? 'completed' : 'partial';
        await transaction.scan.update({
          where: { id: payload.scanId },
          data: {
            status: terminalStatus,
            completedAt: result.coverageComplete ? completedAt : null,
            finishedAt: completedAt,
            scannerVersion: SCANNER_VERSION,
            fingerprintVersion: FINGERPRINT_VERSION,
            crawlScopeVersion: CRAWL_SCOPE_VERSION,
            coverageComplete: result.coverageComplete,
            pagesDiscovered: result.pagesDiscovered,
            pagesAttempted: result.pagesAttempted,
            pagesCompleted: result.pagesCompleted,
            pagesFailed: result.pagesFailed,
            pagesScanned: result.pagesCompleted,
            requestsMade: result.requestsMade,
            budgetExhausted: result.budgetExhausted,
            partialReason: result.partialReason,
            newIssues,
            fixedIssues,
            regressedIssues,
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
              requestCount: result.requestsMade,
              issueCount,
              pagesCompleted: result.pagesCompleted,
              pagesFailed: result.pagesFailed,
              coverageComplete: result.coverageComplete,
              partialReason: result.partialReason,
            },
            correlationId: `worker-${queueJobId}`,
          },
        });
        return { completed: true, screenshots };
      },
      { maxWait: 15_000, timeout: 60_000 },
    );
  }

  private async persistFailedScan(
    payload: ScanJob,
    queueJobId: string,
    leaseToken: string,
    retryAttempt: number,
    failureCode: string,
    error: unknown,
  ): Promise<void> {
    await this.database.$transaction(
      async (transaction) => {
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
            scannerVersion: SCANNER_VERSION,
            fingerprintVersion: FINGERPRINT_VERSION,
            crawlScopeVersion: CRAWL_SCOPE_VERSION,
            coverageComplete: false,
            pagesDiscovered: 1,
            pagesAttempted: 1,
            pagesFailed: 1,
            partialReason: failureCode,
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
      },
      { maxWait: 10_000, timeout: 30_000 },
    );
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
