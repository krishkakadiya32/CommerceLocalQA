import {
  signInSchema,
  signUpSchema,
  switchOrganizationSchema,
  type SignInInput,
  type SignUpInput,
  type SwitchOrganizationInput,
} from '@accesspulse/shared';
import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import type { Response } from 'express';

import { Public } from '../common/public.decorator.js';
import { DistributedRateLimit } from '../common/distributed-rate-limit.decorator.js';
import { requireAuthContext, type AccessPulseRequest } from '../common/request-context.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { AuthService } from './auth.service.js';
import { SessionService } from './session.service.js';
import { AllowUnverified } from './allow-unverified.decorator.js';

@Controller('v1/auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly sessions: SessionService,
  ) {}

  @Public()
  @DistributedRateLimit({ limit: 10, windowMs: 60_000, scope: 'ip' })
  @Post('signup')
  async signUp(
    @Body(new ZodValidationPipe(signUpSchema)) input: SignUpInput,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.authService.signUp(input);
    this.sessions.setCookie(response, result.token);
    return { user: result.user };
  }

  @Public()
  @DistributedRateLimit({ limit: 20, windowMs: 60_000, scope: 'ip' })
  @Post('login')
  @HttpCode(200)
  async signIn(
    @Body(new ZodValidationPipe(signInSchema)) input: SignInInput,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.authService.signIn(input);
    this.sessions.setCookie(response, result.token);
    return { user: result.user };
  }

  @Post('logout')
  @AllowUnverified()
  @HttpCode(204)
  async logout(
    @Req() request: AccessPulseRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.authService.logout(
      requireAuthContext(request),
      request.correlationId ?? 'unavailable',
    );
    this.sessions.clearCookie(response);
  }

  @Get('session')
  @AllowUnverified()
  getSession(@Req() request: AccessPulseRequest) {
    return this.authService.getSession(requireAuthContext(request));
  }

  @Post('active-organization')
  @HttpCode(204)
  async switchOrganization(
    @Req() request: AccessPulseRequest,
    @Body(new ZodValidationPipe(switchOrganizationSchema)) input: SwitchOrganizationInput,
  ): Promise<void> {
    await this.authService.switchOrganization(
      requireAuthContext(request),
      input.organizationId,
      request.correlationId ?? 'unavailable',
    );
  }
}
