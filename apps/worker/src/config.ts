import { z } from 'zod';

const workerEnvironmentSchema = z.object({
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z
    .url()
    .refine((value) => value.startsWith('redis://') || value.startsWith('rediss://'), {
      message: 'REDIS_URL must use redis:// or rediss://',
    }),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(10).default(2),
  ORCHESTRATION_LEASE_MS: z.coerce.number().int().min(30_000).max(300_000).default(60_000),
  S3_ENDPOINT: z.url().optional().default('http://localhost:9000'),
  S3_REGION: z.string().min(1).default('us-east-1'),
  S3_BUCKET: z.string().min(3).max(63).default('accesspulse-local'),
  S3_ACCESS_KEY_ID: z.string().min(1).default('accesspulse_minio_local'),
  S3_SECRET_ACCESS_KEY: z.string().min(1).default('accesspulse_minio_local_only'),
  S3_FORCE_PATH_STYLE: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
  ARTIFACT_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  ARTIFACT_MAX_BYTES: z.coerce.number().int().min(1_024).max(5_000_000).default(1_500_000),
  ARTIFACT_ORG_QUOTA_BYTES: z.coerce
    .number()
    .int()
    .min(1_000_000)
    .max(100_000_000_000)
    .default(10 * 1_024 * 1_024 * 1_024),
});

export type WorkerEnvironment = z.infer<typeof workerEnvironmentSchema>;

export function parseWorkerEnvironment(environment: NodeJS.ProcessEnv): WorkerEnvironment {
  return workerEnvironmentSchema.parse(environment);
}
