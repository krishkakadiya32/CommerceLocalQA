import 'reflect-metadata';

import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from './app.module.js';
import { configureApplication } from './application.js';
import { memoryDeliverySender } from './auth/delivery.provider.js';
import { appEnvironmentSchema } from './config.js';
import { DatabaseService } from './database/database.service.js';

const ORIGIN = 'http://localhost:3000';
const PASSWORD = 'Account security password!';
const NEW_PASSWORD = 'A changed secure password!';
const runId = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
const email = `security-${runId}@example.test`;
const changedEmail = `security-changed-${runId}@example.test`;
const secondEmail = `security-second-${runId}@example.test`;

function linkFromLatestEmail(): URL {
  const text = memoryDeliverySender.emails.at(-1)?.text ?? '';
  const match = text.match(/https?:\/\/\S+/);
  if (!match) throw new Error('Test delivery did not contain a link');
  return new URL(match[0]);
}

describe('post-M9 account security', () => {
  let app: INestApplication;
  let database: DatabaseService;
  let agent: ReturnType<typeof request.agent>;
  let secondAgent: ReturnType<typeof request.agent>;

  beforeAll(async () => {
    process.env.DATABASE_URL ??=
      'postgresql://accesspulse:accesspulse_local_only@localhost:5432/accesspulse?schema=public';
    process.env.NODE_ENV = 'test';
    process.env.WEB_ORIGIN = ORIGIN;
    process.env.AUTH_REQUIRE_EMAIL_VERIFICATION = 'true';
    process.env.AUTH_RESEND_COOLDOWN_SECONDS = '30';
    memoryDeliverySender.clear();
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    configureApplication(app, appEnvironmentSchema.parse(process.env));
    await app.init();
    database = app.get(DatabaseService);
    agent = request.agent(app.getHttpServer());
    secondAgent = request.agent(app.getHttpServer());
  });

  afterAll(async () => {
    if (database)
      await database.client.user.deleteMany({
        where: { email: { in: [email, changedEmail, secondEmail] } },
      });
    if (app) await app.close();
  });

  it('creates an unverified account, stores only a digest, and blocks product access', async () => {
    const signup = await agent
      .post('/v1/auth/signup')
      .set('Origin', ORIGIN)
      .send({ email, password: PASSWORD, displayName: 'Security User' });
    expect(signup.status).toBe(201);
    expect(signup.body.user.emailVerifiedAt).toBeNull();
    expect((await agent.get('/v1/auth/session')).status).toBe(200);
    const blocked = await agent.get('/v1/organizations');
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('EMAIL_VERIFICATION_REQUIRED');
    const verificationEmail = memoryDeliverySender.emails.at(-1);
    expect(verificationEmail?.subject).toBe('Verify your email for AccessPulse');
    expect(verificationEmail?.text).toContain('Confirm this address to protect your account');
    expect(verificationEmail?.text).toContain('secure, single-use link expires in 60 minutes');
    expect(verificationEmail?.text).toContain('Keep humans in the loop.');
    const link = linkFromLatestEmail();
    expect(link.pathname).toBe('/app');
    expect(link.searchParams.get('action')).toBe('verify-email');
    const challenge = await database.client.authChallenge.findUniqueOrThrow({
      where: { id: link.searchParams.get('challenge')! },
    });
    expect(challenge.secretDigest).toMatch(/^[a-f0-9]{64}$/);
    expect(challenge.secretDigest).not.toContain(link.searchParams.get('token'));
  });

  it('supersedes old verification links and enforces resend cooldown', async () => {
    const oldLink = linkFromLatestEmail();
    const oldId = oldLink.searchParams.get('challenge')!;
    const cooldown = await agent.post('/v1/auth/email/resend').set('Origin', ORIGIN).send({});
    expect(cooldown.status).toBe(429);
    await database.client.authChallenge.update({
      where: { id: oldId },
      data: { createdAt: new Date(Date.now() - 31_000) },
    });
    expect((await agent.post('/v1/auth/email/resend').set('Origin', ORIGIN).send({})).status).toBe(
      201,
    );
    const oldAttempt = await request(app.getHttpServer())
      .post('/v1/auth/email/verify')
      .set('Origin', ORIGIN)
      .send({ challengeId: oldId, token: oldLink.searchParams.get('token') });
    expect(oldAttempt.status).toBe(400);
  });

  it('verifies a valid email once and rejects invalid, expired, and replayed tokens', async () => {
    const link = linkFromLatestEmail();
    const body = {
      challengeId: link.searchParams.get('challenge'),
      token: link.searchParams.get('token'),
    };
    const invalid = await request(app.getHttpServer())
      .post('/v1/auth/email/verify')
      .set('Origin', ORIGIN)
      .send({ ...body, token: 'x'.repeat(43) });
    expect(invalid.status).toBe(400);
    expect(
      (
        await request(app.getHttpServer())
          .post('/v1/auth/email/verify')
          .set('Origin', ORIGIN)
          .send(body)
      ).status,
    ).toBe(201);
    expect(
      (
        await request(app.getHttpServer())
          .post('/v1/auth/email/verify')
          .set('Origin', ORIGIN)
          .send(body)
      ).status,
    ).toBe(400);
    expect((await agent.get('/v1/organizations')).status).toBe(200);

    await secondAgent
      .post('/v1/auth/signup')
      .set('Origin', ORIGIN)
      .send({ email: secondEmail, password: PASSWORD });
    const expired = linkFromLatestEmail();
    await database.client.authChallenge.update({
      where: { id: expired.searchParams.get('challenge')! },
      data: { expiresAt: new Date(Date.now() - 1) },
    });
    expect(
      (
        await request(app.getHttpServer())
          .post('/v1/auth/email/verify')
          .set('Origin', ORIGIN)
          .send({
            challengeId: expired.searchParams.get('challenge'),
            token: expired.searchParams.get('token'),
          })
      ).status,
    ).toBe(400);
  });

  it('protects duplicate identity details with generic errors and non-enumerating recovery', async () => {
    const duplicate = await request(app.getHttpServer())
      .post('/v1/auth/signup')
      .set('Origin', ORIGIN)
      .send({ email, password: PASSWORD });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.code).toBe('ACCOUNT_DETAILS_UNAVAILABLE');
    const known = await request(app.getHttpServer())
      .post('/v1/auth/forgot-password')
      .set('Origin', ORIGIN)
      .send({ email });
    const unknown = await request(app.getHttpServer())
      .post('/v1/auth/forgot-password')
      .set('Origin', ORIGIN)
      .send({ email: `unknown-${runId}@example.test` });
    expect(known.status).toBe(202);
    expect(unknown.status).toBe(202);
    expect(known.body).toEqual(unknown.body);
  });

  it('keeps the old email until a verified email change and revokes sessions afterward', async () => {
    const started = await agent
      .post('/v1/profile/email/change')
      .set('Origin', ORIGIN)
      .send({ email: changedEmail, currentPassword: PASSWORD });
    expect(started.status).toBe(201);
    expect((await database.client.user.findUniqueOrThrow({ where: { email } })).email).toBe(email);
    const link = linkFromLatestEmail();
    expect(
      (
        await request(app.getHttpServer())
          .post('/v1/auth/email/verify')
          .set('Origin', ORIGIN)
          .send({
            challengeId: link.searchParams.get('challenge'),
            token: link.searchParams.get('token'),
          })
      ).status,
    ).toBe(201);
    expect((await agent.get('/v1/profile')).status).toBe(401);
    expect(
      (await database.client.user.findUniqueOrThrow({ where: { email: changedEmail } }))
        .emailVerifiedAt,
    ).toBeInstanceOf(Date);
    expect(
      (
        await agent
          .post('/v1/auth/login')
          .set('Origin', ORIGIN)
          .send({ email: changedEmail, password: PASSWORD })
      ).status,
    ).toBe(200);
  });

  it('normalizes and verifies E.164 mobile OTPs with attempt, expiry, and replay controls', async () => {
    const requested = await agent
      .post('/v1/profile/phone')
      .set('Origin', ORIGIN)
      .send({ phoneNumber: '+91 98765-43210', currentPassword: PASSWORD });
    expect(requested.status).toBe(201);
    const code = memoryDeliverySender.sms.at(-1)?.text.match(/\b(\d{6})\b/)?.[1];
    expect(code).toMatch(/^\d{6}$/);
    const stored = await database.client.authChallenge.findUniqueOrThrow({
      where: { id: requested.body.challengeId },
    });
    expect(stored.secretDigest).not.toContain(code!);
    expect(
      (
        await agent
          .post('/v1/profile/phone/verify')
          .set('Origin', ORIGIN)
          .send({ challengeId: requested.body.challengeId, code: '000000' })
      ).status,
    ).toBe(400);
    expect(
      (
        await agent
          .post('/v1/profile/phone/verify')
          .set('Origin', ORIGIN)
          .send({ challengeId: requested.body.challengeId, code })
      ).status,
    ).toBe(201);
    expect((await agent.get('/v1/profile')).body).toMatchObject({ phoneNumber: '+919876543210' });
    expect(
      (
        await agent
          .post('/v1/profile/phone/verify')
          .set('Origin', ORIGIN)
          .send({ challengeId: requested.body.challengeId, code })
      ).status,
    ).toBe(400);

    await database.client.authChallenge.update({
      where: { id: requested.body.challengeId },
      data: { createdAt: new Date(Date.now() - 31_000) },
    });
    const bounded = await agent
      .post('/v1/profile/phone')
      .set('Origin', ORIGIN)
      .send({ phoneNumber: '+919876543210', currentPassword: PASSWORD });
    const boundedCode = memoryDeliverySender.sms.at(-1)?.text.match(/\b(\d{6})\b/)?.[1];
    const wrongCode = boundedCode === '000000' ? '000001' : '000000';
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(
        (
          await agent
            .post('/v1/profile/phone/verify')
            .set('Origin', ORIGIN)
            .send({ challengeId: bounded.body.challengeId, code: wrongCode })
        ).status,
      ).toBe(400);
    }
    expect(
      (
        await agent
          .post('/v1/profile/phone/verify')
          .set('Origin', ORIGIN)
          .send({ challengeId: bounded.body.challengeId, code: boundedCode })
      ).status,
    ).toBe(400);

    await database.client.authChallenge.update({
      where: { id: bounded.body.challengeId },
      data: { createdAt: new Date(Date.now() - 31_000) },
    });
    const expiring = await agent
      .post('/v1/profile/phone')
      .set('Origin', ORIGIN)
      .send({ phoneNumber: '+919876543210', currentPassword: PASSWORD });
    const expiringCode = memoryDeliverySender.sms.at(-1)?.text.match(/\b(\d{6})\b/)?.[1];
    await database.client.authChallenge.update({
      where: { id: expiring.body.challengeId },
      data: { expiresAt: new Date(Date.now() - 1) },
    });
    expect(
      (
        await agent
          .post('/v1/profile/phone/verify')
          .set('Origin', ORIGIN)
          .send({ challengeId: expiring.body.challengeId, code: expiringCode })
      ).status,
    ).toBe(400);
  });

  it('changes passwords, revokes other sessions, and exposes only safe session metadata', async () => {
    const other = request.agent(app.getHttpServer());
    await other
      .post('/v1/auth/login')
      .set('Origin', ORIGIN)
      .send({ email: changedEmail, password: PASSWORD });
    const sessions = await agent.get('/v1/profile/sessions');
    expect(sessions.body.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(sessions.body)).not.toContain('token');
    const changed = await agent
      .post('/v1/profile/password')
      .set('Origin', ORIGIN)
      .send({ currentPassword: PASSWORD, password: NEW_PASSWORD, confirmPassword: NEW_PASSWORD });
    expect(changed.status).toBe(204);
    expect((await other.get('/v1/profile')).status).toBe(401);
    expect((await agent.get('/v1/profile')).status).toBe(200);
    expect(
      (
        await request(app.getHttpServer())
          .post('/v1/auth/login')
          .set('Origin', ORIGIN)
          .send({ email: changedEmail, password: NEW_PASSWORD })
      ).status,
    ).toBe(200);
  });

  it('resets a password once and revokes every existing session', async () => {
    const user = await database.client.user.findUniqueOrThrow({
      where: { email: changedEmail },
      select: { id: true },
    });
    await database.client.authChallenge.updateMany({
      where: { userId: user.id, purpose: 'password_reset' },
      data: { createdAt: new Date(Date.now() - 31_000) },
    });
    await request(app.getHttpServer())
      .post('/v1/auth/forgot-password')
      .set('Origin', ORIGIN)
      .send({ email: changedEmail });
    const link = linkFromLatestEmail();
    expect(link.pathname).toBe('/signin');
    expect(link.searchParams.get('action')).toBe('reset-password');
    const payload = {
      challengeId: link.searchParams.get('challenge'),
      token: link.searchParams.get('token'),
      password: PASSWORD,
      confirmPassword: PASSWORD,
    };
    expect(
      (
        await request(app.getHttpServer())
          .post('/v1/auth/reset-password')
          .set('Origin', ORIGIN)
          .send(payload)
      ).status,
    ).toBe(204);
    expect((await agent.get('/v1/profile')).status).toBe(401);
    expect(
      (
        await request(app.getHttpServer())
          .post('/v1/auth/reset-password')
          .set('Origin', ORIGIN)
          .send(payload)
      ).status,
    ).toBe(400);
    expect(
      (
        await request(app.getHttpServer())
          .post('/v1/auth/login')
          .set('Origin', ORIGIN)
          .send({ email: changedEmail, password: PASSWORD })
      ).status,
    ).toBe(200);
  });
});
