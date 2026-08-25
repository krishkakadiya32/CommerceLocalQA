import { describe, expect, it } from 'vitest';

import { parseWorkerEnvironment } from './config.js';

describe('parseWorkerEnvironment', () => {
  it('uses a bounded default concurrency', () => {
    expect(
      parseWorkerEnvironment({
        DATABASE_URL: 'postgresql://local.test/accesspulse',
        REDIS_URL: 'redis://localhost:6379',
      }),
    ).toMatchObject({
      DATABASE_URL: 'postgresql://local.test/accesspulse',
      REDIS_URL: 'redis://localhost:6379',
      WORKER_CONCURRENCY: 2,
      ORCHESTRATION_LEASE_MS: 60_000,
    });
  });

  it('rejects non-Redis URL schemes', () => {
    expect(() =>
      parseWorkerEnvironment({
        DATABASE_URL: 'postgresql://local.test/accesspulse',
        REDIS_URL: 'https://example.com',
      }),
    ).toThrow();
  });
});
