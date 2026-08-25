import 'reflect-metadata';
import 'dotenv/config';

import { NestFactory } from '@nestjs/core';

import { AppModule } from './app.module.js';
import { configureApplication } from './application.js';
import { appEnvironmentSchema } from './config.js';

async function bootstrap(): Promise<void> {
  const environment = appEnvironmentSchema.parse(process.env);
  const app = await NestFactory.create(AppModule, { rawBody: true });
  configureApplication(app, environment);
  await app.listen(environment.API_PORT, '0.0.0.0');
}

void bootstrap();
