import 'reflect-metadata';

import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { sha256Hex, type ArtifactStorage } from '@accesspulse/storage';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { AppModule } from './app.module.js';
import { configureApplication } from './application.js';
import { ARTIFACT_STORAGE } from './artifacts/artifact-storage.provider.js';
import { appEnvironmentSchema } from './config.js';
import { DatabaseService } from './database/database.service.js';

const ORIGIN = 'http://localhost:3000';
const PASSWORD = 'A secure M7 password!';
const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
const runId = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
const emails = [
  `m7-a-${runId}@example.test`,
  `m7-b-${runId}@example.test`,
  `m7-erase-${runId}@example.test`,
  `m7-member-${runId}@example.test`,
];

class MemoryStorage implements ArtifactStorage {
  readonly objects = new Map<string, Uint8Array>();
  readonly signedUrls: string[] = [];
  failDelete = false;
  readObject(objectKey: string): Promise<Uint8Array> {
    const body = this.objects.get(objectKey);
    return body ? Promise.resolve(body) : Promise.reject(new Error('missing'));
  }
  putObject(input: {
    objectKey: string;
    body: Uint8Array;
    contentType: 'image/png';
    checksumSha256: string;
  }): Promise<void> {
    this.objects.set(input.objectKey, input.body);
    return Promise.resolve();
  }
  deleteObject(objectKey: string): Promise<void> {
    if (this.failDelete) return Promise.reject(new Error('fixture delete failure'));
    this.objects.delete(objectKey);
    return Promise.resolve();
  }
  signedGetUrl(objectKey: string, expiresInSeconds: number): Promise<string> {
    const url = `https://signed.test/${objectKey}?X-Amz-Expires=${expiresInSeconds}&X-Amz-Signature=secret`;
    this.signedUrls.push(url);
    return Promise.resolve(url);
  }
  objectExists(objectKey: string): Promise<boolean> {
    return Promise.resolve(this.objects.has(objectKey));
  }
}

describe('M7 artifact privacy and organization erasure boundary', () => {
  let app: INestApplication;
  let database: DatabaseService;
  const storage = new MemoryStorage();
  let ownerA: ReturnType<typeof request.agent>;
  let ownerB: ReturnType<typeof request.agent>;
  let ownerErase: ReturnType<typeof request.agent>;
  let memberErase: ReturnType<typeof request.agent>;
  let organizationAId: string;
  let organizationBId: string;
  let organizationEraseId: string;
  let artifactAId: string;
  let artifactBId: string;
  let artifactEraseId: string;
  let siteEraseId: string;

  beforeAll(async () => {
    process.env.DATABASE_URL ??=
      'postgresql://accesspulse:accesspulse_local_only@localhost:5432/accesspulse?schema=public';
    process.env.REDIS_URL = 'redis://localhost:6379';
    process.env.NODE_ENV = 'test';
    process.env.AUTH_REQUIRE_EMAIL_VERIFICATION = 'false';
    process.env.WEB_ORIGIN = ORIGIN;
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ARTIFACT_STORAGE)
      .useValue(storage)
      .compile();
    app = module.createNestApplication();
    configureApplication(app, appEnvironmentSchema.parse(process.env));
    await app.init();
    database = app.get(DatabaseService);
    ownerA = request.agent(app.getHttpServer());
    ownerB = request.agent(app.getHttpServer());
    ownerErase = request.agent(app.getHttpServer());
    memberErase = request.agent(app.getHttpServer());
    await Promise.all(
      [ownerA, ownerB, ownerErase, memberErase].map((agent, index) =>
        agent
          .post('/v1/auth/signup')
          .set('Origin', ORIGIN)
          .send({ email: emails[index], password: PASSWORD }),
      ),
    );
    organizationAId = (
      await ownerA.post('/v1/organizations').set('Origin', ORIGIN).send({ name: 'M7 Tenant A' })
    ).body.id as string;
    organizationBId = (
      await ownerB.post('/v1/organizations').set('Origin', ORIGIN).send({ name: 'M7 Tenant B' })
    ).body.id as string;
    organizationEraseId = (
      await ownerErase
        .post('/v1/organizations')
        .set('Origin', ORIGIN)
        .send({ name: 'M7 Erasure Tenant' })
    ).body.id as string;
    await ownerErase
      .post(`/v1/organizations/${organizationEraseId}/memberships`)
      .set('Origin', ORIGIN)
      .send({ email: emails[3], role: 'member' });
    await memberErase
      .post('/v1/auth/active-organization')
      .set('Origin', ORIGIN)
      .send({ organizationId: organizationEraseId });

    const createArtifactFixture = async (organizationId: string, suffix: string) => {
      const site = await database.client.site.create({
        data: {
          organizationId,
          name: `M7 ${suffix}`,
          origin: `https://m7-${suffix}-${runId}.test`,
          normalizedOrigin: `https://m7-${suffix}-${runId}.test`,
        },
      });
      const scan = await database.client.scan.create({
        data: {
          organizationId,
          siteId: site.id,
          idempotencyKey: `m7-${suffix}-${runId}`,
          trigger: 'manual',
          status: 'completed',
          completedAt: new Date(),
          configSnapshot: {},
        },
      });
      const page = await database.client.scannedPage.create({
        data: {
          organizationId,
          siteId: site.id,
          scanId: scan.id,
          normalizedRoute: '/',
          finalUrl: site.origin,
        },
      });
      const objectKey = `artifacts/00000000-0000-4000-8000-${suffix.padEnd(12, '0')}/11111111-1111-4111-8111-${suffix.padEnd(12, '1')}`;
      const artifact = await database.client.evidenceArtifact.create({
        data: {
          organizationId,
          siteId: site.id,
          scanId: scan.id,
          scannedPageId: page.id,
          artifactType: 'screenshot',
          status: 'available',
          objectKey,
          contentType: 'image/png',
          byteSize: 9,
          checksumSha256: sha256Hex(png),
          retentionUntil: new Date(Date.now() + 86_400_000),
        },
      });
      storage.objects.set(objectKey, png);
      return { artifact, site };
    };
    const [fixtureA, fixtureB, fixtureErase] = await Promise.all([
      createArtifactFixture(organizationAId, 'a'),
      createArtifactFixture(organizationBId, 'b'),
      createArtifactFixture(organizationEraseId, 'e'),
    ]);
    artifactAId = fixtureA.artifact.id;
    artifactBId = fixtureB.artifact.id;
    artifactEraseId = fixtureErase.artifact.id;
    siteEraseId = fixtureErase.site.id;
  });

  afterAll(async () => {
    await database.client.organization.deleteMany({
      where: { id: { in: [organizationAId, organizationBId, organizationEraseId] } },
    });
    await database.client.user.deleteMany({ where: { email: { in: emails } } });
    await app.close();
  });

  it('issues object-specific bounded signed access without exposing internal keys or logging URLs', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const response = await ownerA.get(`/v1/artifacts/${artifactAId}/access`);
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      id: artifactAId,
      artifactType: 'screenshot',
      contentType: 'image/png',
      byteSize: 9,
    });
    expect(response.body.accessUrl).toContain('X-Amz-Expires=300');
    expect(new Date(response.body.expiresAt).getTime() - Date.now()).toBeLessThanOrEqual(301_000);
    expect(response.body.objectKey).toBeUndefined();
    expect(JSON.stringify([...info.mock.calls, ...error.mock.calls])).not.toContain(
      'X-Amz-Signature',
    );
    info.mockRestore();
    error.mockRestore();
  });

  it('conceals foreign artifacts and blocks unauthenticated/member deletion', async () => {
    const attempts = await Promise.all([
      ownerA.get(`/v1/artifacts/${artifactBId}/access`),
      ownerA.delete(`/v1/artifacts/${artifactBId}`).set('Origin', ORIGIN),
      ownerB.get(`/v1/artifacts/${artifactAId}/access`),
      request(app.getHttpServer()).get(`/v1/artifacts/${artifactAId}/access`),
      memberErase.delete(`/v1/artifacts/${artifactEraseId}`).set('Origin', ORIGIN),
    ]);
    expect(attempts.map(({ status }) => status)).toEqual([404, 404, 404, 401, 403]);
  });

  it('exports bounded private evidence without access links and rejects foreign or expired data', async () => {
    const exported = await ownerA.get(`/v1/artifacts/${artifactAId}/export`);
    expect(exported.status).toBe(200);
    expect(exported.body).toEqual({
      dataUrl: `data:image/png;base64,${Buffer.from(png).toString('base64')}`,
    });
    expect(exported.headers['cache-control']).toBe('no-store');
    expect((await ownerB.get(`/v1/artifacts/${artifactAId}/export`)).status).toBe(404);
    expect(
      (await request(app.getHttpServer()).get(`/v1/artifacts/${artifactAId}/export`)).status,
    ).toBe(401);
    await database.client.evidenceArtifact.update({
      where: { id: artifactAId },
      data: { retentionUntil: new Date(0) },
    });
    expect((await ownerA.get(`/v1/artifacts/${artifactAId}/export`)).status).toBe(404);
    await database.client.evidenceArtifact.update({
      where: { id: artifactAId },
      data: { retentionUntil: new Date(Date.now() + 86_400_000), checksumSha256: '0'.repeat(64) },
    });
    const corrupt = await ownerA.get(`/v1/artifacts/${artifactAId}/export`);
    expect(corrupt.status).toBe(503);
    expect(corrupt.body.code).toBe('STORAGE_UNAVAILABLE');
    expect(JSON.stringify(corrupt.body)).not.toContain('objectKey');
    await database.client.evidenceArtifact.update({
      where: { id: artifactAId },
      data: { checksumSha256: sha256Hex(png) },
    });
  });

  it('deletes by tenant-scoped artifact ID and makes future access unavailable', async () => {
    expect((await ownerA.delete(`/v1/artifacts/${artifactAId}`).set('Origin', ORIGIN)).status).toBe(
      204,
    );
    expect((await ownerA.get(`/v1/artifacts/${artifactAId}/access`)).status).toBe(404);
    expect((await ownerA.get(`/v1/artifacts/${artifactAId}/export`)).status).toBe(404);
    expect(
      await database.client.auditLog.findFirst({
        where: { organizationId: organizationAId, action: 'artifact.deleted' },
      }),
    ).toMatchObject({ targetId: artifactAId });
  });

  it('handles missing storage objects honestly, returns 404, and marks DB status delete_failed', async () => {
    // Artifact B is initially available in storage
    const initial = await ownerB.get(`/v1/artifacts/${artifactBId}/access`);
    expect(initial.status).toBe(200);
    expect(initial.body.accessUrl).toContain('https://signed.test/');

    // Simulate object missing from storage (e.g. deleted or never synced)
    const artifactRecord = await database.client.evidenceArtifact.findUniqueOrThrow({
      where: { id: artifactBId },
    });
    storage.objects.delete(artifactRecord.objectKey);

    // Accessing missing artifact returns 404 and does NOT return a broken signed URL
    const missingAccess = await ownerB.get(`/v1/artifacts/${artifactBId}/access`);
    expect(missingAccess.status).toBe(404);
    expect(missingAccess.body.code).toBe('RESOURCE_NOT_FOUND');

    // Database record is reconciled and no longer available
    const reconciled = await database.client.evidenceArtifact.findUniqueOrThrow({
      where: { id: artifactBId },
    });
    expect(reconciled.status).toBe('delete_failed');
    expect(reconciled.failureCode).toBe('ARTIFACT_NOT_FOUND');
    expect(reconciled.deletedAt).not.toBeNull();

    // Subsequent access still returns 404
    const subsequent = await ownerB.get(`/v1/artifacts/${artifactBId}/access`);
    expect(subsequent.status).toBe(404);
  });

  it('requires owner role and exact confirmation while rejecting client-supplied organization scope', async () => {
    expect(
      (
        await memberErase
          .post('/v1/organization-erasure')
          .set('Origin', ORIGIN)
          .send({ confirmation: 'ERASE ORGANIZATION' })
      ).status,
    ).toBe(403);
    expect(
      (
        await ownerErase
          .post('/v1/organization-erasure')
          .set('Origin', ORIGIN)
          .send({ confirmation: 'wrong' })
      ).status,
    ).toBe(400);
    expect(
      (
        await ownerA
          .post('/v1/organization-erasure')
          .set('Origin', ORIGIN)
          .send({ confirmation: 'ERASE ORGANIZATION', organizationId: organizationEraseId })
      ).status,
    ).toBe(400);
  });

  it('erases only the active tenant artifacts/data and invalidates active organization state', async () => {
    storage.failDelete = true;
    const delayed = await ownerErase
      .post('/v1/organization-erasure')
      .set('Origin', ORIGIN)
      .send({ confirmation: 'ERASE ORGANIZATION' });
    expect(delayed.status).toBe(503);
    expect(delayed.body.code).toBe('ARTIFACT_DELETE_FAILED');
    expect(
      await database.client.organization.findUnique({ where: { id: organizationEraseId } }),
    ).toMatchObject({ erasureRequestedAt: expect.any(Date), erasedAt: null });
    storage.failDelete = false;
    const response = await ownerErase
      .post('/v1/organization-erasure')
      .set('Origin', ORIGIN)
      .send({ confirmation: 'ERASE ORGANIZATION' });
    expect(response.status).toBe(201);
    expect(response.body.status).toBe('completed');
    expect(await database.client.site.findUnique({ where: { id: siteEraseId } })).toBeNull();
    expect(
      await database.client.evidenceArtifact.findUnique({ where: { id: artifactEraseId } }),
    ).toBeNull();
    expect(
      await database.client.organization.findUnique({ where: { id: organizationEraseId } }),
    ).toMatchObject({
      name: 'Erased organization',
      archivedAt: expect.any(Date),
      erasedAt: expect.any(Date),
    });
    expect((await ownerErase.get('/v1/dashboard')).status).toBe(409);
    expect(
      await database.client.organization.findUnique({ where: { id: organizationAId } }),
    ).not.toBeNull();
    expect(
      await database.client.organization.findUnique({ where: { id: organizationBId } }),
    ).not.toBeNull();
  });
});
