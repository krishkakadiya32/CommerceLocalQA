import 'reflect-metadata';

import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from './app.module.js';
import { configureApplication } from './application.js';
import { appEnvironmentSchema } from './config.js';
import { DatabaseService } from './database/database.service.js';

const ORIGIN = 'http://localhost:3000';
const PASSWORD = 'A secure M6 password!';
const runId = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
const emails = [
  `m6-owner-a-${runId}@example.test`,
  `m6-owner-b-${runId}@example.test`,
  `m6-member-${runId}@example.test`,
];
const configSnapshot = {
  version: 1,
  maximumPages: 25,
  maximumCrawlDepth: 2,
  maximumRedirects: 3,
  maximumTotalRuntimeMs: 120_000,
  perPageTimeoutMs: 15_000,
  maximumResponseBytes: 2_097_152,
  maximumRequestsPerPage: 50,
  crawlerConcurrency: 2,
};

describe('M6 dashboards and manual review tenant boundary', () => {
  let app: INestApplication;
  let database: DatabaseService;
  let ownerA: ReturnType<typeof request.agent>;
  let ownerB: ReturnType<typeof request.agent>;
  let memberA: ReturnType<typeof request.agent>;
  let organizationAId: string;
  let organizationBId: string;
  let siteAId: string;
  let siteBId: string;
  let regressedIssueAId: string;
  let issueBId: string;
  let manualCheckAId: string;
  let manualCheckBId: string;

  beforeAll(async () => {
    process.env.DATABASE_URL ??=
      'postgresql://accesspulse:accesspulse_local_only@localhost:5432/accesspulse?schema=public';
    process.env.REDIS_URL = 'redis://localhost:6379';
    process.env.NODE_ENV = 'test';
    process.env.AUTH_REQUIRE_EMAIL_VERIFICATION = 'false';
    process.env.WEB_ORIGIN = ORIGIN;
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    configureApplication(app, appEnvironmentSchema.parse(process.env));
    await app.init();
    database = app.get(DatabaseService);
    ownerA = request.agent(app.getHttpServer());
    ownerB = request.agent(app.getHttpServer());
    memberA = request.agent(app.getHttpServer());
    await Promise.all([
      ownerA
        .post('/v1/auth/signup')
        .set('Origin', ORIGIN)
        .send({ email: emails[0], password: PASSWORD }),
      ownerB
        .post('/v1/auth/signup')
        .set('Origin', ORIGIN)
        .send({ email: emails[1], password: PASSWORD }),
      memberA
        .post('/v1/auth/signup')
        .set('Origin', ORIGIN)
        .send({ email: emails[2], password: PASSWORD }),
    ]);
    organizationAId = (
      await ownerA.post('/v1/organizations').set('Origin', ORIGIN).send({ name: 'M6 Tenant A' })
    ).body.id as string;
    organizationBId = (
      await ownerB.post('/v1/organizations').set('Origin', ORIGIN).send({ name: 'M6 Tenant B' })
    ).body.id as string;
    await ownerA
      .post(`/v1/organizations/${organizationAId}/memberships`)
      .set('Origin', ORIGIN)
      .send({ email: emails[2], role: 'member' })
      .expect(201);
    await memberA
      .post('/v1/auth/active-organization')
      .set('Origin', ORIGIN)
      .send({ organizationId: organizationAId });

    const [siteA, unverifiedA, siteB] = await Promise.all([
      database.client.site.create({
        data: {
          organizationId: organizationAId,
          name: 'Store A',
          origin: 'https://m6-a.test',
          normalizedOrigin: 'https://m6-a.test',
          status: 'active',
          verifiedAt: new Date(),
          verificationExpiresAt: new Date(Date.now() + 86_400_000),
        },
      }),
      database.client.site.create({
        data: {
          organizationId: organizationAId,
          name: 'Pending A',
          origin: 'https://m6-pending-a.test',
          normalizedOrigin: 'https://m6-pending-a.test',
        },
      }),
      database.client.site.create({
        data: {
          organizationId: organizationBId,
          name: 'Store B',
          origin: 'https://m6-b.test',
          normalizedOrigin: 'https://m6-b.test',
          status: 'active',
          verifiedAt: new Date(),
          verificationExpiresAt: new Date(Date.now() + 86_400_000),
        },
      }),
    ]);
    void unverifiedA;
    siteAId = siteA.id;
    siteBId = siteB.id;
    const scanTime = Date.now();
    const [completed, , , scanB] = await Promise.all([
      database.client.scan.create({
        data: {
          organizationId: organizationAId,
          siteId: siteAId,
          idempotencyKey: `completed-${runId}`,
          trigger: 'manual',
          status: 'completed',
          coverageComplete: true,
          pagesDiscovered: 3,
          pagesCompleted: 3,
          newIssues: 2,
          fixedIssues: 1,
          regressedIssues: 1,
          configSnapshot,
          createdAt: new Date(scanTime - 3_000),
          finishedAt: new Date(),
        },
      }),
      database.client.scan.create({
        data: {
          organizationId: organizationAId,
          siteId: siteAId,
          idempotencyKey: `partial-${runId}`,
          trigger: 'manual',
          status: 'partial',
          pagesDiscovered: 5,
          pagesCompleted: 2,
          pagesFailed: 1,
          partialReason: 'PAGE_LIMIT_EXCEEDED',
          configSnapshot,
          createdAt: new Date(scanTime - 2_000),
          finishedAt: new Date(),
        },
      }),
      database.client.scan.create({
        data: {
          organizationId: organizationAId,
          siteId: siteAId,
          idempotencyKey: `failed-${runId}`,
          trigger: 'manual',
          status: 'failed',
          errorCode: 'BROWSER_FAILURE',
          configSnapshot,
          createdAt: new Date(scanTime - 1_000),
          failedAt: new Date(),
          finishedAt: new Date(),
        },
      }),
      database.client.scan.create({
        data: {
          organizationId: organizationBId,
          siteId: siteBId,
          idempotencyKey: `b-${runId}`,
          trigger: 'manual',
          status: 'completed',
          coverageComplete: true,
          configSnapshot,
          createdAt: new Date(scanTime),
        },
      }),
    ]);
    const page = await database.client.scannedPage.create({
      data: {
        organizationId: organizationAId,
        siteId: siteAId,
        scanId: completed.id,
        normalizedRoute: '/pricing',
        finalUrl: 'https://m6-a.test/pricing',
      },
    });
    const issueRows = await Promise.all(
      [
        ['open', 'image-alt', 'Image alternative', 'critical'],
        ['fixed', 'button-name', 'Button name', 'serious'],
        ['regressed', 'html-has-lang', '<script>alert(1)</script>', 'serious'],
        ['ignored', 'color-contrast', 'Color contrast', 'moderate'],
      ].map(([status, rule, title, impact], index) =>
        database.client.accessibilityIssue.create({
          data: {
            organizationId: organizationAId,
            siteId: siteAId,
            fingerprint: `${index}`.repeat(64),
            normalizedRoute: index === 2 ? '/pricing?<script>' : '/',
            axeRuleId: rule!,
            impact: impact as 'critical' | 'serious' | 'moderate',
            title: title!,
            description: '<img src=x onerror=alert(1)>',
            helpUrl: 'javascript:alert(1)',
            axeTags: ['wcag2a'],
            status: status as 'open' | 'fixed' | 'regressed' | 'ignored',
            firstSeenScanId: completed.id,
            lastSeenScanId: completed.id,
            ...(status === 'regressed' ? { regressedAt: new Date() } : {}),
          },
        }),
      ),
    );
    regressedIssueAId = issueRows[2]!.id;
    await database.client.issueOccurrence.create({
      data: {
        organizationId: organizationAId,
        siteId: siteAId,
        scanId: completed.id,
        scannedPageId: page.id,
        issueId: regressedIssueAId,
        impact: 'serious',
        stableLocator: '#unsafe<script>',
        evidenceHash: 'e'.repeat(64),
        summary: '<script>alert(2)</script>',
        htmlSnippet: '<img id="safe">',
        axeTarget: ['#unsafe<script>'],
      },
    });
    issueBId = (
      await database.client.accessibilityIssue.create({
        data: {
          organizationId: organizationBId,
          siteId: siteBId,
          fingerprint: 'b'.repeat(64),
          normalizedRoute: '/',
          axeRuleId: 'image-alt',
          impact: 'critical',
          title: 'Tenant B issue',
          description: 'B',
          helpUrl: 'https://example.test',
          axeTags: [],
          firstSeenScanId: scanB.id,
          lastSeenScanId: scanB.id,
        },
      })
    ).id;
  });

  afterAll(async () => {
    if (database) {
      await database.client.organization.deleteMany({
        where: { id: { in: [organizationAId, organizationBId].filter(Boolean) } },
      });
      await database.client.user.deleteMany({ where: { email: { in: emails } } });
    }
    if (app) await app.close();
  });

  it('returns bounded, correct active-tenant organization and Site aggregates', async () => {
    const sites = await ownerA.get('/v1/sites').expect(200);
    const rows = sites.body as Array<{
      id: string;
      monitoring: {
        openIssues: number;
        regressedIssues: number;
        latestScan: { status: string } | null;
      };
    }>;
    expect(rows).toHaveLength(2);
    expect(rows.find(({ id }) => id === siteAId)?.monitoring).toMatchObject({
      openIssues: 1,
      regressedIssues: 1,
      latestScan: { status: 'failed' },
    });
    expect(rows.find(({ id }) => id !== siteAId)?.monitoring).toEqual({
      openIssues: 0,
      regressedIssues: 0,
      latestScan: null,
    });
    expect(rows.some(({ id }) => id === siteBId)).toBe(false);
    const dashboard = await ownerA.get('/v1/dashboard');
    expect(dashboard.status).toBe(200);
    expect(dashboard.body).toMatchObject({
      sites: { active: 2, verified: 1, unverified: 1 },
      scans: { recentFailures: 1, recentPartial: 1 },
      issues: { open: 1, fixed: 1, regressed: 1, ignored: 1 },
      sitesWithRegressions: 1,
    });
    expect(dashboard.body.recentScans.length).toBeLessThanOrEqual(10);
    const site = await ownerA.get(`/v1/sites/${siteAId}/dashboard`);
    expect(site.status).toBe(200);
    expect(site.body).toMatchObject({
      issues: { open: 1, fixed: 1, regressed: 1, ignored: 1 },
      manualReview: { total: 12, reviewed: 0 },
      latestScan: { status: 'failed', errorCode: 'BROWSER_FAILURE' },
    });
  });

  it('paginates scan history and exposes partial/lifecycle summary fields', async () => {
    const history = await ownerA.get(`/v1/sites/${siteAId}/scans?page=1&limit=2`);
    expect(history.status).toBe(200);
    expect(history.body).toMatchObject({ total: 3, page: 1, limit: 2 });
    expect(history.body.items).toHaveLength(2);
    const partial = await ownerA.get(`/v1/sites/${siteAId}/scans?status=partial`);
    expect(partial.body.items[0]).toMatchObject({
      coverageComplete: false,
      partialReason: 'PAGE_LIMIT_EXCEEDED',
      pagesCompleted: 2,
      pagesFailed: 1,
    });
    expect((await ownerA.get(`/v1/sites/${siteAId}/scans?limit=51`)).status).toBe(400);
  });

  it('filters, searches, sorts, and returns escaped-as-data issue evidence', async () => {
    const regressions = await ownerA.get(
      `/v1/sites/${siteAId}/issues?status=regressed&search=script&sort=route&direction=asc`,
    );
    expect(regressions.status).toBe(200);
    expect(regressions.body).toMatchObject({ total: 1, items: [{ id: regressedIssueAId }] });
    const detail = await ownerA.get(`/v1/issues/${regressedIssueAId}`);
    expect(detail.body).toMatchObject({
      title: '<script>alert(1)</script>',
      description: '<img src=x onerror=alert(1)>',
      occurrences: [{ summary: '<script>alert(2)</script>', htmlSnippet: '<img id="safe">' }],
    });
  });

  it('initializes the versioned checklist idempotently and validates updates', async () => {
    const first = await ownerA.get(`/v1/sites/${siteAId}/manual-checks`);
    const second = await ownerA.get(`/v1/sites/${siteAId}/manual-checks`);
    expect(first.body).toMatchObject({ checklistVersion: 1, total: 12, reviewed: 0 });
    const firstChecks = first.body.checks as Array<{ id: string }>;
    const secondChecks = second.body.checks as Array<{ id: string }>;
    expect(secondChecks.map(({ id }) => id)).toEqual(firstChecks.map(({ id }) => id));
    manualCheckAId = firstChecks[0]!.id;
    const updated = await memberA
      .patch(`/v1/manual-checks/${manualCheckAId}`)
      .set('Origin', ORIGIN)
      .send({ status: 'needs_review', notes: '<script>plain text only</script>' });
    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({
      status: 'needs_review',
      notes: '<script>plain text only</script>',
      assignee: { id: expect.any(String) },
    });
    expect(updated.body.reviewedAt).toBeTypeOf('string');
    expect(
      (
        await memberA
          .patch(`/v1/manual-checks/${manualCheckAId}`)
          .set('Origin', ORIGIN)
          .send({ status: 'compliant' })
      ).status,
    ).toBe(400);
    expect(
      (
        await memberA
          .patch(`/v1/manual-checks/${manualCheckAId}`)
          .set('Origin', ORIGIN)
          .send({ status: 'pass', notes: 'x'.repeat(2_001) })
      ).status,
    ).toBe(400);
    const persisted = await ownerA.get(`/v1/sites/${siteAId}/manual-checks`);
    expect(persisted.body).toMatchObject({ reviewed: 1 });
    expect(
      await database.client.auditLog.findFirst({
        where: { targetId: manualCheckAId, action: 'manual_check.updated' },
      }),
    ).toMatchObject({ metadata: { status: 'needs_review' } });
  });

  it('enforces roles, concealed cross-tenant resources, and unauthenticated rejection', async () => {
    const listB = await ownerB.get(`/v1/sites/${siteBId}/manual-checks`);
    manualCheckBId = listB.body.checks[0].id as string;
    const foreignAttempts = await Promise.all([
      ownerA.get(`/v1/sites/${siteBId}/dashboard`),
      ownerA.get(`/v1/sites/${siteBId}/scans`),
      ownerA.get(`/v1/issues/${issueBId}`),
      ownerA.patch(`/v1/issues/${issueBId}`).set('Origin', ORIGIN).send({ action: 'ignore' }),
      ownerA.get(`/v1/sites/${siteBId}/manual-checks`),
      ownerA
        .patch(`/v1/manual-checks/${manualCheckBId}`)
        .set('Origin', ORIGIN)
        .send({ status: 'pass' }),
    ]);
    expect(foreignAttempts.map(({ status }) => status)).toEqual([404, 404, 404, 404, 404, 404]);
    expect(
      (
        await memberA
          .patch(`/v1/issues/${regressedIssueAId}`)
          .set('Origin', ORIGIN)
          .send({ action: 'ignore' })
      ).status,
    ).toBe(403);
    const unauthenticated = await Promise.all([
      request(app.getHttpServer()).get('/v1/dashboard'),
      request(app.getHttpServer()).get(`/v1/sites/${siteAId}/dashboard`),
      request(app.getHttpServer()).get(`/v1/sites/${siteAId}/manual-checks`),
    ]);
    expect(unauthenticated.map(({ status }) => status)).toEqual([401, 401, 401]);
  });
});
