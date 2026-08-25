import { createDatabaseClient, type DatabaseClient } from '@accesspulse/db';
import { PLAN_CATALOG } from '@accesspulse/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DatabaseArtifactEntitlementResolver } from './artifact-entitlements.js';

describe('M8 plan-backed artifact entitlements', () => {
  let database: DatabaseClient;
  let organizationId: string;

  beforeAll(async () => {
    database = createDatabaseClient(
      process.env.DATABASE_URL ??
        'postgresql://accesspulse:accesspulse_local_only@localhost:5432/accesspulse?schema=public',
    );
    const run = `${Date.now()}-${Math.random()}`;
    const organization = await database.organization.create({
      data: { name: 'M8 artifact entitlement', slug: `m8-artifact-${run}` },
    });
    organizationId = organization.id;
  });

  afterAll(async () => {
    await database.organization.delete({ where: { id: organizationId } }).catch(() => undefined);
    await database.$disconnect();
  });

  it('changes future storage allowance and retention without deleting existing data', async () => {
    const resolver = new DatabaseArtifactEntitlementResolver(database, {
      maximumBytes: 5_000_000,
      organizationQuotaBytes: 100_000_000_000,
      retentionDays: 365,
    });
    expect(await resolver.forOrganization(organizationId)).toMatchObject({
      organizationQuotaBytes: PLAN_CATALOG.free.entitlements.artifactOrganizationQuotaBytes,
      retentionDays: PLAN_CATALOG.free.entitlements.artifactRetentionDays,
    });
    await database.subscription.create({
      data: {
        organizationId,
        stripeCustomerId: `cus_${organizationId}`,
        stripeSubscriptionId: `sub_${organizationId}`,
        planKey: 'agency',
        status: 'active',
        entitlementSnapshot: { ...PLAN_CATALOG.agency.entitlements },
      },
    });
    expect(await resolver.forOrganization(organizationId)).toMatchObject({
      organizationQuotaBytes: PLAN_CATALOG.agency.entitlements.artifactOrganizationQuotaBytes,
      retentionDays: PLAN_CATALOG.agency.entitlements.artifactRetentionDays,
    });
    const site = await database.site.create({
      data: {
        organizationId,
        name: 'Existing paid-plan evidence Site',
        origin: `https://${organizationId}.test`,
        normalizedOrigin: `https://${organizationId}.test`,
      },
    });
    const scan = await database.scan.create({
      data: {
        organizationId,
        siteId: site.id,
        idempotencyKey: `m8-storage-${organizationId}`,
        trigger: 'manual',
        configSnapshot: {},
      },
    });
    const page = await database.scannedPage.create({
      data: {
        organizationId,
        siteId: site.id,
        scanId: scan.id,
        normalizedRoute: '/',
        finalUrl: site.origin,
      },
    });
    const artifact = await database.evidenceArtifact.create({
      data: {
        organizationId,
        siteId: site.id,
        scanId: scan.id,
        scannedPageId: page.id,
        artifactType: 'screenshot',
        status: 'available',
        objectKey: `artifacts/11111111-1111-4111-8111-${organizationId.slice(-12).padStart(12, '0')}/22222222-2222-4222-8222-${organizationId.slice(-12).padStart(12, '0')}`,
        contentType: 'image/png',
        byteSize: 10,
        checksumSha256: 'a'.repeat(64),
        retentionUntil: new Date(Date.now() + 86_400_000),
      },
    });
    await database.subscription.update({
      where: { organizationId },
      data: { status: 'past_due' },
    });
    expect(await resolver.forOrganization(organizationId)).toMatchObject({
      organizationQuotaBytes: PLAN_CATALOG.free.entitlements.artifactOrganizationQuotaBytes,
      retentionDays: PLAN_CATALOG.free.entitlements.artifactRetentionDays,
    });
    expect(
      await database.evidenceArtifact.findUnique({ where: { id: artifact.id } }),
    ).not.toBeNull();
    expect(
      await database.organization.findUnique({ where: { id: organizationId } }),
    ).not.toBeNull();
  });
});
