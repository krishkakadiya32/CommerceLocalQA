import type { ArtifactStorage } from '@accesspulse/storage';
import { Controller, Get, Inject } from '@nestjs/common';

import { ARTIFACT_STORAGE } from './artifacts/artifact-storage.provider.js';
import { AppException } from './common/app.exception.js';
import { Public } from './common/public.decorator.js';
import { RedisService } from './common/redis.service.js';
import { DatabaseService } from './database/database.service.js';

@Controller()
export class ReadinessController {
  constructor(
    private readonly database: DatabaseService,
    private readonly redis: RedisService,
    @Inject(ARTIFACT_STORAGE) private readonly storage: ArtifactStorage,
  ) {}

  @Public()
  @Get('health/ready')
  async getReadiness() {
    try {
      await Promise.all([
        this.database.client.$queryRaw`SELECT 1`,
        this.redis.ping(),
        this.storage.healthCheck?.() ?? Promise.resolve(),
      ]);
      return { status: 'ready', time: new Date().toISOString() };
    } catch {
      throw new AppException(503, {
        code: 'DEPENDENCY_UNAVAILABLE',
        title: 'Service not ready',
        detail: 'One or more required dependencies are unavailable.',
      });
    }
  }
}
