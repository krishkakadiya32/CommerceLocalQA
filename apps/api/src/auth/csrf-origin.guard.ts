import { Inject, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

import { AppException } from '../common/app.exception.js';
import { APP_ENVIRONMENT, type AppEnvironment } from '../config.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

@Injectable()
export class CsrfOriginGuard implements CanActivate {
  constructor(@Inject(APP_ENVIRONMENT) private readonly environment: AppEnvironment) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    if (SAFE_METHODS.has(request.method)) return true;
    const origin = request.headers.origin;
    if (origin !== this.environment.WEB_ORIGIN) {
      throw new AppException(403, {
        code: 'CSRF_ORIGIN_REJECTED',
        title: 'Request origin rejected',
        detail: 'The request origin is not allowed.',
      });
    }
    return true;
  }
}
