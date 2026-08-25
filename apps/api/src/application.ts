import { randomUUID } from 'node:crypto';
import { Logger, type INestApplication } from '@nestjs/common';
import type { NextFunction, Response } from 'express';

import type { AccessPulseRequest } from './common/request-context.js';
import type { AppEnvironment } from './config.js';

export function configureApplication(app: INestApplication, environment: AppEnvironment): void {
  const requestLogger = new Logger('HttpRequest');
  const express = app.getHttpAdapter().getInstance() as {
    disable(name: string): void;
    set(name: string, value: number): void;
  };
  express.disable('x-powered-by');
  if (environment.TRUST_PROXY_HOPS > 0) express.set('trust proxy', environment.TRUST_PROXY_HOPS);
  app.enableCors({
    origin: (
      origin: string | undefined,
      callback: (error: Error | null, allow?: boolean) => void,
    ) => callback(null, !origin || origin === environment.WEB_ORIGIN),
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Idempotency-Key'],
  });
  app.use((request: AccessPulseRequest, response: Response, next: NextFunction) => {
    const correlationId = randomUUID();
    const startedAt = performance.now();
    request.correlationId = correlationId;
    response.setHeader('X-Correlation-Id', correlationId);
    response.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    );
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(), payment=()',
    );
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('X-Frame-Options', 'DENY');
    if (environment.NODE_ENV === 'production') {
      response.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    response.once('finish', () => {
      requestLogger.log({
        event: 'http_request',
        correlationId,
        method: request.method,
        path: request.path,
        status: response.statusCode,
        durationMs: Math.round(performance.now() - startedAt),
        organizationId: request.tenant?.organizationId,
      });
    });
    next();
  });
  app.enableShutdownHooks();
}
