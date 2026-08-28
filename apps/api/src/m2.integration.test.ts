import 'reflect-metadata';

import {
  SafePublicHttpClient,
  type DnsResolver,
  type HttpTransport,
} from '@accesspulse/shared/network-security';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from './app.module.js';
import { configureApplication } from './application.js';
import { appEnvironmentSchema } from './config.js';
import { DatabaseService } from './database/database.service.js';
import { SAFE_PUBLIC_HTTP_CLIENT } from './sites/verification.service.js';

const ORIGIN = 'http://localhost:3000';
const PASSWORD = 'A secure M2 password!';
const runId = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
const emailA = `m2-a-${runId}@example.test`;
const emailB = `m2-b-${runId}@example.test`;
const slugA = `m2-test-a-${runId}`;
const slugB = `m2-test-b-${runId}`;

describe('M2 Sites and ownership verification', () => {
  let app: INestApplication;
  let database: DatabaseService;
  let userA: ReturnType<typeof request.agent>;
  let userB: ReturnType<typeof request.agent>;
  let organizationAId: string;
  let organizationBId: string;
  let siteAId: string;
  let siteBId: string;
  const fixtureTokens = new Map<string, string>();

  beforeAll(async () => {
    process.env.DATABASE_URL ??=
      'postgresql://accesspulse:accesspulse_local_only@localhost:5432/accesspulse?schema=public';
    process.env.NODE_ENV = 'test';
    process.env.AUTH_REQUIRE_EMAIL_VERIFICATION = 'false';
    process.env.WEB_ORIGIN = ORIGIN;
    const resolver: DnsResolver = {
      resolve: (hostname) =>
        Promise.resolve([
          { address: hostname === 'internal.test' ? '127.0.0.1' : '93.184.216.34', family: 4 },
        ]),
    };
    const transport: HttpTransport = {
      request: (url) => {
        if (url.hostname === 'redirect.test') {
          return Promise.resolve({
            statusCode: 302,
            headers: { location: 'http://internal.test/metadata' },
            body: new Uint8Array(),
          });
        }
        const token = fixtureTokens.get(url.hostname);
        const content =
          url.hostname === 'missing.test'
            ? '<html><head></head><body>Missing</body></html>'
            : url.hostname === 'wrong.test'
              ? '<html><head><meta name="accesspulse-site-verification" content="wrong-token"></head></html>'
              : `<html><head><meta content="${token ?? ''}" name="accesspulse-site-verification"></head></html>`;
        return Promise.resolve({
          statusCode: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
          body: new TextEncoder().encode(content),
        });
      },
    };
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(SAFE_PUBLIC_HTTP_CLIENT)
      .useValue(new SafePublicHttpClient(resolver, transport))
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
        .send({ name: 'M2 Organization A', slug: slugA })
    ).body.id as string;
    organizationBId = (
      await userB
        .post('/v1/organizations')
        .set('Origin', ORIGIN)
        .send({ name: 'M2 Organization B', slug: slugB })
    ).body.id as string;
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

  it('requires authentication and an active authorized organization', async () => {
    const response = await request(app.getHttpServer()).get('/v1/sites');
    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({ code: 'UNAUTHORIZED', status: 401 });
  });

  it('creates, normalizes, lists, reads, and updates only allowed Site fields', async () => {
    const createdA = await userA
      .post('/v1/sites')
      .set('Origin', ORIGIN)
      .send({ name: 'Site A', url: 'HTTPS://Fixture-A.TEST:443/path?query=yes#fragment' });
    expect(createdA.status).toBe(201);
    expect(createdA.body).toMatchObject({
      name: 'Site A',
      origin: 'https://fixture-a.test',
      normalizedOrigin: 'https://fixture-a.test',
      status: 'pending_verification',
    });
    siteAId = createdA.body.id as string;

    const createdB = await userB
      .post('/v1/sites')
      .set('Origin', ORIGIN)
      .send({ name: 'Site B', url: 'https://fixture-b.test/' });
    expect(createdB.status).toBe(201);
    siteBId = createdB.body.id as string;

    const listA = await userA.get('/v1/sites');
    expect(listA.status).toBe(200);
    expect((listA.body as Array<{ id: string }>).map(({ id }) => id)).toEqual([siteAId]);
    expect((await userA.get(`/v1/sites/${siteAId}`)).status).toBe(200);

    const updated = await userA
      .patch(`/v1/sites/${siteAId}`)
      .set('Origin', ORIGIN)
      .send({ name: 'Renamed Site A' });
    expect(updated.status).toBe(200);
    expect(updated.body.name).toBe('Renamed Site A');

    const massAssignment = await userA
      .patch(`/v1/sites/${siteAId}`)
      .set('Origin', ORIGIN)
      .send({ name: 'Nope', organizationId: organizationBId, status: 'active' });
    expect(massAssignment.status).toBe(400);
    expect(massAssignment.body.code).toBe('INVALID_INPUT');
  });

  it.each([
    'http://localhost',
    'http://127.0.0.1',
    'http://[::1]',
    'http://10.1.2.3',
    'http://172.16.1.1',
    'http://192.168.1.1',
    'http://169.254.169.254/latest/meta-data',
    'ftp://example.test',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'https://user:password@example.test',
    'malformed url',
  ])('rejects unsafe Site URL %s', async (url) => {
    const response = await userA
      .post('/v1/sites')
      .set('Origin', ORIGIN)
      .send({ name: 'Unsafe site', url });
    expect(response.status).toBe(400);
    expect(response.body.code).toBe('INVALID_SITE_URL');
  });

  it('conceals foreign Site CRUD and verification resources in both directions', async () => {
    const attempts = [
      userA.get(`/v1/sites/${siteBId}`),
      userA.patch(`/v1/sites/${siteBId}`).set('Origin', ORIGIN).send({ name: 'IDOR' }),
      userA.delete(`/v1/sites/${siteBId}`).set('Origin', ORIGIN),
      userA.post(`/v1/sites/${siteBId}/verification`).set('Origin', ORIGIN),
      userA.post(`/v1/sites/${siteBId}/verification/check`).set('Origin', ORIGIN),
      userA.get(`/v1/sites/${siteBId}/verification`),
      userB.get(`/v1/sites/${siteAId}`),
    ];
    const responses = await Promise.all(attempts);
    for (const response of responses) {
      expect(response.status).toBe(404);
      expect(response.body.code).toBe('RESOURCE_NOT_FOUND');
    }
  });

  it('fails safely for missing and wrong verification tokens', async () => {
    for (const [hostname, expectedCode] of [
      ['missing.test', 'VERIFICATION_TOKEN_NOT_FOUND'],
      ['wrong.test', 'VERIFICATION_TOKEN_MISMATCH'],
    ] as const) {
      const site = await userA
        .post('/v1/sites')
        .set('Origin', ORIGIN)
        .send({ name: hostname, url: `https://${hostname}` });
      const challenge = await userA
        .post(`/v1/sites/${site.body.id as string}/verification`)
        .set('Origin', ORIGIN);
      expect(challenge.status).toBe(201);
      expect(challenge.body.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      const checked = await userA
        .post(`/v1/sites/${site.body.id as string}/verification/check`)
        .set('Origin', ORIGIN);
      expect(checked.status).toBe(422);
      expect(checked.body.code).toBe(expectedCode);
    }
  });

  it('verifies a controlled fixture, persists trust expiry, and writes safe audit events', async () => {
    const challenge = await userA.post(`/v1/sites/${siteAId}/verification`).set('Origin', ORIGIN);
    expect(challenge.status).toBe(201);
    expect(challenge.body.metaTag).toContain('accesspulse-site-verification');
    fixtureTokens.set('fixture-a.test', challenge.body.token as string);

    const checked = await userA
      .post(`/v1/sites/${siteAId}/verification/check`)
      .set('Origin', ORIGIN);
    expect(checked.status).toBe(201);
    expect(checked.body.status).toBe('verified');
    expect(new Date(checked.body.expiresAt as string).getTime()).toBeGreaterThan(Date.now());

    const persisted = await userA.get(`/v1/sites/${siteAId}`);
    expect(persisted.body.status).toBe('active');
    expect(persisted.body.verifiedAt).toBeTypeOf('string');
    expect(persisted.body.verifications[0]).toMatchObject({ status: 'verified' });

    const stored = await database.client.siteVerification.findUniqueOrThrow({
      where: { id: challenge.body.id as string },
    });
    expect(stored.tokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(stored.tokenHash).not.toBe(challenge.body.token);
    const events = await database.client.auditLog.findMany({
      where: { organizationId: organizationAId, targetId: siteAId },
    });
    expect(events.map(({ action }) => action)).toEqual(
      expect.arrayContaining([
        'site.created',
        'site.updated',
        'site.verification.requested',
        'site.verification.succeeded',
      ]),
    );
    expect(JSON.stringify(events)).not.toContain(challenge.body.token as string);
  });

  it('rejects a redirect to a private address and expires stale challenges', async () => {
    const redirected = await userA
      .post('/v1/sites')
      .set('Origin', ORIGIN)
      .send({ name: 'Redirect fixture', url: 'https://redirect.test' });
    await userA
      .post(`/v1/sites/${redirected.body.id as string}/verification`)
      .set('Origin', ORIGIN);
    const unsafe = await userA
      .post(`/v1/sites/${redirected.body.id as string}/verification/check`)
      .set('Origin', ORIGIN);
    expect(unsafe.status).toBe(422);
    expect(unsafe.body.code).toBe('UNSAFE_DESTINATION');

    const expiring = await userA
      .post('/v1/sites')
      .set('Origin', ORIGIN)
      .send({ name: 'Expiry fixture', url: 'https://expiry.test' });
    const challenge = await userA
      .post(`/v1/sites/${expiring.body.id as string}/verification`)
      .set('Origin', ORIGIN);
    await database.client.siteVerification.update({
      where: { id: challenge.body.id as string },
      data: { expiresAt: new Date(Date.now() - 1_000) },
    });
    const expired = await userA
      .post(`/v1/sites/${expiring.body.id as string}/verification/check`)
      .set('Origin', ORIGIN);
    expect(expired.status).toBe(410);
    expect(expired.body.code).toBe('VERIFICATION_EXPIRED');
  });

  it('archives a Site without exposing it through tenant APIs', async () => {
    const archived = await userA.delete(`/v1/sites/${siteAId}`).set('Origin', ORIGIN);
    expect(archived.status).toBe(204);
    expect((await userA.get(`/v1/sites/${siteAId}`)).status).toBe(404);
    const stored = await database.client.site.findFirstOrThrow({
      where: { id: siteAId, organizationId: organizationAId },
    });
    expect(stored.status).toBe('archived');
    expect(stored.archivedAt).not.toBeNull();
  });
});
