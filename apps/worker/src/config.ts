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
});

export type WorkerEnvironment = z.infer<typeof workerEnvironmentSchema>;

export function parseWorkerEnvironment(environment: NodeJS.ProcessEnv): WorkerEnvironment {
  return workerEnvironmentSchema.parse(environment);
}
