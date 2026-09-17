import { createHash, randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';

import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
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
  readObject?(objectKey: string, maximumBytes: number): Promise<Uint8Array>;
  objectExists?(objectKey: string): Promise<boolean>;
  headObject?(
    objectKey: string,
  ): Promise<{ exists: boolean; contentLength?: number | undefined; contentType?: string | undefined }>;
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
    const key = normalizeObjectKey(input.objectKey);
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.configuration.bucket,
        Key: key,
        Body: input.body,
        ContentType: input.contentType,
        ChecksumSHA256: Buffer.from(input.checksumSha256, 'hex').toString('base64'),
        Metadata: { sha256: input.checksumSha256 },
      }),
    );
  }

  async deleteObject(objectKey: string): Promise<void> {
    const key = normalizeObjectKey(objectKey);
    await this.client.send(
      new DeleteObjectCommand({ Bucket: this.configuration.bucket, Key: key }),
    );
  }

  signedGetUrl(objectKey: string, expiresInSeconds: number): Promise<string> {
    const key = normalizeObjectKey(objectKey);
    return getSignedUrl(
      this.client,
      new GetObjectCommand({ Bucket: this.configuration.bucket, Key: key }),
      { expiresIn: expiresInSeconds },
    );
  }

  async healthCheck(): Promise<void> {
    await this.client.send(new HeadBucketCommand({ Bucket: this.configuration.bucket }));
  }

  async objectExists(objectKey: string): Promise<boolean> {
    const key = normalizeObjectKey(objectKey);
    try {
      await this.client.send(
        new HeadObjectCommand({ Bucket: this.configuration.bucket, Key: key }),
      );
      return true;
    } catch (error: unknown) {
      if (isNotFoundS3Error(error)) {
        return false;
      }
      throw error;
    }
  }

  async headObject(
    objectKey: string,
  ): Promise<{ exists: boolean; contentLength?: number | undefined; contentType?: string | undefined }> {
    const key = normalizeObjectKey(objectKey);
    try {
      const response = await this.client.send(
        new HeadObjectCommand({ Bucket: this.configuration.bucket, Key: key }),
      );
      return {
        exists: true,
        contentLength: response.ContentLength,
        contentType: response.ContentType,
      };
    } catch (error: unknown) {
      if (isNotFoundS3Error(error)) {
        return { exists: false };
      }
      throw error;
    }
  }

  async readObject(objectKey: string, maximumBytes: number): Promise<Uint8Array> {
    const key = normalizeObjectKey(objectKey);
    const maximum = Math.min(maximumBytes, ARTIFACT_POLICY.maximumScreenshotBytes);
    const controller = new AbortController();
    let stream: Readable | undefined;
    try {
      const response = await this.client.send(
        new GetObjectCommand({ Bucket: this.configuration.bucket, Key: key }),
        { abortSignal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]) },
      );
      if (!(response.Body instanceof Readable)) throw new Error(STORAGE_FAILURE_CODES.unavailable);
      stream = response.Body;
      // Own late errors from SDK checksum validation when a bounded read is aborted.
      // The async iterator still rejects read failures during normal consumption.
      stream.on('error', () => undefined);
      if ((response.ContentLength ?? 0) > maximum) throw new Error(STORAGE_FAILURE_CODES.tooLarge);
      const chunks: Uint8Array[] = [];
      let length = 0;
      for await (const chunk of stream as AsyncIterable<Uint8Array>) {
        length += chunk.byteLength;
        if (length > maximum) throw new Error(STORAGE_FAILURE_CODES.tooLarge);
        chunks.push(chunk);
      }
      const body = Buffer.concat(chunks, length);
      validatePngScreenshot(body, maximum);
      return body;
    } finally {
      stream?.destroy();
      controller.abort();
    }
  }
}

export function normalizeObjectKey(objectKey: string): string {
  return objectKey.trim().replace(/^\/+/, '');
}

export function isNotFoundS3Error(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as Record<string, unknown>;
  if (err.name === 'NotFound' || err.name === 'NoSuchKey') return true;
  const meta = err.$metadata as Record<string, unknown> | undefined;
  if (meta?.httpStatusCode === 404) return true;
  if (err.statusCode === 404 || err.status === 404) return true;
  if (typeof err.message === 'string') {
    const msg = err.message.toLowerCase();
    if (msg.includes('nosuchkey') || msg.includes('not found') || msg.includes('does not exist')) {
      return true;
    }
  }
  return false;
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
