import 'reflect-metadata';

import { scanJobSchema, type ScanJob } from '@accesspulse/shared';
import { NetworkSecurityError } from '@accesspulse/shared/network-security';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from './app.module.js';
import { configureApplication } from './application.js';
import { appEnvironmentSchema } from './config.js';
import { DatabaseService } from './database/database.service.js';
import { ScanDestinationService } from './scans/scan-destination.service.js';
import { ScanQueueService } from './scans/scan-queue.service.js';

const ORIGIN = 'http://localhost:3000';
const PASSWORD = 'A secure M3 password!';
const runId = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
const emailA = `m3-a-${runId}@example.test`;
const emailB = `m3-b-${runId}@example.test`;
const slugA = `m3-test-a-${runId}`;
const slugB = `m3-test-b-${runId}`;

class FakeScanQueue {
  readonly jobs: ScanJob[] = [];
  failNext = false;

  enqueue(payload: ScanJob): Promise<void> {
    if (this.failNext) {
      this.failNext = false;
      return Promise.reject(new Error('fixture queue unavailable'));
    }
    this.jobs.push(scanJobSchema.parse(payload));
    return Promise.resolve();
  }
}

class FakeDestinationValidator {
  readonly unsafe = new Set<string>();

  validate(origin: string): Promise<void> {
    if (this.unsafe.has(origin)) {
      return Promise.reject(
        new NetworkSecurityError('UNSAFE_DESTINATION', 'fixture unsafe destination'),
      );
    }
    return Promise.resolve();
  }
}

describe('M3 scan API orchestration and tenant isolation', () => {
  let app: INestApplication;
  let database: DatabaseService;
  let userA: ReturnType<typeof request.agent>;
  let userB: ReturnType<typeof request.agent>;
  let organizationAId: string;
  let organizationBId: string;
  let verifiedSiteAId: string;
  let unverifiedSiteAId: string;
  let expiredSiteAId: string;
  let archivedSiteAId: string;
  let queueFailureSiteAId: string;
  let unsafeSiteAId: string;
  let siteBId: string;
  let scanAId: string;
  let scanBId: string;
  const queue = new FakeScanQueue();
  const destination = new FakeDestinationValidator();

  beforeAll(async () => {
    process.env.DATABASE_URL ??=
      'postgresql://accesspulse:accesspulse_local_only@localhost:5432/accesspulse?schema=public';
    process.env.REDIS_URL = 'redis://localhost:6379';
    process.env.NODE_ENV = 'test';
    process.env.AUTH_REQUIRE_EMAIL_VERIFICATION = 'false';
    process.env.WEB_ORIGIN = ORIGIN;
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ScanQueueService)
      .useValue(queue)
      .overrideProvider(ScanDestinationService)
      .useValue(destination)
      .compile();
    app = module.createNestApplication();
    configureApplication(app, appEnvironmentSchema.parse(process.env));
    await app.init();
    database = app.get(DatabaseService);
    userA = request.agent(app.getHttpServer());
    userB = request.agent(app.getHttpServer());

    await userA
      .post('/v1/auth/signup')
      .set('Origin', ORIGIN)
      .send({ email: emailA, password: PASSWORD });
    await userB
      .post('/v1/auth/signup')
      .set('Origin', ORIGIN)
      .send({ email: emailB, password: PASSWORD });
    organizationAId = (
      await userA
        .post('/v1/organizations')
        .set('Origin', ORIGIN)
        .send({ name: 'M3 Organization A', slug: slugA })
    ).body.id as string;
    organizationBId = (
      await userB
        .post('/v1/organizations')
        .set('Origin', ORIGIN)
        .send({ name: 'M3 Organization B', slug: slugB })
    ).body.id as string;

    const future = new Date(Date.now() + 60 * 60 * 1_000);
    const past = new Date(Date.now() - 60 * 1_000);
    const sites = await Promise.all([
      database.client.site.create({
        data: {
          organizationId: organizationAId,
          name: 'Verified A',
          origin: 'https://verified-a.test',
          normalizedOrigin: 'https://verified-a.test',
          status: 'active',
          verifiedAt: new Date(),
          verificationExpiresAt: future,
        },
      }),
      database.client.site.create({
        data: {
          organizationId: organizationAId,
          name: 'Unverified A',
          origin: 'https://unverified-a.test',
          normalizedOrigin: 'https://unverified-a.test',
        },
      }),
      database.client.site.create({
        data: {
          organizationId: organizationAId,
          name: 'Expired A',
          origin: 'https://expired-a.test',
          normalizedOrigin: 'https://expired-a.test',
          status: 'active',
          verifiedAt: past,
          verificationExpiresAt: past,
        },
      }),
      database.client.site.create({
        data: {
          organizationId: organizationAId,
          name: 'Archived A',
          origin: 'https://archived-a.test',
          normalizedOrigin: 'https://archived-a.test',
          status: 'archived',
          archivedAt: new Date(),
        },
      }),
      database.client.site.create({
        data: {
          organizationId: organizationAId,
          name: 'Queue retry A',
          origin: 'https://queue-retry-a.test',
          normalizedOrigin: 'https://queue-retry-a.test',
          status: 'active',
          verifiedAt: new Date(),
          verificationExpiresAt: future,
        },
      }),
      database.client.site.create({
        data: {
          organizationId: organizationAId,
          name: 'Unsafe A',
          origin: 'https://unsafe-a.test',
          normalizedOrigin: 'https://unsafe-a.test',
          status: 'active',
          verifiedAt: new Date(),
          verificationExpiresAt: future,
        },
      }),
      database.client.site.create({
        data: {
          organizationId: organizationBId,
          name: 'Verified B',
          origin: 'https://verified-b.test',
          normalizedOrigin: 'https://verified-b.test',
          status: 'active',
          verifiedAt: new Date(),
          verificationExpiresAt: future,
        },
      }),
    ]);
    const ids = sites.map(({ id }) => id);
    [
      verifiedSiteAId,
      unverifiedSiteAId,
      expiredSiteAId,
      archivedSiteAId,
      queueFailureSiteAId,
      unsafeSiteAId,
      siteBId,
    ] = [ids[0]!, ids[1]!, ids[2]!, ids[3]!, ids[4]!, ids[5]!, ids[6]!];
    destination.unsafe.add('https://unsafe-a.test');
  });

  afterAll(async () => {
    if (database) {
      await database.client.organization.deleteMany({
        where: { id: { in: [organizationAId, organizationBId].filter(Boolean) } },
      });
      await database.client.user.deleteMany({ where: { email: { in: [emailA, emailB] } } });
    }
    if (app) await app.close();
  });

  it('rejects unauthenticated scan history and creation', async () => {
    expect(
      (await request(app.getHttpServer()).get(`/v1/sites/${verifiedSiteAId}/scans`)).status,
    ).toBe(401);
    expect(
      (
        await request(app.getHttpServer())
          .post(`/v1/sites/${verifiedSiteAId}/scans`)
          .set('Origin', ORIGIN)
          .set('Idempotency-Key', 'unauthenticated-key')
          .send({})
      ).status,
    ).toBe(401);
  });

  it('accepts a verified Site with HTTP 202 and a trusted typed job', async () => {
    const response = await userA
      .post(`/v1/sites/${verifiedSiteAId}/scans`)
      .set('Origin', ORIGIN)
      .set('Idempotency-Key', 'verified-scan-a-1')
      .send({ maximumPages: 5, maximumCrawlDepth: 1 });
    expect(response.status).toBe(202);
    expect(response.body).toMatchObject({
      siteId: verifiedSiteAId,
      status: 'queued',
      configSnapshot: {
        version: 1,
        maximumPages: 5,
        maximumCrawlDepth: 1,
        maximumRedirects: 3,
        crawlerConcurrency: 1,
      },
    });
    scanAId = response.body.id as string;
    expect(queue.jobs).toHaveLength(1);
    expect(queue.jobs[0]).toMatchObject({
      schemaVersion: 2,
      organizationId: organizationAId,
      siteId: verifiedSiteAId,
      scanId: scanAId,
    });
    expect(JSON.stringify(queue.jobs[0]).toLowerCase()).not.toMatch(
      /password|cookie|authorization|token/,
    );
    const stored = await database.client.scan.findUniqueOrThrow({ where: { id: scanAId } });
    expect(stored.enqueuedAt).not.toBeNull();
  });

  it('returns the same Scan for an idempotent retry and blocks another active Scan', async () => {
    const replay = await userA
      .post(`/v1/sites/${verifiedSiteAId}/scans`)
      .set('Origin', ORIGIN)
      .set('Idempotency-Key', 'verified-scan-a-1')
      .send({ maximumPages: 5, maximumCrawlDepth: 1 });
    expect(replay.status).toBe(202);
    expect(replay.body.id).toBe(scanAId);
    expect(queue.jobs).toHaveLength(1);
    await expect(
      database.client.scan.count({
        where: { organizationId: organizationAId, siteId: verifiedSiteAId },
      }),
    ).resolves.toBe(1);

    const duplicateActive = await userA
      .post(`/v1/sites/${verifiedSiteAId}/scans`)
      .set('Origin', ORIGIN)
      .set('Idempotency-Key', 'verified-scan-a-2')
      .send({});
    expect(duplicateActive.status).toBe(429);
    expect(duplicateActive.body.code).toBe('ACTIVE_SCAN_LIMIT_REACHED');
  });

  it('retries a failed queue publish with the same database Scan and job contract', async () => {
    queue.failNext = true;
    const first = await userA
      .post(`/v1/sites/${queueFailureSiteAId}/scans`)
      .set('Origin', ORIGIN)
      .set('Idempotency-Key', 'queue-retry-key-1')
      .send({});
    expect(first.status).toBe(503);
    expect(first.body.code).toBe('SCAN_QUEUE_UNAVAILABLE');
    const persisted = await database.client.scan.findFirstOrThrow({
      where: { organizationId: organizationAId, siteId: queueFailureSiteAId },
    });
    expect(persisted.enqueuedAt).toBeNull();

    const retry = await userA
      .post(`/v1/sites/${queueFailureSiteAId}/scans`)
      .set('Origin', ORIGIN)
      .set('Idempotency-Key', 'queue-retry-key-1')
      .send({});
    expect(retry.status).toBe(202);
    expect(retry.body.id).toBe(persisted.id);
    expect(queue.jobs.filter(({ scanId }) => scanId === persisted.id)).toHaveLength(1);
  });

  it('rejects missing keys, excessive budgets, unsafe origins, and invalid Site states', async () => {
    const missingKey = await userA
      .post(`/v1/sites/${unverifiedSiteAId}/scans`)
      .set('Origin', ORIGIN)
      .send({});
    expect(missingKey.status).toBe(400);
    expect(missingKey.body.code).toBe('IDEMPOTENCY_KEY_REQUIRED');

    const excessive = await userA
      .post(`/v1/sites/${queueFailureSiteAId}/scans`)
      .set('Origin', ORIGIN)
      .set('Idempotency-Key', 'excessive-budget-1')
      .send({ maximumPages: 26 });
    expect(excessive.status).toBe(400);
    expect(excessive.body.code).toBe('SCAN_LIMIT_EXCEEDED');

    for (const [siteId, expected] of [
      [unverifiedSiteAId, 'SITE_VERIFICATION_REQUIRED'],
      [expiredSiteAId, 'SITE_VERIFICATION_REQUIRED'],
    ] as const) {
      const response = await userA
        .post(`/v1/sites/${siteId}/scans`)
        .set('Origin', ORIGIN)
        .set('Idempotency-Key', `invalid-state-${siteId}`)
        .send({});
      expect(response.status).toBe(409);
      expect(response.body.code).toBe(expected);
    }
    const archived = await userA
      .post(`/v1/sites/${archivedSiteAId}/scans`)
      .set('Origin', ORIGIN)
      .set('Idempotency-Key', 'archived-site-key')
      .send({});
    expect(archived.status).toBe(404);

    const unsafe = await userA
      .post(`/v1/sites/${unsafeSiteAId}/scans`)
      .set('Origin', ORIGIN)
      .set('Idempotency-Key', 'unsafe-site-key')
      .send({});
    expect(unsafe.status).toBe(422);
    expect(unsafe.body.code).toBe('SCAN_DESTINATION_UNSAFE');
  });

  it('creates independent Tenant B history and conceals all foreign IDs and keys', async () => {
    const createdB = await userB
      .post(`/v1/sites/${siteBId}/scans`)
      .set('Origin', ORIGIN)
      .set('Idempotency-Key', 'tenant-b-scan-key')
      .send({});
    expect(createdB.status).toBe(202);
    scanBId = createdB.body.id as string;

    const attempts = [
      userA
        .post(`/v1/sites/${siteBId}/scans`)
        .set('Origin', ORIGIN)
        .set('Idempotency-Key', 'tenant-b-scan-key')
        .send({}),
      userA.get(`/v1/sites/${siteBId}/scans`),
      userA.get(`/v1/scans/${scanBId}`),
      userB.get(`/v1/scans/${scanAId}`),
      userB.get(`/v1/sites/${verifiedSiteAId}/scans`),
    ];
    for (const response of await Promise.all(attempts)) {
      expect(response.status).toBe(404);
      expect(response.body.code).toBe('RESOURCE_NOT_FOUND');
    }

    const mutation = await userA
      .patch(`/v1/scans/${scanBId}`)
      .set('Origin', ORIGIN)
      .send({ status: 'completed' });
    expect(mutation.status).toBe(404);
    await expect(
      database.client.scan.findUniqueOrThrow({ where: { id: scanBId } }),
    ).resolves.toMatchObject({ status: 'queued', organizationId: organizationBId });
  });

  it('lists tenant-scoped history and records one safe request/queue audit pair', async () => {
    const page = await database.client.scannedPage.create({
      data: {
        organizationId: organizationAId,
        siteId: verifiedSiteAId,
        scanId: scanAId,
        normalizedRoute: '/',
        finalUrl: 'https://verified-a.test/',
        outcome: 'completed',
        issueCount: 1,
      },
    });
    const issue = await database.client.accessibilityIssue.create({
      data: {
        organizationId: organizationAId,
        siteId: verifiedSiteAId,
        fingerprint: 'f'.repeat(64),
        normalizedRoute: '/',
        axeRuleId: 'image-alt',
        impact: 'critical',
        title: 'Images must have alternate text',
        description: 'Fixture description',
        helpUrl: 'https://dequeuniversity.com/rules/axe/image-alt',
        axeTags: ['wcag2a'],
        firstSeenScanId: scanAId,
        lastSeenScanId: scanAId,
      },
    });
    await database.client.issueOccurrence.create({
      data: {
        organizationId: organizationAId,
        siteId: verifiedSiteAId,
        scanId: scanAId,
        scannedPageId: page.id,
        issueId: issue.id,
        impact: 'critical',
        stableLocator: '#hero',
        evidenceHash: 'e'.repeat(64),
        summary: 'Missing alternate text.',
        htmlSnippet: '<img id="hero">',
        axeTarget: ['#hero'],
      },
    });
    const history = await userA.get(`/v1/sites/${verifiedSiteAId}/scans`);
    expect(history.status).toBe(200);
    expect(history.body.items).toHaveLength(1);
    expect(history.body.items[0].id).toBe(scanAId);
    const detail = await userA.get(`/v1/scans/${scanAId}`);
    expect(detail.status).toBe(200);
    expect(detail.body.pages[0].occurrences[0]).toMatchObject({
      htmlSnippet: '<img id="hero">',
      issue: { axeRuleId: 'image-alt' },
    });

    const events = await database.client.auditLog.findMany({
      where: { organizationId: organizationAId, targetId: scanAId },
    });
    expect(events.map(({ action }) => action).sort()).toEqual(['scan.queued', 'scan.requested']);
    const serialized = JSON.stringify(events).toLowerCase();
    expect(serialized).not.toMatch(/password|cookie|authorization|verified-scan-a-1/);
  });
});
