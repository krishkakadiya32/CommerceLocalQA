import type { ScanBudget } from '@accesspulse/shared';

export type LifecycleStatus =
  | 'open'
  | 'fixed'
  | 'regressed'
  | 'ignored'
  | 'needs_manual_review';

export function lifecycleWhenSeen(
  status: LifecycleStatus,
  ignoredPreviousStatus: LifecycleStatus | null,
): { status: LifecycleStatus; ignoredPreviousStatus: LifecycleStatus | null; regressed: boolean } {
  if (status === 'fixed') {
    return { status: 'regressed', ignoredPreviousStatus: null, regressed: true };
  }
  if (status === 'ignored') {
    const previous = ignoredPreviousStatus ?? 'open';
    return {
      status: 'ignored',
      ignoredPreviousStatus: previous === 'fixed' ? 'regressed' : previous,
      regressed: previous === 'fixed',
    };
  }
  return { status, ignoredPreviousStatus, regressed: false };
}

export interface ComparableScan {
  status: string;
  coverageComplete: boolean;
  scannerVersion: number;
  fingerprintVersion: number;
  crawlScopeVersion: number;
  configSnapshot: unknown;
}

function comparableScope(left: ScanBudget, right: ScanBudget): boolean {
  return (
    left.version === right.version &&
    left.maximumPages === right.maximumPages &&
    left.maximumCrawlDepth === right.maximumCrawlDepth
  );
}

export function canMarkIssueFixed(input: {
  current: ComparableScan;
  previous: ComparableScan;
  issueFingerprintVersion: number;
  issueRoute: string;
  successfullyScannedRoutes: ReadonlySet<string>;
  parseBudget(value: unknown): ScanBudget | null;
}): boolean {
  const { current, previous } = input;
  if (current.status !== 'completed' || !current.coverageComplete) return false;
  if (previous.status !== 'completed' || !previous.coverageComplete) return false;
  if (!input.successfullyScannedRoutes.has(input.issueRoute)) return false;
  if (
    current.scannerVersion !== previous.scannerVersion ||
    current.fingerprintVersion !== previous.fingerprintVersion ||
    current.crawlScopeVersion !== previous.crawlScopeVersion ||
    current.fingerprintVersion !== input.issueFingerprintVersion
  ) {
    return false;
  }
  const currentBudget = input.parseBudget(current.configSnapshot);
  const previousBudget = input.parseBudget(previous.configSnapshot);
  return Boolean(currentBudget && previousBudget && comparableScope(currentBudget, previousBudget));
}
