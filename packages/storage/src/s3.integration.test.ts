import { describe, expect, it } from 'vitest';

import { S3ArtifactStorage, createOpaqueObjectKey, sha256Hex } from './index.js';

const runS3 = process.env.RUN_S3_INTEGRATION === 'true';
const describeS3 = runS3 ? describe : describe.skip;

describeS3('real private S3-compatible storage', () => {
  it('uploads privately, authorizes a short-lived object URL, expires it, and deletes it', async () => {
    const endpoint = process.env.S3_ENDPOINT ?? 'http://localhost:9000';
    const bucket = process.env.S3_BUCKET ?? 'accesspulse-local';
    const storage = new S3ArtifactStorage({
      endpoint,
      region: process.env.S3_REGION ?? 'us-east-1',
      bucket,
      accessKeyId: process.env.S3_ACCESS_KEY_ID ?? 'accesspulse_minio_local',
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? 'accesspulse_minio_local_only',
      forcePathStyle: true,
    });
    const objectKey = createOpaqueObjectKey();
    const body = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7]);
    await storage.putObject({
      objectKey,
      body,
      contentType: 'image/png',
      checksumSha256: sha256Hex(body),
    });
    try {
      const anonymous = await fetch(`${endpoint}/${bucket}/${objectKey}`);
      expect(anonymous.status).toBe(403);
      const accessUrl = await storage.signedGetUrl(objectKey, 1);
      const authorized = await fetch(accessUrl);
      expect(authorized.status).toBe(200);
      expect(authorized.headers.get('content-type')).toContain('image/png');
      expect(new Uint8Array(await authorized.arrayBuffer())).toEqual(body);
      expect(new Uint8Array(await storage.readObject(objectKey, 100))).toEqual(body);
      await expect(storage.readObject(objectKey, 8)).rejects.toThrow('ARTIFACT_TOO_LARGE');
      await new Promise((resolve) => setTimeout(resolve, 2_100));
      expect((await fetch(accessUrl)).status).toBe(403);
      await storage.deleteObject(objectKey);
      const afterDeletion = await fetch(await storage.signedGetUrl(objectKey, 30));
      expect(afterDeletion.status).toBe(404);
    } finally {
      await storage.deleteObject(objectKey);
    }
  }, 15_000);
});
