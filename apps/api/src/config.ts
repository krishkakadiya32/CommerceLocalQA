import { z } from 'zod';

export const appEnvironmentSchema = z.object({
  API_PORT: z.coerce.number().int().min(1).max(65_535).default(4000),
  DATABASE_URL: z.string().min(1),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  REDIS_URL: z
    .url()
    .refine((value) => value.startsWith('redis://') || value.startsWith('rediss://'))
    .default('redis://localhost:6379'),
  SESSION_TTL_HOURS: z.coerce
    .number()
    .int()
    .min(1)
    .max(24 * 30)
    .default(24 * 7),
  WEB_ORIGIN: z.url().default('http://localhost:3000'),
});

export type AppEnvironment = z.infer<typeof appEnvironmentSchema>;

export const APP_ENVIRONMENT = Symbol('APP_ENVIRONMENT');
