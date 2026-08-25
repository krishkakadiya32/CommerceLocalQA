import { createHash, randomUUID } from 'node:crypto';

import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export const ARTIFACT_POLICY = {
  screenshotContentType: 'image/png',
  maximumScreenshotBytes: 1_500_000,
  maximumArtifactsPerPage: 1,
  maximumArtifactsPerScan: 25,
  defaultOrganizationQuotaBytes: 500 * 1024 * 1024,
  defaultRetentionDays: 30,
  defaultSignedUrlTtlSeconds: 300,
} as const;

export const STORAGE_FAILURE_CODES = {
  unavailable: 'STORAGE_UNAVAILABLE',
  tooLarge: 'ARTIFACT_TOO_LARGE',
  quotaExceeded: 'ARTIFACT_QUOTA_EXCEEDED',
  uploadFailed: 'ARTIFACT_UPLOAD_FAILED',
  notFound: 'ARTIFACT_NOT_FOUND',
  deleteFailed: 'ARTIFACT_DELETE_FAILED',
  invalidType: 'ARTIFACT_INVALID_CONTENT_TYPE',
} as const;

export interface ArtifactStorage {
  putObject(input: {
    objectKey: string;
    body: Uint8Array;
    contentType: 'image/png';
    checksumSha256: string;
  }): Promise<void>;
  deleteObject(objectKey: string): Promise<void>;
  signedGetUrl(objectKey: string, expiresInSeconds: number): Promise<string>;
  healthCheck?(): Promise<void>;
}

export interface S3StorageConfiguration {
  endpoint?: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
}

export class S3ArtifactStorage implements ArtifactStorage {
  private readonly client: S3Client;

  constructor(private readonly configuration: S3StorageConfiguration) {
    this.client = new S3Client({
      ...(configuration.endpoint ? { endpoint: configuration.endpoint } : {}),
      region: configuration.region,
      forcePathStyle: configuration.forcePathStyle,
      credentials: {
        accessKeyId: configuration.accessKeyId,
        secretAccessKey: configuration.secretAccessKey,
      },
    });
  }

  async putObject(input: {
    objectKey: string;
    body: Uint8Array;
    contentType: 'image/png';
    checksumSha256: string;
  }): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.configuration.bucket,
        Key: input.objectKey,
        Body: input.body,
        ContentType: input.contentType,
        ChecksumSHA256: Buffer.from(input.checksumSha256, 'hex').toString('base64'),
        Metadata: { sha256: input.checksumSha256 },
      }),
    );
  }

  async deleteObject(objectKey: string): Promise<void> {
    await this.client.send(
      new DeleteObjectCommand({ Bucket: this.configuration.bucket, Key: objectKey }),
    );
  }

  signedGetUrl(objectKey: string, expiresInSeconds: number): Promise<string> {
    return getSignedUrl(
      this.client,
      new GetObjectCommand({ Bucket: this.configuration.bucket, Key: objectKey }),
      { expiresIn: expiresInSeconds },
    );
  }

  async healthCheck(): Promise<void> {
    await this.client.send(new HeadBucketCommand({ Bucket: this.configuration.bucket }));
  }
}

export function createOpaqueObjectKey(): string {
  return `artifacts/${randomUUID()}/${randomUUID()}`;
}

export function sha256Hex(body: Uint8Array): string {
  return createHash('sha256').update(body).digest('hex');
}

export function validatePngScreenshot(body: Uint8Array, maximumBytes: number): void {
  if (body.byteLength === 0 || body.byteLength > maximumBytes) {
    throw new Error(STORAGE_FAILURE_CODES.tooLarge);
  }
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (signature.some((byte, index) => body[index] !== byte)) {
    throw new Error(STORAGE_FAILURE_CODES.invalidType);
  }
}
