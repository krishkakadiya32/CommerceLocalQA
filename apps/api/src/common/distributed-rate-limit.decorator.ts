import { SetMetadata } from '@nestjs/common';

export const DISTRIBUTED_RATE_LIMIT = 'accesspulse:distributed-rate-limit';

export interface DistributedRateLimitPolicy {
  limit: number;
  windowMs: number;
  scope: 'ip' | 'actor' | 'tenant';
}

export const DistributedRateLimit = (policy: DistributedRateLimitPolicy) =>
  SetMetadata(DISTRIBUTED_RATE_LIMIT, policy);
