import { createDatabaseClient, type DatabaseClient } from '@accesspulse/db';
import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';

import { APP_ENVIRONMENT, type AppEnvironment } from '../config.js';

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  readonly client: DatabaseClient;

  constructor(@Inject(APP_ENVIRONMENT) environment: AppEnvironment) {
    this.client = createDatabaseClient(environment.DATABASE_URL);
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.$disconnect();
  }
}
