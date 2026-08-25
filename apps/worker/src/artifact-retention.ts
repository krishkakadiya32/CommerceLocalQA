import type { DatabaseClient } from '@accesspulse/db';
import { STORAGE_FAILURE_CODES, type ArtifactStorage } from '@accesspulse/storage';

export class ArtifactRetentionCleaner {
  constructor(
    private readonly database: DatabaseClient,
    private readonly storage: ArtifactStorage,
  ) {}

  async runOnce(now = new Date(), limit = 100): Promise<{ deleted: number; failed: number }> {
    const candidates = await this.database.evidenceArtifact.findMany({
      where: {
        retentionUntil: { lte: now },
        status: { in: ['available', 'delete_failed'] },
        deletedAt: null,
      },
      orderBy: { retentionUntil: 'asc' },
      take: Math.min(Math.max(limit, 1), 100),
      select: { id: true, organizationId: true, objectKey: true, retentionUntil: true },
    });
    let deleted = 0;
    let failed = 0;
    for (const candidate of candidates) {
      const claimed = await this.database.evidenceArtifact.updateMany({
        where: {
          id: candidate.id,
          organizationId: candidate.organizationId,
          retentionUntil: { lte: now },
          status: { in: ['available', 'delete_failed'] },
          deletedAt: null,
        },
        data: { status: 'pending', deletionAttemptedAt: now, failureCode: null },
      });
      if (claimed.count !== 1) continue;
      try {
        await this.storage.deleteObject(candidate.objectKey);
        await this.database.evidenceArtifact.update({
          where: { id: candidate.id },
          data: { status: 'deleted', deletedAt: now, failureCode: null },
        });
        deleted += 1;
      } catch {
        await this.database.evidenceArtifact.update({
          where: { id: candidate.id },
          data: { status: 'delete_failed', failureCode: STORAGE_FAILURE_CODES.deleteFailed },
        });
        failed += 1;
      }
    }
    return { deleted, failed };
  }
}
