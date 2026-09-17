import { describe, expect, it } from 'vitest';

import {
  STORAGE_FAILURE_CODES,
  createOpaqueObjectKey,
  isNotFoundS3Error,
  normalizeObjectKey,
  sha256Hex,
  validatePngScreenshot,
} from './index.js';

const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);

describe('artifact storage policy', () => {
  it('creates random opaque keys without tenant or URL material', () => {
    const first = createOpaqueObjectKey();
    const second = createOpaqueObjectKey();
    expect(first).toMatch(/^artifacts\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/);
    expect(second).not.toBe(first);
    expect(first).not.toContain('example');
  });

  it('normalizes object keys by stripping leading slashes and whitespace', () => {
    expect(normalizeObjectKey('artifacts/123/456')).toBe('artifacts/123/456');
    expect(normalizeObjectKey('/artifacts/123/456')).toBe('artifacts/123/456');
    expect(normalizeObjectKey('///artifacts/123/456')).toBe('artifacts/123/456');
    expect(normalizeObjectKey('  artifacts/123/456  ')).toBe('artifacts/123/456');
    expect(normalizeObjectKey(' /artifacts/123/456 ')).toBe('artifacts/123/456');

    // Invariant: upload key === persisted key === retrieval key
    const generatedKey = createOpaqueObjectKey();
    const uploadKey = normalizeObjectKey(generatedKey);
    const persistedKey = uploadKey;
    const retrievalKey = normalizeObjectKey(persistedKey);
    expect(uploadKey).toBe(persistedKey);
    expect(persistedKey).toBe(retrievalKey);
    expect(retrievalKey).not.toMatch(/^\/+/);
  });

  it('identifies S3 not found and no such key errors correctly', () => {
    expect(isNotFoundS3Error({ name: 'NotFound' })).toBe(true);
    expect(isNotFoundS3Error({ name: 'NoSuchKey' })).toBe(true);
    expect(isNotFoundS3Error({ $metadata: { httpStatusCode: 404 } })).toBe(true);
    expect(isNotFoundS3Error({ statusCode: 404 })).toBe(true);
    expect(isNotFoundS3Error({ message: 'The specified key does not exist.' })).toBe(true);
    expect(isNotFoundS3Error({ message: 'NoSuchKey' })).toBe(true);

    expect(isNotFoundS3Error(null)).toBe(false);
    expect(isNotFoundS3Error(undefined)).toBe(false);
    expect(isNotFoundS3Error({ name: 'AccessDenied' })).toBe(false);
    expect(isNotFoundS3Error({ $metadata: { httpStatusCode: 500 } })).toBe(false);
    expect(isNotFoundS3Error(new Error('Connection timeout'))).toBe(false);
  });

  it('accepts bounded PNG bytes and stores a deterministic SHA-256 value', () => {
    expect(() => validatePngScreenshot(png, 100)).not.toThrow();
    expect(sha256Hex(png)).toMatch(/^[a-f0-9]{64}$/);
    expect(sha256Hex(png)).toBe(sha256Hex(png));
  });

  it('rejects unsupported or oversized bytes', () => {
    expect(() => validatePngScreenshot(Uint8Array.from([1, 2, 3]), 100)).toThrow(
      STORAGE_FAILURE_CODES.invalidType,
    );
    expect(() => validatePngScreenshot(png, 8)).toThrow(STORAGE_FAILURE_CODES.tooLarge);
  });
});
