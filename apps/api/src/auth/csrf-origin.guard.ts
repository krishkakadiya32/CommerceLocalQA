import { Inject, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';

import { AppException } from '../common/app.exception.js';
import { APP_ENVIRONMENT, type AppEnvironment } from '../config.js';
import { IS_EXTERNAL_WEBHOOK } from '../common/external-webhook.decorator.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

@Injectable()
export class CsrfOriginGuard implements CanActivate {
  constructor(
    @Inject(APP_ENVIRONMENT) private readonly environment: AppEnvironment,
    private readonly reflector: Reflector,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    if (SAFE_METHODS.has(request.method)) return true;
    const externalWebhook = this.reflector.getAllAndOverride<boolean>(IS_EXTERNAL_WEBHOOK, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (externalWebhook) return true;
    const origin = request.headers.origin;
    if (typeof origin !== 'string' || origin !== this.environment.WEB_ORIGIN) {
      throw new AppException(403, {
        code: 'CSRF_ORIGIN_REJECTED',
        title: 'Request origin rejected',
        detail: 'The request origin is not allowed.',
      });
    }
    return true;
  }
}
