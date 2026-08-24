import {
  MAX_CRAWL_QUEUE_MULTIPLIER,
  type ScanBudget,
} from '@accesspulse/shared';
import { eligibleCrawlUrl } from '@accesspulse/shared/crawl-policy';
import { normalizeCrawlUrl } from '@accesspulse/shared/network-security';

import {
  SinglePageScannerError,
  type SinglePageScannerContract,
  type SinglePageScanResult,
} from './single-page-scanner.js';

interface CrawlQueueItem {
  url: string;
  crawlKey: string;
  depth: number;
  parentUrl: string | null;
}

export interface CompletedCrawlPage extends CrawlQueueItem {
  outcome: 'completed';
  result: SinglePageScanResult;
}

export interface FailedCrawlPage extends CrawlQueueItem {
  outcome: 'failed';
  failureCode: string;
  metrics: SinglePageScannerError['metrics'];
}

export type CrawlPage = CompletedCrawlPage | FailedCrawlPage;

export interface CrawlResult {
  pages: CrawlPage[];
  pagesDiscovered: number;
  pagesAttempted: number;
  pagesCompleted: number;
  pagesFailed: number;
  requestsMade: number;
  coverageComplete: boolean;
  budgetExhausted: boolean;
  partialReason: string | null;
}

export class BoundedCrawler {
  constructor(private readonly scanner: SinglePageScannerContract) {}

  async crawl(siteId: string, siteOrigin: string, budget: ScanBudget): Promise<CrawlResult> {
    const started = Date.now();
    const startUrl = normalizeCrawlUrl(siteOrigin);
    const queue: CrawlQueueItem[] = [
      { url: startUrl, crawlKey: startUrl, depth: 0, parentUrl: null },
    ];
    const seen = new Set([startUrl]);
    const pages: CrawlPage[] = [];
    const maximumQueueSize = Math.max(
      budget.maximumPages,
      budget.maximumPages * MAX_CRAWL_QUEUE_MULTIPLIER,
    );
    let partialReason: string | null = null;
    let budgetExhausted = false;
    let requestsMade = 0;

    while (queue.length > 0 && pages.length < budget.maximumPages) {
      const elapsed = Date.now() - started;
      const remainingRuntime = budget.maximumTotalRuntimeMs - elapsed;
      if (remainingRuntime <= 0) {
        partialReason = 'TOTAL_RUNTIME_EXCEEDED';
        budgetExhausted = true;
        break;
      }
      const available = budget.maximumPages - pages.length;
      const batch = queue.splice(0, Math.min(budget.crawlerConcurrency, available));
      const results = await Promise.all(
        batch.map(async (item): Promise<CrawlPage> => {
          const pageRuntime = Math.max(
            1,
            Math.min(
              budget.maximumTotalRuntimeMs - (Date.now() - started),
              budget.maximumTotalRuntimeMs,
            ),
          );
          try {
            const result = await this.scanner.scan(
              siteId,
              siteOrigin,
              {
                ...budget,
                maximumPages: 1,
                maximumCrawlDepth: 0,
                crawlerConcurrency: 1,
                maximumTotalRuntimeMs: pageRuntime,
              },
              item.url,
            );
            return { ...item, outcome: 'completed', result };
          } catch (error) {
            if (!(error instanceof SinglePageScannerError)) throw error;
            if (item.depth === 0) throw error;
            return {
              ...item,
              outcome: 'failed',
              failureCode: error.code,
              metrics: error.metrics,
            };
          }
        }),
      );

      for (const page of results) {
        pages.push(page);
        requestsMade +=
          page.outcome === 'completed' ? page.result.requestCount : page.metrics.requestCount;
        if (page.outcome === 'failed') {
          partialReason ??= 'PAGE_FAILURE';
          if (page.failureCode === 'SCAN_RUNTIME_EXCEEDED') {
            partialReason = 'TOTAL_RUNTIME_EXCEEDED';
            budgetExhausted = true;
          }
          continue;
        }
        if (page.depth >= budget.maximumCrawlDepth) continue;
        for (const href of page.result.discoveredLinks) {
          const eligible = eligibleCrawlUrl(siteOrigin, page.result.finalUrl, href);
          if (!eligible || seen.has(eligible.crawlKey)) continue;
          if (seen.size >= maximumQueueSize) {
            partialReason ??= 'DISCOVERY_LIMIT_EXCEEDED';
            budgetExhausted = true;
            break;
          }
          seen.add(eligible.crawlKey);
          queue.push({
            url: eligible.url,
            crawlKey: eligible.crawlKey,
            depth: page.depth + 1,
            parentUrl: page.result.finalUrl,
          });
        }
      }
      if (partialReason === 'TOTAL_RUNTIME_EXCEEDED') break;
    }

    if (queue.length > 0 && pages.length >= budget.maximumPages) {
      partialReason ??= 'PAGE_LIMIT_EXCEEDED';
      budgetExhausted = true;
    }
    const pagesCompleted = pages.filter(({ outcome }) => outcome === 'completed').length;
    const pagesFailed = pages.length - pagesCompleted;
    const coverageComplete =
      partialReason === null && !budgetExhausted && pagesFailed === 0 && queue.length === 0;
    return {
      pages,
      pagesDiscovered: seen.size,
      pagesAttempted: pages.length,
      pagesCompleted,
      pagesFailed,
      requestsMade,
      coverageComplete,
      budgetExhausted,
      partialReason,
    };
  }
}
