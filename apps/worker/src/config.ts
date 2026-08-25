import { z } from 'zod';

const workerEnvironmentSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    DATABASE_URL: z.string().min(1),
    REDIS_URL: z
      .url()
      .refine((value) => value.startsWith('redis://') || value.startsWith('rediss://'), {
        message: 'REDIS_URL must use redis:// or rediss://',
      }),
    WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(10).default(2),
    ORCHESTRATION_LEASE_MS: z.coerce.number().int().min(30_000).max(300_000).default(60_000),
    WORKER_SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().min(5_000).max(120_000).default(60_000),
    WORKER_READINESS_FILE: z.string().min(1).default('/tmp/accesspulse-worker-ready'),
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
  })
  .superRefine((environment, context) => {
    if (environment.NODE_ENV !== 'production') return;
    if (environment.S3_ACCESS_KEY_ID === 'accesspulse_minio_local') {
      context.addIssue({
        code: 'custom',
        path: ['S3_ACCESS_KEY_ID'],
        message: 'must not use the local default',
      });
    }
    if (environment.S3_SECRET_ACCESS_KEY === 'accesspulse_minio_local_only') {
      context.addIssue({
        code: 'custom',
        path: ['S3_SECRET_ACCESS_KEY'],
        message: 'must not use the local default',
      });
    }
  });

export type WorkerEnvironment = z.infer<typeof workerEnvironmentSchema>;

export function parseWorkerEnvironment(environment: NodeJS.ProcessEnv): WorkerEnvironment {
  return workerEnvironmentSchema.parse(environment);
}
