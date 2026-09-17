import { ARTIFACT_AUDIT_ACTIONS } from '@accesspulse/shared';
import {
  ARTIFACT_POLICY,
  STORAGE_FAILURE_CODES,
  isNotFoundS3Error,
  sha256Hex,
  validatePngScreenshot,
  type ArtifactStorage,
} from '@accesspulse/storage';
import { Inject, Injectable } from '@nestjs/common';

import { AppException } from '../common/app.exception.js';
import type { AuthContext, TenantContext } from '../common/request-context.js';
import { APP_ENVIRONMENT, type AppEnvironment } from '../config.js';
import { DatabaseService } from '../database/database.service.js';
import { ARTIFACT_STORAGE } from './artifact-storage.provider.js';

const safeArtifactSelection = {
  id: true,
  artifactType: true,
  contentType: true,
  byteSize: true,
  checksumSha256: true,
  createdAt: true,
  retentionUntil: true,
  deletedAt: true,
};

@Injectable()
export class ArtifactsService {
  constructor(
    private readonly database: DatabaseService,
    @Inject(ARTIFACT_STORAGE) private readonly storage: ArtifactStorage,
    @Inject(APP_ENVIRONMENT) private readonly environment: AppEnvironment,
  ) {}

  async export(tenant: TenantContext, artifactId: string) {
    const artifact = await this.database.client.evidenceArtifact.findFirst({
      where: {
        id: artifactId,
        organizationId: tenant.organizationId,
        status: 'available',
        deletedAt: null,
        retentionUntil: { gt: new Date() },
      },
      select: { id: true, objectKey: true, byteSize: true, checksumSha256: true, contentType: true },
    });
    if (!artifact) throw this.notFound();
    try {
      if (!this.storage.readObject || artifact.contentType !== 'image/png')
        throw new Error(STORAGE_FAILURE_CODES.invalidType);
      const body = await this.storage.readObject(
        artifact.objectKey,
        ARTIFACT_POLICY.maximumScreenshotBytes,
      );
      validatePngScreenshot(body, ARTIFACT_POLICY.maximumScreenshotBytes);
      if (body.byteLength !== artifact.byteSize || sha256Hex(body) !== artifact.checksumSha256)
        throw new Error('ARTIFACT_INTEGRITY_MISMATCH');
      return { dataUrl: `data:image/png;base64,${Buffer.from(body).toString('base64')}` };
    } catch (error: unknown) {
      if (isNotFoundS3Error(error)) {
        await this.markArtifactMissing(artifact.id);
        throw this.notFound('The screenshot evidence is not available in storage.');
      }
      throw new AppException(503, {
        code: STORAGE_FAILURE_CODES.unavailable,
        title: 'Evidence export unavailable',
        detail: 'This screenshot could not be exported. Text findings remain available.',
      });
    }
  }

  async access(tenant: TenantContext, artifactId: string) {
    const artifact = await this.database.client.evidenceArtifact.findFirst({
      where: {
        id: artifactId,
        organizationId: tenant.organizationId,
        status: 'available',
        deletedAt: null,
        retentionUntil: { gt: new Date() },
      },
      select: { ...safeArtifactSelection, objectKey: true },
    });
    if (!artifact) throw this.notFound();

    if (this.storage.objectExists) {
      try {
        const exists = await this.storage.objectExists(artifact.objectKey);
        if (!exists) {
          await this.markArtifactMissing(artifact.id);
          throw this.notFound('The screenshot evidence is not available in storage.');
        }
      } catch (error: unknown) {
        if (error instanceof AppException) throw error;
        throw new AppException(503, {
          code: STORAGE_FAILURE_CODES.unavailable,
          title: 'Evidence storage unavailable',
          detail: 'Screenshot evidence is temporarily unavailable. Text evidence remains available.',
        });
      }
    }

    try {
      const accessUrl = await this.storage.signedGetUrl(
        artifact.objectKey,
        this.environment.ARTIFACT_SIGNED_URL_TTL_SECONDS,
      );
      const { objectKey: _objectKey, ...metadata } = artifact;
      void _objectKey;
      return {
        ...metadata,
        accessUrl,
        expiresAt: new Date(Date.now() + this.environment.ARTIFACT_SIGNED_URL_TTL_SECONDS * 1_000),
      };
    } catch {
      throw new AppException(503, {
        code: STORAGE_FAILURE_CODES.unavailable,
        title: 'Evidence storage unavailable',
        detail: 'Screenshot evidence is temporarily unavailable. Text evidence remains available.',
      });
    }
  }

  async delete(
    tenant: TenantContext,
    auth: AuthContext,
    artifactId: string,
    correlationId: string,
  ): Promise<void> {
    const artifact = await this.database.client.evidenceArtifact.findFirst({
      where: { id: artifactId, organizationId: tenant.organizationId },
      select: { id: true, objectKey: true, status: true },
    });
    if (!artifact) throw this.notFound();
    if (artifact.status === 'deleted') return;
    try {
      await this.storage.deleteObject(artifact.objectKey);
    } catch {
      await this.database.client.evidenceArtifact.update({
        where: { id: artifact.id },
        data: {
          status: 'delete_failed',
          deletionAttemptedAt: new Date(),
          failureCode: STORAGE_FAILURE_CODES.deleteFailed,
        },
      });
      throw new AppException(503, {
        code: STORAGE_FAILURE_CODES.deleteFailed,
        title: 'Evidence deletion delayed',
        detail: 'The evidence could not be deleted yet. It remains unavailable for new access.',
      });
    }
    await this.database.client.$transaction([
      this.database.client.evidenceArtifact.update({
        where: { id: artifact.id },
        data: {
          status: 'deleted',
          deletedAt: new Date(),
          deletionAttemptedAt: new Date(),
          failureCode: null,
        },
      }),
      this.database.client.auditLog.create({
        data: {
          organizationId: tenant.organizationId,
          actorUserId: auth.userId,
          action: ARTIFACT_AUDIT_ACTIONS.deleted,
          targetType: 'EvidenceArtifact',
          targetId: artifact.id,
          correlationId,
        },
      }),
    ]);
  }

  private async markArtifactMissing(artifactId: string): Promise<void> {
    await this.database.client.evidenceArtifact
      .update({
        where: { id: artifactId },
        data: {
          status: 'delete_failed',
          failureCode: STORAGE_FAILURE_CODES.notFound,
          deletedAt: new Date(),
        },
      })
      .catch(() => undefined);
  }

  private notFound(detail = 'The evidence artifact could not be found.'): AppException {
    return new AppException(404, {
      code: 'RESOURCE_NOT_FOUND',
      title: 'Evidence not found',
      detail,
    });
  }
}
