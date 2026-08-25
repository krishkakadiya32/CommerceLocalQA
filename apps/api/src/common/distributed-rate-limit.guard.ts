import { createHmac } from 'node:crypto';

import {
  Inject,
  Injectable,
  Logger,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { APP_ENVIRONMENT, type AppEnvironment } from '../config.js';
import { AppException } from './app.exception.js';
import {
  DISTRIBUTED_RATE_LIMIT,
  type DistributedRateLimitPolicy,
} from './distributed-rate-limit.decorator.js';
import { RedisService } from './redis.service.js';
import type { AccessPulseRequest } from './request-context.js';

const FIXED_WINDOW_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
return {count, redis.call('PTTL', KEYS[1])}
`;

@Injectable()
export class DistributedRateLimitGuard implements CanActivate {
  private readonly logger = new Logger(DistributedRateLimitGuard.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly redis: RedisService,
    @Inject(APP_ENVIRONMENT) private readonly environment: AppEnvironment,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const policy = this.reflector.getAllAndOverride<DistributedRateLimitPolicy>(
      DISTRIBUTED_RATE_LIMIT,
      [context.getHandler(), context.getClass()],
    );
    if (!policy || !this.environment.RATE_LIMIT_ENABLED) return true;

    const request = context.switchToHttp().getRequest<AccessPulseRequest>();
    const identity = this.resolveIdentity(request, policy.scope);
    const digest = createHmac('sha256', this.environment.SESSION_SECRET)
      .update(identity)
      .digest('hex');
    const route = `${context.getClass().name}:${context.getHandler().name}`;
    const key = `${this.environment.RATE_LIMIT_PREFIX}:${route}:${digest}`;

    try {
      await this.redis.ensureConnected();
      const result = (await this.redis.client.eval(
        FIXED_WINDOW_SCRIPT,
        1,
        key,
        String(policy.windowMs),
      )) as [number, number];
      if (Number(result[0]) > policy.limit) {
        this.logger.warn({
          event: 'rate_limit_exceeded',
          route,
          correlationId: request.correlationId,
        });
        throw new AppException(429, {
          code: 'RATE_LIMITED',
          title: 'Too many requests',
          detail: 'Too many requests were received. Try again later.',
          details: { retryAfterSeconds: Math.max(1, Math.ceil(Number(result[1]) / 1_000)) },
        });
      }
      return true;
    } catch (error) {
      if (error instanceof AppException) throw error;
      this.logger.error({
        event: 'rate_limit_dependency_unavailable',
        route,
        correlationId: request.correlationId,
      });
      throw new AppException(503, {
        code: 'RATE_LIMIT_UNAVAILABLE',
        title: 'Service temporarily unavailable',
        detail: 'This operation cannot be safely accepted right now.',
      });
    }
  }

  private resolveIdentity(
    request: AccessPulseRequest,
    scope: DistributedRateLimitPolicy['scope'],
  ): string {
    if (scope === 'tenant' && request.tenant) return `tenant:${request.tenant.organizationId}`;
    if ((scope === 'actor' || scope === 'tenant') && request.auth) {
      return `actor:${request.auth.userId}`;
    }
    return `ip:${request.ip || request.socket.remoteAddress || 'unknown'}`;
  }
}
