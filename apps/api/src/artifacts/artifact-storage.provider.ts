import { S3ArtifactStorage, type ArtifactStorage } from '@accesspulse/storage';

import type { AppEnvironment } from '../config.js';

export const ARTIFACT_STORAGE = Symbol('ARTIFACT_STORAGE');

export function createArtifactStorage(environment: AppEnvironment): ArtifactStorage {
  return new S3ArtifactStorage({
    endpoint: environment.S3_ENDPOINT,
    region: environment.S3_REGION,
    bucket: environment.S3_BUCKET,
    accessKeyId: environment.S3_ACCESS_KEY_ID,
    secretAccessKey: environment.S3_SECRET_ACCESS_KEY,
    forcePathStyle: environment.S3_FORCE_PATH_STYLE,
  });
}
