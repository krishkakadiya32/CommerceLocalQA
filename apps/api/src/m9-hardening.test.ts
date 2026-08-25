import 'reflect-metadata';

import { Controller, Get, type ExecutionContext, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { configureApplication } from './application.js';
import { DistributedRateLimitGuard } from './common/distributed-rate-limit.guard.js';
import type { RedisService } from './common/redis.service.js';
import { appEnvironmentSchema } from './config.js';

@Controller()
class FixtureController {
  @Get('fixture')
  get() {
    return { ok: true };
  }
}

describe('M9 production configuration', () => {
  it('rejects local defaults and insecure origins in production without exposing secret values', () => {
    const result = appEnvironmentSchema.safeParse({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://example.invalid/accesspulse',
      WEB_ORIGIN: 'http://localhost:3000',
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const message = result.error.message;
      expect(message).toContain('SESSION_SECRET');
      expect(message).toContain('WEB_ORIGIN');
      expect(message).not.toContain('development-only-rate-limit-key');
    }
  });
});

describe('M9 HTTP boundary', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const module = await Test.createTestingModule({ controllers: [FixtureController] }).compile();
    app = module.createNestApplication();
    configureApplication(
      app,
      appEnvironmentSchema.parse({
        NODE_ENV: 'test',
        DATABASE_URL: 'postgresql://example.invalid/accesspulse',
        WEB_ORIGIN: 'https://app.example.test',
      }),
    );
    await app.init();
  });

  afterAll(() => app.close());

  it('allows only the configured credentialed CORS origin and emits hardened headers', async () => {
    const trusted = await request(app.getHttpServer())
      .get('/fixture')
      .set('Origin', 'https://app.example.test')
      .expect(200);
    expect(trusted.headers['access-control-allow-origin']).toBe('https://app.example.test');
    expect(trusted.headers['access-control-allow-credentials']).toBe('true');
    expect(trusted.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(trusted.headers['permissions-policy']).toContain('camera=()');
    expect(trusted.headers['cache-control']).toBe('no-store');
    expect(trusted.headers['x-powered-by']).toBeUndefined();

    const foreign = await request(app.getHttpServer())
      .get('/fixture')
      .set('Origin', 'https://foreign.example.test')
      .expect(200);
    expect(foreign.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('M9 distributed limiter', () => {
  it('uses shared Redis state and returns a structured 429 after the ceiling', async () => {
    let count = 0;
    const redis = {
      ensureConnected: vi.fn().mockResolvedValue(undefined),
      client: {
        eval: vi.fn().mockImplementation(() => Promise.resolve([++count, 60_000])),
      },
    } as unknown as RedisService;
    const reflector = {
      getAllAndOverride: vi.fn().mockReturnValue({ limit: 1, windowMs: 60_000, scope: 'ip' }),
    } as unknown as Reflector;
    const environment = appEnvironmentSchema.parse({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://example.invalid/accesspulse',
      RATE_LIMIT_ENABLED: 'true',
      SESSION_SECRET: 'unit-test-secret-that-is-at-least-32-characters',
    });
    const guard = new DistributedRateLimitGuard(reflector, redis, environment);
    const requestFixture = {
      ip: '203.0.113.5',
      socket: { remoteAddress: '203.0.113.5' },
      correlationId: 'correlation-test',
    };
    const context = {
      getHandler: () => function fixtureHandler() {},
      getClass: () => FixtureController,
      switchToHttp: () => ({ getRequest: () => requestFixture }),
    } as unknown as ExecutionContext;

    await expect(guard.canActivate(context)).resolves.toBe(true);
    await expect(guard.canActivate(context)).rejects.toMatchObject({
      status: 429,
    });
    const key = (redis.client.eval as ReturnType<typeof vi.fn>).mock.calls[0]?.[3];
    expect(key).not.toContain('203.0.113.5');
  });
});
