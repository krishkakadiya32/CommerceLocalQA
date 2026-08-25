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
  S3_ENDPOINT: z.url().optional().default('http://localhost:9000'),
  S3_REGION: z.string().min(1).default('us-east-1'),
  S3_BUCKET: z.string().min(3).max(63).default('accesspulse-local'),
  S3_ACCESS_KEY_ID: z.string().min(1).default('accesspulse_minio_local'),
  S3_SECRET_ACCESS_KEY: z.string().min(1).default('accesspulse_minio_local_only'),
  S3_FORCE_PATH_STYLE: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
  ARTIFACT_SIGNED_URL_TTL_SECONDS: z.coerce.number().int().min(30).max(600).default(300),
  ARTIFACT_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  ARTIFACT_MAX_BYTES: z.coerce.number().int().min(1_024).max(5_000_000).default(1_500_000),
  ARTIFACT_ORG_QUOTA_BYTES: z.coerce
    .number()
    .int()
    .min(1_000_000)
    .max(100_000_000_000)
    .default(10 * 1_024 * 1_024 * 1_024),
  STRIPE_SECRET_KEY: z.string().default(''),
  STRIPE_WEBHOOK_SECRET: z.string().default(''),
  STRIPE_PRICE_STARTER: z.string().default(''),
  STRIPE_PRICE_GROWTH: z.string().default(''),
  STRIPE_PRICE_AGENCY: z.string().default(''),
  STRIPE_CHECKOUT_SUCCESS_URL: z.url().default('http://localhost:3000/?checkout=success'),
  STRIPE_CHECKOUT_CANCEL_URL: z.url().default('http://localhost:3000/?checkout=cancelled'),
  STRIPE_CUSTOMER_PORTAL_RETURN_URL: z.url().default('http://localhost:3000/'),
});

export type AppEnvironment = z.infer<typeof appEnvironmentSchema>;

export const APP_ENVIRONMENT = Symbol('APP_ENVIRONMENT');
