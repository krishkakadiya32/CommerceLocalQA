import axeCore, { type AxeResults, type Result as AxeViolation } from 'axe-core';
import {
  createIssueFingerprint,
  evidenceHash,
  minimizePersistedUrl,
  normalizePageRoute,
  normalizeStableLocator,
  sanitizeElementSnippet,
  truncateEvidenceSummary,
  truncatePageTitle,
} from '@accesspulse/shared/scanner-evidence';
import {
  NetworkSecurityError,
  SameOriginBrowserNetworkPolicy,
  type BrowserNetworkSecurityPolicy,
  type ResolvedAddress,
  type ValidatedDestination,
} from '@accesspulse/shared/network-security';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';

import type { ScanBudget } from '@accesspulse/shared';
import { MAX_DISCOVERED_LINKS_PER_PAGE } from '@accesspulse/shared';

export const SCANNER_FAILURE_CODES = {
  navigationTimeout: 'PAGE_NAVIGATION_TIMEOUT',
  totalRuntime: 'SCAN_RUNTIME_EXCEEDED',
  requestLimit: 'PAGE_REQUEST_LIMIT_EXCEEDED',
  responseLimit: 'PAGE_RESPONSE_BYTES_EXCEEDED',
  redirectLimit: 'PAGE_REDIRECT_LIMIT_EXCEEDED',
  unsafeNavigation: 'UNSAFE_BROWSER_NAVIGATION',
  invalidContentType: 'INVALID_PAGE_CONTENT_TYPE',
  browserCrash: 'BROWSER_FAILURE',
  axeFailure: 'AXE_EXECUTION_FAILED',
} as const;

export interface NormalizedFinding {
  axeRuleId: string;
  impact: 'minor' | 'moderate' | 'serious' | 'critical' | 'needs_review';
  title: string;
  description: string;
  helpUrl: string;
  tags: string[];
  stableLocator: string;
  evidenceHash: string;
  failureSummary: string;
  htmlSnippet: string;
  axeTarget: string[];
  fingerprint: string;
}

export interface SinglePageScanResult {
  normalizedRoute: string;
  finalUrl: string;
  httpStatus: number | null;
  title: string;
  durationMs: number;
  requestCount: number;
  responseBytes: number;
  blockedRequestCount: number;
  discoveredLinks: string[];
  findings: NormalizedFinding[];
  screenshot?: { body: Uint8Array; contentType: 'image/png' };
  artifactFailureCode?: 'SCREENSHOT_CAPTURE_FAILED';
}

export class SinglePageScannerError extends Error {
  constructor(
    readonly code: string,
    readonly metrics: {
      finalUrl: string;
      httpStatus: number | null;
      durationMs: number;
      requestCount: number;
      responseBytes: number;
    },
  ) {
    super(code);
    this.name = 'SinglePageScannerError';
  }
}

export interface BrowserPolicyFactory {
  create(siteOrigin: string): BrowserNetworkSecurityPolicy;
}

export interface ChromiumLauncher {
  launch(options: Parameters<typeof chromium.launch>[0]): Promise<Browser>;
}

const defaultPolicyFactory: BrowserPolicyFactory = {
  create: (siteOrigin) => new SameOriginBrowserNetworkPolicy(siteOrigin),
};

const defaultLauncher: ChromiumLauncher = { launch: (options) => chromium.launch(options) };

function impactOf(value: AxeViolation['impact']): NormalizedFinding['impact'] {
  return value === 'minor' || value === 'moderate' || value === 'serious' || value === 'critical'
    ? value
    : 'needs_review';
}

function pinnedAddressArgument(hostname: string, resolved: ResolvedAddress): string {
  const address = resolved.family === 6 ? `[${resolved.address}]` : resolved.address;
  return `--host-resolver-rules=MAP ${hostname} ${address},EXCLUDE localhost`;
}

export function normalizeAxeResults(
  siteId: string,
  pageUrl: string,
  results: Pick<AxeResults, 'violations'>,
): NormalizedFinding[] {
  const normalizedRoute = normalizePageRoute(pageUrl);
  const byFingerprint = new Map<string, NormalizedFinding>();
  for (const violation of results.violations) {
    for (const node of violation.nodes) {
      const failureSummary = truncateEvidenceSummary(node.failureSummary ?? violation.description);
      const htmlSnippet = sanitizeElementSnippet(node.html);
      const stableLocator = normalizeStableLocator(node.target, htmlSnippet, failureSummary);
      const fingerprint = createIssueFingerprint({
        siteId,
        normalizedRoute,
        axeRuleId: violation.id,
        stableLocator,
      });
      if (byFingerprint.has(fingerprint)) continue;
      byFingerprint.set(fingerprint, {
        axeRuleId: violation.id,
        impact: impactOf(node.impact ?? violation.impact),
        title: truncateEvidenceSummary(violation.help),
        description: truncateEvidenceSummary(violation.description),
        helpUrl: violation.helpUrl.slice(0, 2_048),
        tags: violation.tags.slice(0, 50).map((tag) => tag.slice(0, 100)),
        stableLocator,
        evidenceHash: evidenceHash(htmlSnippet, failureSummary),
        failureSummary,
        htmlSnippet,
        axeTarget: node.target
          .filter((part): part is string => typeof part === 'string')
          .slice(0, 10),
        fingerprint,
      });
    }
  }
  return [...byFingerprint.values()];
}

export interface SinglePageScannerContract {
  scan(
    siteId: string,
    siteOrigin: string,
    budget: ScanBudget,
    targetUrl?: string,
  ): Promise<SinglePageScanResult>;
}

export class PlaywrightSinglePageScanner implements SinglePageScannerContract {
  constructor(
    private readonly policyFactory: BrowserPolicyFactory = defaultPolicyFactory,
    private readonly launcher: ChromiumLauncher = defaultLauncher,
  ) {}

  async scan(
    siteId: string,
    siteOrigin: string,
    budget: ScanBudget,
    targetUrl = siteOrigin,
  ): Promise<SinglePageScanResult> {
    const started = Date.now();
    const policy = this.policyFactory.create(siteOrigin);
    let initial: ValidatedDestination;
    try {
      initial = await policy.validateInitialNavigation(targetUrl);
    } catch (error) {
      throw this.errorFor(error, started, targetUrl, null, 0, 0);
    }
    const initialUrl = new URL(initial.url);
    let browser: Browser | undefined;
    let context: BrowserContext | undefined;
    let page: Page | undefined;
    let requestCount = 0;
    let responseBytes = 0;
    let redirects = 0;
    let mainNavigationSeen = false;
    let blockedRequestCount = 0;
    let httpStatus: number | null = null;
    let finalUrl = initial.url;
    let fatalCode: string | undefined;
    let totalTimer: ReturnType<typeof setTimeout> | undefined;

    const scanOperation = async (): Promise<SinglePageScanResult> => {
      const productionBrowser = process.env.NODE_ENV === 'production';
      browser = await this.launcher.launch({
        headless: true,
        ...(productionBrowser ? { channel: 'chromium' as const } : {}),
        chromiumSandbox: productionBrowser,
        args: [
          '--disable-dev-shm-usage',
          '--disable-background-networking',
          '--disable-component-update',
          '--disable-default-apps',
          '--disable-sync',
          '--metrics-recording-only',
          '--no-first-run',
          '--no-proxy-server',
          pinnedAddressArgument(initialUrl.hostname, initial.addresses[0]!),
        ],
      });
      context = await browser.newContext({
        acceptDownloads: false,
        serviceWorkers: 'block',
        javaScriptEnabled: true,
        ignoreHTTPSErrors: false,
        viewport: { width: 1_280, height: 720 },
      });
      await context.addInitScript({
        content:
          "Object.defineProperty(window,'open',{value:()=>null,configurable:false});HTMLFormElement.prototype.submit=function(){};document.addEventListener('submit',event=>event.preventDefault(),true);",
      });
      page = await context.newPage();
      page.setDefaultNavigationTimeout(budget.perPageTimeoutMs);
      page.setDefaultTimeout(Math.min(budget.perPageTimeoutMs, budget.maximumTotalRuntimeMs));
      page.on('dialog', (dialog) => void dialog.dismiss().catch(() => undefined));
      page.on('popup', (popup) => void popup.close().catch(() => undefined));
      page.on('download', (download) => void download.cancel().catch(() => undefined));
      await context.routeWebSocket(/.*/, (webSocket) => webSocket.close());

      const cdp = await context.newCDPSession(page);
      await cdp.send('Network.enable');
      await cdp.send('Fetch.enable', {
        patterns: [{ urlPattern: '*', requestStage: 'Request' }],
        handleAuthRequests: true,
      });
      const frameTree = await cdp.send('Page.getFrameTree');
      const mainFrameId = frameTree.frameTree.frame.id;
      cdp.on('Network.dataReceived', ({ dataLength }) => {
        responseBytes += Math.max(0, Math.floor(dataLength));
        if (responseBytes > budget.maximumResponseBytes) {
          fatalCode = SCANNER_FAILURE_CODES.responseLimit;
          void page?.close().catch(() => undefined);
        }
      });

      cdp.on('Fetch.authRequired', ({ requestId }) => {
        void cdp
          .send('Fetch.continueWithAuth', {
            requestId,
            authChallengeResponse: { response: 'CancelAuth' },
          })
          .catch(() => undefined);
      });
      cdp.on('Fetch.requestPaused', (paused) => {
        void (async () => {
          const request = paused.request;
          const resourceType = paused.resourceType;
          requestCount += 1;
          if (requestCount > budget.maximumRequestsPerPage) {
            fatalCode = SCANNER_FAILURE_CODES.requestLimit;
            await cdp.send('Fetch.failRequest', {
              requestId: paused.requestId,
              errorReason: 'BlockedByClient',
            });
            return;
          }
          if (!['GET', 'HEAD'].includes(request.method)) {
            blockedRequestCount += 1;
            await cdp.send('Fetch.failRequest', {
              requestId: paused.requestId,
              errorReason: 'BlockedByClient',
            });
            return;
          }
          const isMainDocument = resourceType === 'Document' && paused.frameId === mainFrameId;
          if (resourceType === 'Document' && !isMainDocument) {
            blockedRequestCount += 1;
            await cdp.send('Fetch.failRequest', {
              requestId: paused.requestId,
              errorReason: 'BlockedByClient',
            });
            return;
          }
          if (isMainDocument) {
            if (mainNavigationSeen && !paused.redirectedRequestId) {
              fatalCode = SCANNER_FAILURE_CODES.unsafeNavigation;
              await cdp.send('Fetch.failRequest', {
                requestId: paused.requestId,
                errorReason: 'BlockedByClient',
              });
              return;
            }
            mainNavigationSeen = true;
            if (paused.redirectedRequestId) {
              redirects += 1;
              if (redirects > budget.maximumRedirects) {
                fatalCode = SCANNER_FAILURE_CODES.redirectLimit;
                await cdp.send('Fetch.failRequest', {
                  requestId: paused.requestId,
                  errorReason: 'BlockedByClient',
                });
                return;
              }
            }
          }
          try {
            if (isMainDocument) await policy.validateDocumentNavigation(request.url);
            else await policy.validateSubresource(request.url);
            await cdp.send('Fetch.continueRequest', { requestId: paused.requestId });
          } catch {
            blockedRequestCount += 1;
            if (isMainDocument) fatalCode = SCANNER_FAILURE_CODES.unsafeNavigation;
            await cdp.send('Fetch.failRequest', {
              requestId: paused.requestId,
              errorReason: 'BlockedByClient',
            });
          }
        })().catch(() => {
          fatalCode ??= SCANNER_FAILURE_CODES.browserCrash;
          void page?.close().catch(() => undefined);
        });
      });

      const response = await page.goto(initial.url, {
        waitUntil: 'domcontentloaded',
        timeout: budget.perPageTimeoutMs,
      });
      finalUrl = minimizePersistedUrl(page.url());
      httpStatus = response?.status() ?? null;
      if (fatalCode) throw new Error(fatalCode);
      const contentType = response?.headers()['content-type']?.toLowerCase() ?? '';
      if (
        !contentType.startsWith('text/html') &&
        !contentType.startsWith('application/xhtml+xml')
      ) {
        throw new Error(SCANNER_FAILURE_CODES.invalidContentType);
      }
      await page.waitForTimeout(
        Math.min(250, Math.max(0, budget.maximumTotalRuntimeMs - (Date.now() - started))),
      );
      if (fatalCode) throw new Error(fatalCode);
      try {
        await page.evaluate(axeCore.source);
        const axeResults = await page.evaluate<AxeResults>('axe.run(document)');
        const findings = normalizeAxeResults(siteId, finalUrl, axeResults);
        const discoveredLinks = await page.locator('a[href]').evaluateAll(
          (elements, maximum) =>
            elements
              .slice(0, maximum)
              .map((element) => (element as unknown as { href?: string }).href ?? '')
              .filter(Boolean),
          MAX_DISCOVERED_LINKS_PER_PAGE,
        );
        let screenshot: SinglePageScanResult['screenshot'];
        let artifactFailureCode: SinglePageScanResult['artifactFailureCode'];
        try {
          const body = await page.screenshot({
            type: 'png',
            fullPage: false,
            animations: 'disabled',
            caret: 'hide',
            timeout: Math.min(5_000, budget.perPageTimeoutMs),
          });
          screenshot = { body, contentType: 'image/png' };
        } catch {
          artifactFailureCode = 'SCREENSHOT_CAPTURE_FAILED';
        }
        return {
          normalizedRoute: normalizePageRoute(finalUrl),
          finalUrl,
          httpStatus,
          title: truncatePageTitle(await page.title()),
          durationMs: Date.now() - started,
          requestCount,
          responseBytes,
          blockedRequestCount,
          discoveredLinks,
          findings,
          ...(screenshot ? { screenshot } : {}),
          ...(artifactFailureCode ? { artifactFailureCode } : {}),
        };
      } catch (error) {
        if (
          error instanceof Error &&
          Object.values(SCANNER_FAILURE_CODES).includes(error.message as never)
        ) {
          throw error;
        }
        throw new Error(SCANNER_FAILURE_CODES.axeFailure, { cause: error });
      }
    };

    try {
      const runtimeLimit = new Promise<never>((_resolve, reject) => {
        totalTimer = setTimeout(() => {
          fatalCode = SCANNER_FAILURE_CODES.totalRuntime;
          void page?.close().catch(() => undefined);
          reject(new Error(SCANNER_FAILURE_CODES.totalRuntime));
        }, budget.maximumTotalRuntimeMs);
      });
      return await Promise.race([scanOperation(), runtimeLimit]);
    } catch (error) {
      throw this.errorFor(
        error,
        started,
        finalUrl,
        httpStatus,
        requestCount,
        responseBytes,
        fatalCode,
      );
    } finally {
      if (totalTimer) clearTimeout(totalTimer);
      await page?.close().catch(() => undefined);
      await context?.close().catch(() => undefined);
      await browser?.close().catch(() => undefined);
    }
  }

  private errorFor(
    error: unknown,
    started: number,
    finalUrl: string,
    httpStatus: number | null,
    requestCount: number,
    responseBytes: number,
    forcedCode?: string,
  ): SinglePageScannerError {
    let code = forcedCode;
    if (!code && error instanceof NetworkSecurityError) code = `NETWORK_${error.code}`;
    if (!code && error instanceof Error && /Timeout/i.test(error.name + error.message)) {
      code = SCANNER_FAILURE_CODES.navigationTimeout;
    }
    if (
      !code &&
      error instanceof Error &&
      Object.values(SCANNER_FAILURE_CODES).includes(error.message as never)
    ) {
      code = error.message;
    }
    return new SinglePageScannerError(code ?? SCANNER_FAILURE_CODES.browserCrash, {
      finalUrl,
      httpStatus,
      durationMs: Date.now() - started,
      requestCount,
      responseBytes,
    });
  }
}
