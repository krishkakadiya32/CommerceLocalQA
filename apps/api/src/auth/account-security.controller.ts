import {
  changeEmailSchema,
  changePasswordSchema,
  forgotPasswordSchema,
  requestPhoneVerificationSchema,
  resetPasswordSchema,
  updateProfileSchema,
  verifyEmailSchema,
  verifyPhoneSchema,
  type ChangeEmailInput,
  type ChangePasswordInput,
  type ForgotPasswordInput,
  type RequestPhoneVerificationInput,
  type ResetPasswordInput,
  type UpdateProfileInput,
  type VerifyEmailInput,
  type VerifyPhoneInput,
} from '@accesspulse/shared';
import { Body, Controller, Get, HttpCode, Patch, Post, Req } from '@nestjs/common';

import { DistributedRateLimit } from '../common/distributed-rate-limit.decorator.js';
import { Public } from '../common/public.decorator.js';
import { requireAuthContext, type AccessPulseRequest } from '../common/request-context.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { AccountSecurityService } from './account-security.service.js';
import { AllowUnverified } from './allow-unverified.decorator.js';

@Controller('v1/auth')
export class AccountSecurityAuthController {
  constructor(private readonly accounts: AccountSecurityService) {}

  @AllowUnverified()
  @DistributedRateLimit({ limit: 3, windowMs: 15 * 60_000, scope: 'actor' })
  @Post('email/resend')
  resend(@Req() request: AccessPulseRequest) {
    return this.accounts.resendEmail(requireAuthContext(request));
  }

  @Public()
  @DistributedRateLimit({ limit: 20, windowMs: 15 * 60_000, scope: 'ip' })
  @Post('email/verify')
  verifyEmail(@Body(new ZodValidationPipe(verifyEmailSchema)) input: VerifyEmailInput) {
    return this.accounts.verifyEmail(input);
  }

  @Public()
  @DistributedRateLimit({ limit: 5, windowMs: 15 * 60_000, scope: 'ip' })
  @Post('forgot-password')
  @HttpCode(202)
  async forgot(@Body(new ZodValidationPipe(forgotPasswordSchema)) input: ForgotPasswordInput) {
    await this.accounts.forgotPassword(input.email);
    return {
      message: 'If an account exists for that email, password reset instructions have been sent.',
    };
  }

  @Public()
  @DistributedRateLimit({ limit: 10, windowMs: 15 * 60_000, scope: 'ip' })
  @Post('reset-password')
  @HttpCode(204)
  reset(@Body(new ZodValidationPipe(resetPasswordSchema)) input: ResetPasswordInput) {
    return this.accounts.resetPassword(input);
  }
}

@AllowUnverified()
@Controller('v1/profile')
export class ProfileController {
  constructor(private readonly accounts: AccountSecurityService) {}

  @Get()
  get(@Req() request: AccessPulseRequest) {
    return this.accounts.profile(requireAuthContext(request));
  }

  @Patch()
  update(
    @Req() request: AccessPulseRequest,
    @Body(new ZodValidationPipe(updateProfileSchema)) input: UpdateProfileInput,
  ) {
    return this.accounts.updateProfile(requireAuthContext(request), input);
  }

  @DistributedRateLimit({ limit: 3, windowMs: 15 * 60_000, scope: 'actor' })
  @Post('email/change')
  requestEmailChange(
    @Req() request: AccessPulseRequest,
    @Body(new ZodValidationPipe(changeEmailSchema)) input: ChangeEmailInput,
  ) {
    return this.accounts.requestEmailChange(requireAuthContext(request), input);
  }

  @DistributedRateLimit({ limit: 5, windowMs: 15 * 60_000, scope: 'actor' })
  @Post('phone')
  requestPhone(
    @Req() request: AccessPulseRequest,
    @Body(new ZodValidationPipe(requestPhoneVerificationSchema))
    input: RequestPhoneVerificationInput,
  ) {
    return this.accounts.requestPhone(requireAuthContext(request), input);
  }

  @DistributedRateLimit({ limit: 10, windowMs: 15 * 60_000, scope: 'actor' })
  @Post('phone/verify')
  verifyPhone(
    @Req() request: AccessPulseRequest,
    @Body(new ZodValidationPipe(verifyPhoneSchema)) input: VerifyPhoneInput,
  ) {
    return this.accounts.verifyPhone(requireAuthContext(request), input);
  }

  @Post('password')
  @HttpCode(204)
  changePassword(
    @Req() request: AccessPulseRequest,
    @Body(new ZodValidationPipe(changePasswordSchema)) input: ChangePasswordInput,
  ) {
    return this.accounts.changePassword(requireAuthContext(request), input);
  }

  @Get('sessions')
  sessions(@Req() request: AccessPulseRequest) {
    return this.accounts.sessions(requireAuthContext(request));
  }

  @Post('sessions/revoke-others')
  @HttpCode(204)
  revokeOthers(@Req() request: AccessPulseRequest) {
    return this.accounts.revokeOtherSessions(requireAuthContext(request));
  }
}
