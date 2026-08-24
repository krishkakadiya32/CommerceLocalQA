import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import type { NextFunction, Response } from 'express';

import type { AccessPulseRequest } from './common/request-context.js';
import type { AppEnvironment } from './config.js';

export function configureApplication(app: INestApplication, environment: AppEnvironment): void {
  app.enableCors({
    origin: environment.WEB_ORIGIN,
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Idempotency-Key'],
  });
  app.use((request: AccessPulseRequest, response: Response, next: NextFunction) => {
    const correlationId = randomUUID();
    request.correlationId = correlationId;
    response.setHeader('X-Correlation-Id', correlationId);
    response.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('X-Frame-Options', 'DENY');
    next();
  });
  app.enableShutdownHooks();
}
