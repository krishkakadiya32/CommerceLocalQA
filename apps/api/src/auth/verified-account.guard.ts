import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { AppException } from '../common/app.exception.js';
import { IS_PUBLIC_ROUTE } from '../common/public.decorator.js';
import type { AccessPulseRequest } from '../common/request-context.js';
import { ALLOW_UNVERIFIED } from './allow-unverified.decorator.js';

@Injectable()
export class VerifiedAccountGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_ROUTE, targets)) return true;
    if (this.reflector.getAllAndOverride<boolean>(ALLOW_UNVERIFIED, targets)) return true;
    const auth = context.switchToHttp().getRequest<AccessPulseRequest>().auth;
    if (!auth || auth.emailVerifiedAt || !auth.emailVerificationRequired) return true;
    throw new AppException(403, {
      code: 'EMAIL_VERIFICATION_REQUIRED',
      title: 'Email verification required',
      detail: 'Verify your email address before accessing AccessPulse product features.',
    });
  }
}
