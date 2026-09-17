import type { DatabaseClient } from '@accesspulse/db';
import {
  ARTIFACT_POLICY,
  STORAGE_FAILURE_CODES,
  createOpaqueObjectKey,
  normalizeObjectKey,
  sha256Hex,
  validatePngScreenshot,
  type ArtifactStorage,
} from '@accesspulse/storage';

export interface ArtifactLimits {
  maximumBytes: number;
  organizationQuotaBytes: number;
  retentionDays: number;
}

export interface ArtifactEntitlementResolver {
  forOrganization(organizationId: string): Promise<ArtifactLimits>;
}

type ArtifactLimitsSource = ArtifactLimits | ArtifactEntitlementResolver;

export class ArtifactWriter {
  constructor(
    private readonly database: DatabaseClient,
    private readonly storage: ArtifactStorage,
    private readonly limitsSource: ArtifactLimitsSource,
  ) {}

  async persistScreenshot(input: {
    organizationId: string;
    siteId: string;
    scanId: string;
    scannedPageId: string;
    body: Uint8Array;
    contentType: 'image/png';
  }) {
    const limits = await this.resolveLimits(input.organizationId);
    validatePngScreenshot(input.body, limits.maximumBytes);
    if (input.contentType !== ARTIFACT_POLICY.screenshotContentType) {
      throw new Error(STORAGE_FAILURE_CODES.invalidType);
    }
    const checksumSha256 = sha256Hex(input.body);
    const objectKey = normalizeObjectKey(createOpaqueObjectKey());
    const metadata = await this.database.$transaction(
      async (transaction) => {
        // Serialize quota/count decisions for this tenant so concurrent scan workers
        // cannot all observe the same remaining storage allowance.
        await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`artifact-quota:${input.organizationId}`}))`;
        const existing = await transaction.evidenceArtifact.findUnique({
          where: {
            scannedPageId_artifactType: {
              scannedPageId: input.scannedPageId,
              artifactType: 'screenshot',
            },
          },
        });
        if (existing?.status === 'available') return { artifact: existing, created: false };
        if (existing?.status === 'pending') {
          const usage = await transaction.evidenceArtifact.aggregate({
            where: {
              organizationId: input.organizationId,
              id: { not: existing.id },
              status: { in: ['pending', 'available'] },
            },
            _sum: { byteSize: true },
          });
          if ((usage._sum.byteSize ?? 0) + input.body.byteLength > limits.organizationQuotaBytes) {
            throw new Error(STORAGE_FAILURE_CODES.quotaExceeded);
          }
          const artifact = await transaction.evidenceArtifact.update({
            where: { id: existing.id },
            data: {
              byteSize: input.body.byteLength,
              checksumSha256,
              retentionUntil: new Date(Date.now() + limits.retentionDays * 86_400_000),
            },
          });
          return { artifact, created: true };
        }
        if (existing) await transaction.evidenceArtifact.delete({ where: { id: existing.id } });
        const [usage, scanCount] = await Promise.all([
          transaction.evidenceArtifact.aggregate({
            where: {
              organizationId: input.organizationId,
              status: { in: ['pending', 'available'] },
            },
            _sum: { byteSize: true },
          }),
          transaction.evidenceArtifact.count({
            where: { scanId: input.scanId, status: { in: ['pending', 'available'] } },
          }),
        ]);
        if ((usage._sum.byteSize ?? 0) + input.body.byteLength > limits.organizationQuotaBytes) {
          throw new Error(STORAGE_FAILURE_CODES.quotaExceeded);
        }
        if (scanCount >= ARTIFACT_POLICY.maximumArtifactsPerScan) {
          throw new Error(STORAGE_FAILURE_CODES.quotaExceeded);
        }
        const artifact = await transaction.evidenceArtifact.create({
          data: {
            organizationId: input.organizationId,
            siteId: input.siteId,
            scanId: input.scanId,
            scannedPageId: input.scannedPageId,
            artifactType: 'screenshot',
            objectKey,
            contentType: input.contentType,
            byteSize: input.body.byteLength,
            checksumSha256,
            retentionUntil: new Date(Date.now() + limits.retentionDays * 86_400_000),
          },
        });
        return { artifact, created: true };
      },
      { maxWait: 10_000, timeout: 30_000 },
    );
    if (!metadata.created) return metadata.artifact;
    try {
      await this.storage.putObject({
        objectKey: metadata.artifact.objectKey,
        body: input.body,
        contentType: input.contentType,
        checksumSha256,
      });
      return await this.database.evidenceArtifact.update({
        where: { id: metadata.artifact.id },
        data: { status: 'available' },
      });
    } catch (error) {
      await this.storage.deleteObject(metadata.artifact.objectKey).catch(() => undefined);
      await this.database.evidenceArtifact
        .delete({ where: { id: metadata.artifact.id } })
        .catch(() => undefined);
      if (
        error instanceof Error &&
        Object.values(STORAGE_FAILURE_CODES).includes(error.message as never)
      ) {
        throw error;
      }
      throw new Error(STORAGE_FAILURE_CODES.uploadFailed, { cause: error });
    }
  }

  private async resolveLimits(organizationId: string): Promise<ArtifactLimits> {
    if ('forOrganization' in this.limitsSource) {
      return this.limitsSource.forOrganization(organizationId);
    }
    return this.limitsSource;
  }
}
