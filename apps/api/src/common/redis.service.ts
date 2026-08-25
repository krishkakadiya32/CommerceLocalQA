import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { Redis } from 'ioredis';

import { APP_ENVIRONMENT, type AppEnvironment } from '../config.js';

@Injectable()
export class RedisService implements OnModuleDestroy {
  readonly client: Redis;

  constructor(@Inject(APP_ENVIRONMENT) environment: AppEnvironment) {
    this.client = new Redis(environment.REDIS_URL, {
      enableOfflineQueue: false,
      lazyConnect: true,
      maxRetriesPerRequest: 1,
    });
    this.client.on('error', () => undefined);
  }

  async ensureConnected(): Promise<void> {
    if (this.client.status === 'wait') await this.client.connect();
  }

  async ping(): Promise<void> {
    await this.ensureConnected();
    await this.client.ping();
  }

  onModuleDestroy(): Promise<void> {
    if (this.client.status !== 'end') this.client.disconnect(false);
    return Promise.resolve();
  }
}
