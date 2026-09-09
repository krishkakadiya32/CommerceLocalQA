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
const PASSWORD = 'A secure M1 password!';
const runId = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
const emailA = `m1-a-${runId}@example.test`;
const emailB = `m1-b-${runId}@example.test`;
const emailC = `m1-c-${runId}@example.test`;
const slugA = `m1-test-a-${runId}`;
const slugB = `m1-test-b-${runId}`;

describe('M1 authentication and tenant isolation', () => {
  let app: INestApplication;
  let database: DatabaseService;
  let organizationAId: string;
  let organizationBId: string;
  let siteBId: string;
  let originalCookieA: string;
  const agentA = request.agent;
  let userA: ReturnType<typeof request.agent>;
  let userB: ReturnType<typeof request.agent>;
  let userC: ReturnType<typeof request.agent>;

  beforeAll(async () => {
    process.env.DATABASE_URL ??=
      'postgresql://accesspulse:accesspulse_local_only@localhost:5432/accesspulse?schema=public';
    process.env.NODE_ENV = 'test';
    process.env.AUTH_REQUIRE_EMAIL_VERIFICATION = 'false';
    process.env.WEB_ORIGIN = ORIGIN;
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    configureApplication(app, appEnvironmentSchema.parse(process.env));
    await app.init();
    database = app.get(DatabaseService);
    userA = agentA(app.getHttpServer());
    userB = request.agent(app.getHttpServer());
    userC = request.agent(app.getHttpServer());
  });

  afterAll(async () => {
    if (database) {
      await database.client.organization.deleteMany({
        where: { slug: { in: [slugA, slugB] } },
      });
      await database.client.user.deleteMany({
        where: { email: { in: [emailA, emailB, emailC] } },
      });
    }
    if (app) await app.close();
  });

  it('rejects unauthenticated access and unsafe requests from an untrusted origin', async () => {
    const unauthenticated = await request(app.getHttpServer()).get('/v1/organizations');
    expect(unauthenticated.status).toBe(401);
    expect(unauthenticated.type).toBe('application/problem+json');
    expect(unauthenticated.body).toMatchObject({ code: 'UNAUTHORIZED', status: 401 });
    expect(unauthenticated.body.correlationId).toBeTypeOf('string');

    const csrfRejected = await request(app.getHttpServer())
      .post('/v1/auth/signup')
      .send({ email: emailA, password: PASSWORD });
    expect(csrfRejected.status).toBe(403);
    expect(csrfRejected.body.code).toBe('CSRF_ORIGIN_REJECTED');
  });

  it('creates accounts with secure sessions and rejects mass assignment', async () => {
    const signupA = await userA
      .post('/v1/auth/signup')
      .set('Origin', ORIGIN)
      .send({ email: emailA, password: PASSWORD, displayName: 'User A' });
    expect(signupA.status).toBe(201);
    expect(signupA.body.user).toMatchObject({ email: emailA, displayName: 'User A' });
    const setCookie = signupA.headers['set-cookie'] as unknown as string[];
    expect(setCookie[0]?.toLowerCase()).toContain('httponly');
    expect(setCookie[0]?.toLowerCase()).toContain('samesite=lax');
    originalCookieA = setCookie[0]?.split(';')[0] ?? '';

    const signupB = await userB
      .post('/v1/auth/signup')
      .set('Origin', ORIGIN)
      .send({ email: emailB, password: PASSWORD, displayName: 'User B' });
    expect(signupB.status).toBe(201);

    const signupC = await userC
      .post('/v1/auth/signup')
      .set('Origin', ORIGIN)
      .send({ email: emailC, password: PASSWORD, displayName: 'User C' });
    expect(signupC.status).toBe(201);

    const massAssignment = await request(app.getHttpServer())
      .post('/v1/auth/signup')
      .set('Origin', ORIGIN)
      .send({ email: `mass-${emailA}`, password: PASSWORD, role: 'owner' });
    expect(massAssignment.status).toBe(400);
    expect(massAssignment.body.code).toBe('INVALID_INPUT');

    const storedA = await database.client.user.findUniqueOrThrow({ where: { email: emailA } });
    expect(storedA.passwordHash).not.toContain(PASSWORD);
    const sessions = await database.client.session.findMany({ where: { userId: storedA.id } });
    expect(sessions[0]?.tokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(originalCookieA).not.toContain(sessions[0]?.tokenHash ?? 'missing');
  });

  it('creates organizations with owner memberships and supports workspace switching', async () => {
    const createdA = await userA
      .post('/v1/organizations')
      .set('Origin', ORIGIN)
      .send({ name: 'Organization A', slug: slugA });
    expect(createdA.status).toBe(201);
    expect(createdA.body.role).toBe('owner');
    organizationAId = createdA.body.id as string;

    const createdB = await userB
      .post('/v1/organizations')
      .set('Origin', ORIGIN)
      .send({ name: 'Organization B', slug: slugB });
    expect(createdB.status).toBe(201);
    organizationBId = createdB.body.id as string;

    const listA = await userA.get('/v1/organizations');
    expect(listA.status).toBe(200);
    expect(listA.body).toHaveLength(1);
    expect(listA.body[0]).toMatchObject({ role: 'owner', organization: { id: organizationAId } });

    const switched = await userA
      .post('/v1/auth/active-organization')
      .set('Origin', ORIGIN)
      .send({ organizationId: organizationAId });
    expect(switched.status).toBe(204);
    const session = await userA.get('/v1/auth/session');
    expect(session.body.activeOrganizationId).toBe(organizationAId);

    const site = await database.client.site.create({
      data: {
        organizationId: organizationBId,
        name: 'Organization B site',
        origin: 'https://b.example.test',
        normalizedOrigin: 'https://b.example.test',
      },
    });
    siteBId = site.id;
  });

  it('supports membership and role changes while preserving a final owner', async () => {
    const memberB = await userA
      .post(`/v1/organizations/${organizationAId}/memberships`)
      .set('Origin', ORIGIN)
      .send({ email: emailB, role: 'member' });
    expect(memberB.status).toBe(201);

    const promotedB = await userA
      .patch(`/v1/organizations/${organizationAId}/memberships/${memberB.body.id as string}`)
      .set('Origin', ORIGIN)
      .send({ role: 'admin' });
    expect(promotedB.status).toBe(200);
    expect(promotedB.body.role).toBe('admin');

    const memberC = await userA
      .post(`/v1/organizations/${organizationAId}/memberships`)
      .set('Origin', ORIGIN)
      .send({ email: emailC, role: 'member' });
    expect(memberC.status).toBe(201);

    const memberRead = await userC.get(`/v1/organizations/${organizationAId}`);
    expect(memberRead.status).toBe(200);
    const memberWrite = await userC
      .patch(`/v1/organizations/${organizationAId}`)
      .set('Origin', ORIGIN)
      .send({ name: 'Unauthorized rename' });
    expect(memberWrite.status).toBe(403);
    expect(memberWrite.body.code).toBe('FORBIDDEN');

    const memberships = await userA.get(`/v1/organizations/${organizationAId}/memberships`);
    const owner = (memberships.body as Array<{ id: string; role: string }>).find(
      ({ role }) => role === 'owner',
    );
    const removeFinalOwner = await userA
      .patch(`/v1/organizations/${organizationAId}/memberships/${owner?.id ?? 'missing'}`)
      .set('Origin', ORIGIN)
      .send({ role: 'member' });
    expect(removeFinalOwner.status).toBe(409);
    expect(removeFinalOwner.body.code).toBe('LAST_OWNER_REQUIRED');
  });

  it('preserves one owner when two owners concurrently demote themselves', async () => {
    const ownerA = await database.client.membership.findFirstOrThrow({
      where: { organizationId: organizationAId, user: { email: emailA } },
    });
    const ownerB = await database.client.membership.findFirstOrThrow({
      where: { organizationId: organizationAId, user: { email: emailB } },
    });
    await userA
      .patch(`/v1/organizations/${organizationAId}/memberships/${ownerB.id}`)
      .set('Origin', ORIGIN)
      .send({ role: 'owner' })
      .expect(200);
    const before = await database.client.auditLog.count({
      where: { organizationId: organizationAId, action: 'membership.role_changed' },
    });
    const responses = await Promise.all([
      userA
        .patch(`/v1/organizations/${organizationAId}/memberships/${ownerA.id}`)
        .set('Origin', ORIGIN)
        .send({ role: 'admin' }),
      userB
        .patch(`/v1/organizations/${organizationAId}/memberships/${ownerB.id}`)
        .set('Origin', ORIGIN)
        .send({ role: 'admin' }),
    ]);
    expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(responses.find(({ status }) => status === 409)?.body.code).toBe('LAST_OWNER_REQUIRED');
    expect(
      await database.client.membership.count({
        where: { organizationId: organizationAId, role: 'owner' },
      }),
    ).toBe(1);
    expect(
      await database.client.auditLog.count({
        where: { organizationId: organizationAId, action: 'membership.role_changed' },
      }),
    ).toBe(before + 1);
  });

  it('conceals every tested foreign tenant route and guessed child resource', async () => {
    const attempts = [
      userA.get(`/v1/organizations/${organizationBId}`),
      userA
        .patch(`/v1/organizations/${organizationBId}`)
        .set('Origin', ORIGIN)
        .send({ name: 'IDOR' }),
      userA.delete(`/v1/organizations/${organizationBId}`).set('Origin', ORIGIN),
      userA.get(`/v1/organizations/${organizationBId}/memberships`),
      userA.get(`/v1/organizations/${organizationBId}/sites/${siteBId}`),
    ];
    const responses = await Promise.all(attempts);
    for (const response of responses) {
      expect(response.status).toBe(404);
      expect(response.body.code).toBe('RESOURCE_NOT_FOUND');
    }

    const ownSiteList = await userA.get(`/v1/organizations/${organizationAId}/sites`);
    expect(ownSiteList.status).toBe(200);
    expect(ownSiteList.body).toEqual([]);
  });

  it('records safe audit events without credentials or tokens', async () => {
    const events = await database.client.auditLog.findMany({
      where: { organizationId: organizationAId },
      orderBy: { createdAt: 'asc' },
    });
    expect(events.map(({ action }) => action)).toEqual(
      expect.arrayContaining([
        'organization.created',
        'session.active_organization_changed',
        'membership.created',
        'membership.role_changed',
      ]),
    );
    const serialized = JSON.stringify(events).toLowerCase();
    expect(serialized).not.toContain(PASSWORD.toLowerCase());
    expect(serialized).not.toContain('authorization');
    expect(events.every(({ createdAt }) => createdAt.toISOString().endsWith('Z'))).toBe(true);
  });

  it('revokes logout sessions and supports subsequent password login', async () => {
    const logout = await userA.post('/v1/auth/logout').set('Origin', ORIGIN);
    expect(logout.status).toBe(204);
    await expect(
      database.client.auditLog.count({
        where: { organizationId: organizationAId, action: 'session.logged_out' },
      }),
    ).resolves.toBe(1);
    expect((await userA.get('/v1/auth/session')).status).toBe(401);
    expect(
      (await request(app.getHttpServer()).get('/v1/auth/session').set('Cookie', originalCookieA))
        .status,
    ).toBe(401);

    const wrongPassword = await userA
      .post('/v1/auth/login')
      .set('Origin', ORIGIN)
      .send({ email: emailA, password: 'This password is wrong!' });
    expect(wrongPassword.status).toBe(401);
    expect(wrongPassword.body.code).toBe('INVALID_CREDENTIALS');

    const login = await userA
      .post('/v1/auth/login')
      .set('Origin', ORIGIN)
      .send({ email: emailA, password: PASSWORD });
    expect(login.status).toBe(200);
    expect((await userA.get(`/v1/organizations/${organizationAId}`)).status).toBe(200);
  });
});
