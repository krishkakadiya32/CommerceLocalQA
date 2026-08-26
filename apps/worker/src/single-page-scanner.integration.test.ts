import { createServer, type Server } from 'node:http';

import { MVP_SCAN_LIMITS, type ScanBudget } from '@accesspulse/shared';
import {
  isSameOrigin,
  NetworkSecurityError,
  type BrowserNetworkSecurityPolicy,
  type ValidatedDestination,
} from '@accesspulse/shared/network-security';
import { chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  PlaywrightSinglePageScanner,
  SCANNER_FAILURE_CODES,
  SinglePageScannerError,
  normalizeAxeResults,
  type BrowserPolicyFactory,
  type ChromiumLauncher,
} from './single-page-scanner.js';
import { BoundedCrawler } from './bounded-crawler.js';

const baseBudget: ScanBudget = {
  version: 1,
  maximumPages: 1,
  maximumCrawlDepth: 0,
  maximumRedirects: MVP_SCAN_LIMITS.maximumRedirects,
  // A cold Chromium start on constrained Windows/Docker CI hosts can exceed
  // ten seconds; this remains below the trusted production ceiling.
  maximumTotalRuntimeMs: 30_000,
  perPageTimeoutMs: 5_000,
  maximumResponseBytes: MVP_SCAN_LIMITS.maximumResponseBytes,
  maximumRequestsPerPage: MVP_SCAN_LIMITS.maximumRequestsPerPage,
  crawlerConcurrency: 1,
};

class LocalFixturePolicy implements BrowserNetworkSecurityPolicy {
  constructor(private readonly origin: string) {}

  validateInitialNavigation(input: string): Promise<ValidatedDestination> {
    return this.allowFixture(input);
  }

  validateDocumentNavigation(input: string): Promise<ValidatedDestination> {
    return this.allowFixture(input);
  }

  validateSubresource(input: string): Promise<ValidatedDestination> {
    return this.allowFixture(input);
  }

  normalizeDiscoveredUrl(): string {
    throw new NetworkSecurityError('UNSAFE_DESTINATION', 'Crawling is disabled.');
  }

  private allowFixture(input: string): Promise<ValidatedDestination> {
    const url = new URL(input);
    if (!['http:', 'https:'].includes(url.protocol) || !isSameOrigin(this.origin, input)) {
      return Promise.reject(
        new NetworkSecurityError('UNSAFE_DESTINATION', 'Fixture policy blocked the request.'),
      );
    }
    return Promise.resolve({
      url: url.href,
      addresses: [{ address: '127.0.0.1', family: 4 }],
    });
  }
}

describe('bounded Playwright single-page scanner', { timeout: 45_000 }, () => {
  let server: Server;
  let origin: string;
  let privateServer: Server;
  let privateHits = 0;
  let frameHits = 0;

  beforeAll(async () => {
    privateServer = createServer((_request, response) => {
      privateHits += 1;
      response.writeHead(200, { 'Content-Type': 'image/png' }).end('private');
    });
    privateServer.on('upgrade', (request, socket) => {
      privateHits += 1;
      socket.destroy();
    });
    await new Promise<void>((resolve) => privateServer.listen(0, '127.0.0.1', resolve));
    const privatePort = (privateServer.address() as { port: number }).port;
    server = createServer((request, response) => {
      const path = request.url ?? '/';
      if (path === '/accessible') {
        response
          .writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
          .end(
            '<!doctype html><html lang="en"><head><title>Accessible fixture</title></head><body><main><h1>Fixture</h1><p>Plain content.</p></main></body></html>',
          );
        return;
      }
      if (path === '/inaccessible') {
        response
          .writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
          .end(
            '<!doctype html><html lang="en"><head><title>Known violations</title></head><body><main><h1>Fixture</h1><img id="hero" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=="><button id="empty-button"></button></main></body></html>',
          );
        return;
      }
      if (path === '/crawl') {
        response
          .writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
          .end(
            '<!doctype html><html lang="en"><head><title>Crawl root</title></head><body><main><h1>Root</h1><a href="/about">About</a><a href="/about#team">Duplicate</a><a href="/pricing?utm_source=test">Pricing</a><a href="/products?product=123">Product</a><a href="/logout">Logout</a><a href="https://other.example.test/page">Other origin</a></main></body></html>',
          );
        return;
      }
      if (path === '/about') {
        response
          .writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
          .end(
            '<!doctype html><html lang="en"><head><title>About</title></head><body><main><h1>About</h1></main></body></html>',
          );
        return;
      }
      if (path.startsWith('/pricing')) {
        response
          .writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
          .end(
            '<!doctype html><html lang="en"><head><title>Pricing</title></head><body><main><h1>Pricing</h1><img id="pricing-hero"></main></body></html>',
          );
        return;
      }
      if (path.startsWith('/products?product=123')) {
        response
          .writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
          .end(
            '<!doctype html><html lang="en"><head><title>Product</title></head><body><main><h1>Product</h1></main></body></html>',
          );
        return;
      }
      if (path === '/private-subresource') {
        response
          .writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
          .end(
            `<!doctype html><html lang="en"><head><title>Blocked</title></head><body><main><h1>Blocked request</h1><img alt="safe description" src="http://127.0.0.1:${privatePort}/secret.png"></main></body></html>`,
          );
        return;
      }
      if (path === '/dangerous-behavior') {
        response
          .writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
          .end(
            `<!doctype html><html lang="en"><head><title>Dangerous</title></head><body><main><h1>Dangerous requests</h1><iframe src="/frame"></iframe><img alt="file" src="file:///etc/passwd"><img alt="ftp" src="ftp://127.0.0.1/file"></main><script>new WebSocket('ws://127.0.0.1:${privatePort}/socket'); window.open('http://127.0.0.1:${privatePort}/popup');</script></body></html>`,
          );
        return;
      }
      if (path === '/frame') {
        frameHits += 1;
        response.writeHead(200, { 'Content-Type': 'text/html' }).end('<p>frame</p>');
        return;
      }
      if (path === '/heavy') {
        const images = Array.from(
          { length: 12 },
          (_, index) => `<img alt="asset ${index}" src="/pixel?i=${index}">`,
        ).join('');
        response
          .writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
          .end(
            `<!doctype html><html lang="en"><head><title>Heavy</title></head><body>${images}</body></html>`,
          );
        return;
      }
      if (path.startsWith('/pixel')) {
        response.writeHead(200, { 'Content-Type': 'image/gif' }).end('GIF89a');
        return;
      }
      if (path === '/oversized') {
        response
          .writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
          .end(
            `<!doctype html><html lang="en"><head><title>Large</title></head><body>${'x'.repeat(200_000)}</body></html>`,
          );
        return;
      }
      if (path === '/hang') return;
      if (path === '/unsafe-redirect') {
        response.writeHead(302, { Location: `http://127.0.0.1:${privatePort}/internal` }).end();
        return;
      }
      response.writeHead(404, { 'Content-Type': 'text/plain' }).end('missing');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;
    origin = `http://fixture.accesspulse.test:${port}`;
  });

  afterAll(async () => {
    server.closeAllConnections();
    privateServer.closeAllConnections();
    await Promise.all([
      new Promise<void>((resolve) => server.close(() => resolve())),
      new Promise<void>((resolve) => privateServer.close(() => resolve())),
    ]);
  });

  const scannerFor = (url: string, launcher?: ChromiumLauncher) => {
    const factory: BrowserPolicyFactory = { create: () => new LocalFixturePolicy(url) };
    return new PlaywrightSinglePageScanner(factory, launcher);
  };

  it('launches Chromium, completes an accessible fixture, and closes the browser', async () => {
    let closed = 0;
    const launcher: ChromiumLauncher = {
      launch: async (options) => {
        const browser = await chromium.launch(options);
        browser.on('disconnected', () => {
          closed += 1;
        });
        return browser;
      },
    };
    const url = `${origin}/accessible`;
    const result = await scannerFor(url, launcher).scan('site-a', url, baseBudget);
    expect(result).toMatchObject({ finalUrl: url, httpStatus: 200, title: 'Accessible fixture' });
    expect(result.findings).toEqual([]);
    expect(result.screenshot?.contentType).toBe('image/png');
    expect(result.screenshot?.body.byteLength).toBeGreaterThan(8);
    expect(result.screenshot?.body.byteLength).toBeLessThanOrEqual(1_500_000);
    expect([...result.screenshot!.body.slice(0, 8)]).toEqual([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    expect(result.requestCount).toBeGreaterThanOrEqual(1);
    expect(closed).toBe(1);
  });

  it('detects exact axe rules and normalizes bounded deterministic evidence', async () => {
    const url = `${origin}/inaccessible`;
    const result = await scannerFor(url).scan('site-a', url, baseBudget);
    const rules = result.findings.map(({ axeRuleId }) => axeRuleId);
    expect(rules).toContain('image-alt');
    expect(rules).toContain('button-name');
    const image = result.findings.find(({ axeRuleId }) => axeRuleId === 'image-alt')!;
    expect(image.stableLocator).toBe('#hero');
    expect(image.htmlSnippet).toBe('<img id="hero">');
    expect(image.tags).toContain('wcag2a');
    expect(image.fingerprint).toHaveLength(64);
    expect(JSON.stringify(result.findings)).not.toMatch(/data:image|R0lGOD|password|token/);
  });

  it('deduplicates duplicate normalized axe nodes by fingerprint', () => {
    const violation = {
      id: 'image-alt',
      impact: 'critical' as const,
      tags: ['wcag2a'],
      description: 'Images must have alternate text',
      help: 'Images must have alternate text',
      helpUrl: 'https://dequeuniversity.com/rules/axe/image-alt',
      nodes: [
        {
          impact: 'critical' as const,
          html: '<img id="hero" src="secret">',
          target: ['#hero'],
          failureSummary: 'Fix alt',
          any: [],
          all: [],
          none: [],
        },
        {
          impact: 'critical' as const,
          html: '<img id="hero" src="other">',
          target: ['#hero'],
          failureSummary: 'Fix alt',
          any: [],
          all: [],
          none: [],
        },
      ],
    };
    expect(normalizeAxeResults('site-a', `${origin}/`, { violations: [violation] })).toHaveLength(
      1,
    );
  });

  it('blocks private cross-origin subresources before they reach the private server', async () => {
    privateHits = 0;
    const url = `${origin}/private-subresource`;
    const result = await scannerFor(url).scan('site-a', url, baseBudget);
    expect(result.blockedRequestCount).toBeGreaterThanOrEqual(1);
    expect(privateHits).toBe(0);
  });

  it('blocks frames, popups, WebSockets, file, and FTP browser behavior', async () => {
    privateHits = 0;
    frameHits = 0;
    const url = `${origin}/dangerous-behavior`;
    const result = await scannerFor(url).scan('site-a', url, baseBudget);
    expect(result.blockedRequestCount).toBeGreaterThanOrEqual(1);
    expect(frameHits).toBe(0);
    expect(privateHits).toBe(0);
  });

  it('enforces request, response byte, navigation, and total runtime budgets with cleanup', async () => {
    await expect(
      scannerFor(`${origin}/heavy`).scan('site-a', `${origin}/heavy`, {
        ...baseBudget,
        maximumRequestsPerPage: 3,
      }),
    ).rejects.toMatchObject({ code: SCANNER_FAILURE_CODES.requestLimit });

    await expect(
      scannerFor(`${origin}/oversized`).scan('site-a', `${origin}/oversized`, {
        ...baseBudget,
        maximumResponseBytes: 2_000,
      }),
    ).rejects.toMatchObject({ code: SCANNER_FAILURE_CODES.responseLimit });

    await expect(
      scannerFor(`${origin}/hang`).scan('site-a', `${origin}/hang`, {
        ...baseBudget,
        perPageTimeoutMs: 300,
        maximumTotalRuntimeMs: 10_000,
      }),
    ).rejects.toMatchObject({ code: SCANNER_FAILURE_CODES.navigationTimeout });

    await expect(
      scannerFor(`${origin}/hang`).scan('site-a', `${origin}/hang`, {
        ...baseBudget,
        perPageTimeoutMs: 2_000,
        maximumTotalRuntimeMs: 300,
      }),
    ).rejects.toMatchObject({ code: SCANNER_FAILURE_CODES.totalRuntime });
  });

  it('blocks an unsafe cross-origin redirect before the private target is contacted', async () => {
    privateHits = 0;
    const url = `${origin}/unsafe-redirect`;
    await expect(scannerFor(url).scan('site-a', url, baseBudget)).rejects.toBeInstanceOf(
      SinglePageScannerError,
    );
    expect(privateHits).toBe(0);
  });

  it('runs a real bounded multi-page Playwright and axe crawl with normalized discovery', async () => {
    const startUrl = `${origin}/crawl`;
    const result = await new BoundedCrawler(scannerFor(startUrl)).crawl('site-a', startUrl, {
      ...baseBudget,
      maximumPages: 4,
      maximumCrawlDepth: 1,
      crawlerConcurrency: 2,
      maximumTotalRuntimeMs: 30_000,
    });
    expect(result).toMatchObject({
      pagesDiscovered: 4,
      pagesAttempted: 4,
      pagesCompleted: 4,
      pagesFailed: 0,
      coverageComplete: true,
    });
    const routes = result.pages
      .filter((page) => page.outcome === 'completed')
      .map((page) => page.result.normalizedRoute);
    expect(routes).toEqual(
      expect.arrayContaining(['/crawl', '/about', '/pricing', '/products?product=123']),
    );
    const pricing = result.pages.find(
      (page) => page.outcome === 'completed' && page.result.normalizedRoute === '/pricing',
    );
    expect(
      pricing?.outcome === 'completed'
        ? pricing.result.findings.map(({ axeRuleId }) => axeRuleId)
        : [],
    ).toContain('image-alt');
  });
});
