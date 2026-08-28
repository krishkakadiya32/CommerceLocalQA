import { z } from 'zod';

const booleanString = z.enum(['true', 'false']).transform((value) => value === 'true');

export const appEnvironmentSchema = z
  .object({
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
    SESSION_SECRET: z.string().default('development-only-rate-limit-key'),
    WEB_ORIGIN: z.url().default('http://localhost:3000'),
    API_PUBLIC_ORIGIN: z.url().default('http://localhost:4000'),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(2).default(0),
    RATE_LIMIT_ENABLED: booleanString.default(false),
    RATE_LIMIT_PREFIX: z
      .string()
      .regex(/^[a-z0-9:-]+$/i)
      .default('accesspulse:rate-limit'),
    REQUIRE_WORKER_READINESS: booleanString.default(false),
    S3_ENDPOINT: z.url().optional().default('http://localhost:9000'),
    S3_REGION: z.string().min(1).default('us-east-1'),
    S3_BUCKET: z.string().min(3).max(63).default('accesspulse-local'),
    S3_ACCESS_KEY_ID: z.string().min(1).default('accesspulse_minio_local'),
    S3_SECRET_ACCESS_KEY: z.string().min(1).default('accesspulse_minio_local_only'),
    S3_FORCE_PATH_STYLE: booleanString.default(true),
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
    QUEUE_RECONCILIATION_INTERVAL_MS: z.coerce
      .number()
      .int()
      .min(5_000)
      .max(300_000)
      .default(30_000),
    QUEUE_RECONCILIATION_BATCH_SIZE: z.coerce.number().int().min(1).max(100).default(25),
    AUTH_CHALLENGE_SECRET: z.string().default('development-only-auth-challenge-key'),
    AUTH_REQUIRE_EMAIL_VERIFICATION: booleanString.default(true),
    EMAIL_VERIFICATION_TTL_MINUTES: z.coerce.number().int().min(15).max(1440).default(60),
    PASSWORD_RESET_TTL_MINUTES: z.coerce.number().int().min(15).max(240).default(60),
    PHONE_OTP_TTL_MINUTES: z.coerce.number().int().min(5).max(15).default(10),
    AUTH_RESEND_COOLDOWN_SECONDS: z.coerce.number().int().min(30).max(3600).default(60),
    MESSAGE_DELIVERY_MODE: z.enum(['memory', 'http']).default('memory'),
    EMAIL_DELIVERY_URL: z.string().default(''),
    EMAIL_DELIVERY_TOKEN: z.string().default(''),
    EMAIL_FROM: z.string().default(''),
    SMS_DELIVERY_URL: z.string().default(''),
    SMS_DELIVERY_TOKEN: z.string().default(''),
    SMS_FROM: z.string().default(''),
  })
  .superRefine((environment, context) => {
    if (environment.NODE_ENV === 'production' && environment.MESSAGE_DELIVERY_MODE !== 'http') {
      context.addIssue({
        code: 'custom',
        path: ['MESSAGE_DELIVERY_MODE'],
        message: 'must be http in production',
      });
    }
    if (environment.MESSAGE_DELIVERY_MODE === 'http') {
      for (const [invalid, path, message] of [
        [environment.EMAIL_DELIVERY_URL.length === 0, 'EMAIL_DELIVERY_URL', 'is required'],
        [environment.EMAIL_DELIVERY_TOKEN.length === 0, 'EMAIL_DELIVERY_TOKEN', 'is required'],
        [environment.EMAIL_FROM.length === 0, 'EMAIL_FROM', 'is required'],
        [environment.SMS_DELIVERY_URL.length === 0, 'SMS_DELIVERY_URL', 'is required'],
        [environment.SMS_DELIVERY_TOKEN.length === 0, 'SMS_DELIVERY_TOKEN', 'is required'],
        [environment.SMS_FROM.length === 0, 'SMS_FROM', 'is required'],
      ] as const) {
        if (invalid) context.addIssue({ code: 'custom', path: [path], message });
      }
      for (const [path, value] of [
        ['EMAIL_DELIVERY_URL', environment.EMAIL_DELIVERY_URL],
        ['SMS_DELIVERY_URL', environment.SMS_DELIVERY_URL],
      ] as const) {
        if (value) {
          try {
            if (new URL(value).protocol !== 'https:') {
              context.addIssue({ code: 'custom', path: [path], message: 'must use HTTPS' });
            }
          } catch {
            context.addIssue({ code: 'custom', path: [path], message: 'must be a valid URL' });
          }
        }
      }
    }
    if (environment.NODE_ENV !== 'production') return;
    const insecureValues: Array<[boolean, keyof typeof environment, string]> = [
      [environment.SESSION_SECRET.length < 32, 'SESSION_SECRET', 'must be at least 32 characters'],
      [!environment.RATE_LIMIT_ENABLED, 'RATE_LIMIT_ENABLED', 'must be true'],
      [
        environment.S3_SECRET_ACCESS_KEY === 'accesspulse_minio_local_only',
        'S3_SECRET_ACCESS_KEY',
        'must not use the local default',
      ],
      [
        environment.S3_ACCESS_KEY_ID === 'accesspulse_minio_local',
        'S3_ACCESS_KEY_ID',
        'must not use the local default',
      ],
      [
        environment.S3_BUCKET === 'accesspulse-local',
        'S3_BUCKET',
        'must not use the local default',
      ],
      [
        environment.DATABASE_URL.includes('accesspulse_local_only'),
        'DATABASE_URL',
        'must not use the local password',
      ],
      [
        new URL(environment.REDIS_URL).password.length === 0,
        'REDIS_URL',
        'must include authentication',
      ],
      [environment.STRIPE_SECRET_KEY.length === 0, 'STRIPE_SECRET_KEY', 'is required'],
      [environment.STRIPE_WEBHOOK_SECRET.length === 0, 'STRIPE_WEBHOOK_SECRET', 'is required'],
      [environment.STRIPE_PRICE_STARTER.length === 0, 'STRIPE_PRICE_STARTER', 'is required'],
      [environment.STRIPE_PRICE_GROWTH.length === 0, 'STRIPE_PRICE_GROWTH', 'is required'],
      [environment.STRIPE_PRICE_AGENCY.length === 0, 'STRIPE_PRICE_AGENCY', 'is required'],
      [
        environment.AUTH_CHALLENGE_SECRET.length < 32,
        'AUTH_CHALLENGE_SECRET',
        'must be at least 32 characters',
      ],
      [
        !environment.AUTH_REQUIRE_EMAIL_VERIFICATION,
        'AUTH_REQUIRE_EMAIL_VERIFICATION',
        'must be true',
      ],
    ];
    for (const [invalid, path, message] of insecureValues) {
      if (invalid) context.addIssue({ code: 'custom', path: [path], message });
    }
    if (!/^sk_(test|live)_/.test(environment.STRIPE_SECRET_KEY)) {
      context.addIssue({
        code: 'custom',
        path: ['STRIPE_SECRET_KEY'],
        message: 'has an invalid key mode',
      });
    }
    if (!environment.STRIPE_WEBHOOK_SECRET.startsWith('whsec_')) {
      context.addIssue({
        code: 'custom',
        path: ['STRIPE_WEBHOOK_SECRET'],
        message: 'has an invalid format',
      });
    }
    for (const [path, value] of [
      ['WEB_ORIGIN', environment.WEB_ORIGIN],
      ['API_PUBLIC_ORIGIN', environment.API_PUBLIC_ORIGIN],
      ['STRIPE_CHECKOUT_SUCCESS_URL', environment.STRIPE_CHECKOUT_SUCCESS_URL],
      ['STRIPE_CHECKOUT_CANCEL_URL', environment.STRIPE_CHECKOUT_CANCEL_URL],
      ['STRIPE_CUSTOMER_PORTAL_RETURN_URL', environment.STRIPE_CUSTOMER_PORTAL_RETURN_URL],
    ] as const) {
      if (new URL(value).protocol !== 'https:') {
        context.addIssue({ code: 'custom', path: [path], message: 'must use HTTPS in production' });
      }
    }
  });

export type AppEnvironment = z.infer<typeof appEnvironmentSchema>;

export const APP_ENVIRONMENT = Symbol('APP_ENVIRONMENT');
