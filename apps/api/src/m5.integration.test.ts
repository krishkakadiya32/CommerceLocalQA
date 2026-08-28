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
const PASSWORD = 'A secure M5 password!';
const runId = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
const emails = [`m5-a-${runId}@example.test`, `m5-b-${runId}@example.test`];

describe('M5 issue API tenant isolation and validated actions', () => {
  let app: INestApplication;
  let database: DatabaseService;
  let userA: ReturnType<typeof request.agent>;
  let userB: ReturnType<typeof request.agent>;
  let organizationAId: string;
  let organizationBId: string;
  let siteAId: string;
  let siteBId: string;
  let issueAId: string;
  let issueBId: string;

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
    userA = request.agent(app.getHttpServer());
    userB = request.agent(app.getHttpServer());
    await userA
      .post('/v1/auth/signup')
      .set('Origin', ORIGIN)
      .send({ email: emails[0], password: PASSWORD });
    await userB
      .post('/v1/auth/signup')
      .set('Origin', ORIGIN)
      .send({ email: emails[1], password: PASSWORD });
    organizationAId = (
      await userA.post('/v1/organizations').set('Origin', ORIGIN).send({ name: 'M5 API A' })
    ).body.id as string;
    organizationBId = (
      await userB.post('/v1/organizations').set('Origin', ORIGIN).send({ name: 'M5 API B' })
    ).body.id as string;
    const [siteA, siteB] = await Promise.all([
      database.client.site.create({
        data: {
          organizationId: organizationAId,
          name: 'A',
          origin: 'https://a-m5.test',
          normalizedOrigin: 'https://a-m5.test',
        },
      }),
      database.client.site.create({
        data: {
          organizationId: organizationBId,
          name: 'B',
          origin: 'https://b-m5.test',
          normalizedOrigin: 'https://b-m5.test',
        },
      }),
    ]);
    siteAId = siteA.id;
    siteBId = siteB.id;
    const configSnapshot = {
      version: 1,
      maximumPages: 2,
      maximumCrawlDepth: 1,
      maximumRedirects: 3,
      maximumTotalRuntimeMs: 10_000,
      perPageTimeoutMs: 5_000,
      maximumResponseBytes: 2_097_152,
      maximumRequestsPerPage: 50,
      crawlerConcurrency: 2,
    };
    const [scanA, scanB] = await Promise.all([
      database.client.scan.create({
        data: {
          organizationId: organizationAId,
          siteId: siteAId,
          idempotencyKey: `a-${runId}`,
          trigger: 'manual',
          status: 'completed',
          coverageComplete: true,
          configSnapshot,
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
        },
      }),
    ]);
    const [issueA, issueB] = await Promise.all([
      database.client.accessibilityIssue.create({
        data: {
          organizationId: organizationAId,
          siteId: siteAId,
          fingerprint: `a-${runId}`,
          normalizedRoute: '/pricing',
          axeRuleId: 'image-alt',
          impact: 'critical',
          title: 'Image alt',
          description: 'Missing alt',
          helpUrl: 'https://example.test/help',
          axeTags: [],
          firstSeenScanId: scanA.id,
          lastSeenScanId: scanA.id,
        },
      }),
      database.client.accessibilityIssue.create({
        data: {
          organizationId: organizationBId,
          siteId: siteBId,
          fingerprint: `b-${runId}`,
          normalizedRoute: '/',
          axeRuleId: 'html-has-lang',
          impact: 'serious',
          title: 'Language',
          description: 'Missing language',
          helpUrl: 'https://example.test/help',
          axeTags: [],
          firstSeenScanId: scanB.id,
          lastSeenScanId: scanB.id,
        },
      }),
    ]);
    issueAId = issueA.id;
    issueBId = issueB.id;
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

  it('paginates and filters only active-tenant issues', async () => {
    const response = await userA.get(
      `/v1/sites/${siteAId}/issues?status=open&rule=image-alt&page=1&limit=10`,
    );
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      total: 1,
      page: 1,
      limit: 10,
      items: [{ id: issueAId }],
    });
    expect((await userA.get(`/v1/sites/${siteAId}/issues?limit=101`)).status).toBe(400);
  });

  it('permits only ignore/unignore and audits both actions', async () => {
    const ignored = await userA
      .patch(`/v1/issues/${issueAId}`)
      .set('Origin', ORIGIN)
      .send({ action: 'ignore', reason: 'Accepted for now' });
    expect(ignored.status).toBe(200);
    expect(ignored.body).toMatchObject({ status: 'ignored', ignoredReason: 'Accepted for now' });
    expect(
      (await userA.patch(`/v1/issues/${issueAId}`).set('Origin', ORIGIN).send({ status: 'fixed' }))
        .status,
    ).toBe(400);
    const restored = await userA
      .patch(`/v1/issues/${issueAId}`)
      .set('Origin', ORIGIN)
      .send({ action: 'unignore' });
    expect(restored.body.status).toBe('open');
    await expect(
      database.client.auditLog.count({
        where: { targetId: issueAId, action: { in: ['issue.ignored', 'issue.unignored'] } },
      }),
    ).resolves.toBe(2);
  });

  it('conceals cross-tenant ids and rejects unauthenticated requests', async () => {
    const responses = await Promise.all([
      userA.get(`/v1/sites/${siteBId}/issues`),
      userA.get(`/v1/issues/${issueBId}`),
      userA.patch(`/v1/issues/${issueBId}`).set('Origin', ORIGIN).send({ action: 'ignore' }),
      userB.get(`/v1/issues/${issueAId}`),
    ]);
    expect(responses.map(({ status }) => status)).toEqual([404, 404, 404, 404]);
    expect((await request(app.getHttpServer()).get(`/v1/issues/${issueAId}`)).status).toBe(401);
  });
});
