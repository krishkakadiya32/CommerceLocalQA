import type { ScanBudget } from '@accesspulse/shared';
import { describe, expect, it } from 'vitest';

import { BoundedCrawler } from './bounded-crawler.js';
import {
  SinglePageScannerError,
  type SinglePageScannerContract,
  type SinglePageScanResult,
} from './single-page-scanner.js';

const budget: ScanBudget = {
  version: 1,
  maximumPages: 5,
  maximumCrawlDepth: 2,
  maximumRedirects: 2,
  maximumTotalRuntimeMs: 10_000,
  perPageTimeoutMs: 1_000,
  maximumResponseBytes: 100_000,
  maximumRequestsPerPage: 20,
  crawlerConcurrency: 2,
};

function page(url: string, links: string[] = []): SinglePageScanResult {
  return {
    normalizedRoute: new URL(url).pathname + new URL(url).search,
    finalUrl: url,
    httpStatus: 200,
    title: url,
    durationMs: 1,
    requestCount: 1,
    responseBytes: 10,
    blockedRequestCount: 0,
    discoveredLinks: links,
    findings: [],
  };
}

describe('bounded BFS crawler', () => {
  it('deduplicates fragments/tracking, preserves meaningful queries, and respects depth', async () => {
    const visited: string[] = [];
    const scanner: SinglePageScannerContract = {
      scan: (_site, _origin, _budget, target = _origin) => {
        visited.push(target);
        if (target.endsWith('/')) {
          return Promise.resolve(
            page(target, [
              '/about',
              '/about#team',
              '/about?utm_source=x',
              '/products?page=1',
              '/products?page=2',
              '/logout',
              'https://other.test/',
            ]),
          );
        }
        return Promise.resolve(page(target, ['/deep']));
      },
    };
    const result = await new BoundedCrawler(scanner).crawl(
      'site-a',
      'https://example.test/',
      budget,
    );
    expect(visited).toEqual([
      'https://example.test/',
      'https://example.test/about',
      'https://example.test/products?page=1',
      'https://example.test/products?page=2',
      'https://example.test/deep',
    ]);
    expect(result).toMatchObject({ pagesCompleted: 5, coverageComplete: true });
  });

  it('enforces page limits and marks coverage partial', async () => {
    const scanner: SinglePageScannerContract = {
      scan: (_site, _origin, _budget, target = _origin) =>
        Promise.resolve(page(target, ['/a', '/b', '/c'])),
    };
    const result = await new BoundedCrawler(scanner).crawl('site-a', 'https://example.test/', {
      ...budget,
      maximumPages: 2,
    });
    expect(result).toMatchObject({
      pagesAttempted: 2,
      coverageComplete: false,
      budgetExhausted: true,
      partialReason: 'PAGE_LIMIT_EXCEEDED',
    });
  });

  it('continues after a child failure but treats root failure as fatal', async () => {
    const scanner: SinglePageScannerContract = {
      scan: (_site, _origin, _budget, target = _origin) =>
        target.endsWith('/bad')
          ? Promise.reject(
              new SinglePageScannerError('PAGE_NAVIGATION_TIMEOUT', {
                finalUrl: target,
                httpStatus: null,
                durationMs: 10,
                requestCount: 1,
                responseBytes: 0,
              }),
            )
          : Promise.resolve(page(target, ['/bad', '/good'])),
    };
    const result = await new BoundedCrawler(scanner).crawl(
      'site-a',
      'https://example.test/',
      budget,
    );
    expect(result).toMatchObject({ pagesCompleted: 2, pagesFailed: 1, coverageComplete: false });

    const fatal: SinglePageScannerContract = {
      scan: (_site, _origin, _budget, target = _origin) =>
        Promise.reject(
          new SinglePageScannerError('PAGE_NAVIGATION_TIMEOUT', {
            finalUrl: target,
            httpStatus: null,
            durationMs: 10,
            requestCount: 1,
            responseBytes: 0,
          }),
        ),
    };
    await expect(
      new BoundedCrawler(fatal).crawl('site-a', 'https://example.test/', budget),
    ).rejects.toMatchObject({ code: 'PAGE_NAVIGATION_TIMEOUT' });
  });
});
