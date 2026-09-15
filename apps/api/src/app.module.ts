import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';

import { AuthController } from './auth/auth.controller.js';
import { AuthService } from './auth/auth.service.js';
import { CsrfOriginGuard } from './auth/csrf-origin.guard.js';
import { PasswordHasherService } from './auth/password-hasher.service.js';
import { SessionAuthGuard } from './auth/session-auth.guard.js';
import { SessionService } from './auth/session.service.js';
import { ProblemDetailsFilter } from './common/problem-details.filter.js';
import { APP_ENVIRONMENT, appEnvironmentSchema } from './config.js';
import { DatabaseService } from './database/database.service.js';
import { DashboardsController } from './dashboards/dashboards.controller.js';
import { DashboardsService } from './dashboards/dashboards.service.js';
import { HealthController } from './health.controller.js';
import { IssuesController } from './issues/issues.controller.js';
import { IssuesService } from './issues/issues.service.js';
import { AuthorizationService } from './organizations/authorization.service.js';
import { MembershipsController } from './organizations/memberships.controller.js';
import { ManualChecksController } from './manual-checks/manual-checks.controller.js';
import { ManualChecksService } from './manual-checks/manual-checks.service.js';
import { MembershipsService } from './organizations/memberships.service.js';
import { OrganizationsController } from './organizations/organizations.controller.js';
import { OrganizationsService } from './organizations/organizations.service.js';
import { SitesReadController } from './organizations/sites-read.controller.js';
import { SitesReadService } from './organizations/sites-read.service.js';
import { TenantAuthorizationGuard } from './organizations/tenant-authorization.guard.js';
import { EntitlementsService } from './scans/entitlements.service.js';
import { ScanDestinationService } from './scans/scan-destination.service.js';
import { ScanQueueService } from './scans/scan-queue.service.js';
import { ScanQueueReconciler } from './scans/scan-queue-reconciler.service.js';
import { ScansController } from './scans/scans.controller.js';
import { ScansService } from './scans/scans.service.js';
import { SitesController } from './sites/sites.controller.js';
import { SitesService } from './sites/sites.service.js';
import { VerificationController } from './sites/verification.controller.js';
import { SAFE_PUBLIC_HTTP_CLIENT, VerificationService } from './sites/verification.service.js';
import { SafePublicHttpClient } from '@accesspulse/shared/network-security';
import { ArtifactsController } from './artifacts/artifacts.controller.js';
import { ArtifactsService } from './artifacts/artifacts.service.js';
import { ARTIFACT_STORAGE, createArtifactStorage } from './artifacts/artifact-storage.provider.js';
import { OrganizationErasureController } from './organizations/organization-erasure.controller.js';
import { OrganizationErasureService } from './organizations/organization-erasure.service.js';
import { BillingController } from './billing/billing.controller.js';
import { BillingService } from './billing/billing.service.js';
import { BILLING_PROVIDER } from './billing/billing-provider.js';
import { createStripeBillingProvider } from './billing/stripe-billing.provider.js';
import { DistributedRateLimitGuard } from './common/distributed-rate-limit.guard.js';
import { RedisService } from './common/redis.service.js';
import { ReadinessController } from './readiness.controller.js';
import {
  AccountSecurityAuthController,
  ProfileController,
} from './auth/account-security.controller.js';
import { AccountSecurityService } from './auth/account-security.service.js';
import { VerifiedAccountGuard } from './auth/verified-account.guard.js';
import {
  EMAIL_SENDER,
  SMS_SENDER,
  createEmailSender,
  createSmsSender,
} from './auth/delivery.provider.js';
import { SupportController } from './support/support.controller.js';
import { SupportService } from './support/support.service.js';

@Module({
  imports: [],
  controllers: [
    HealthController,
    ReadinessController,
    AuthController,
    AccountSecurityAuthController,
    ProfileController,
    OrganizationsController,
    MembershipsController,
    SitesReadController,
    SitesController,
    VerificationController,
    ScansController,
    IssuesController,
    DashboardsController,
    ManualChecksController,
    ArtifactsController,
    OrganizationErasureController,
    BillingController,
    SupportController,
  ],
  providers: [
    {
      provide: APP_ENVIRONMENT,
      useFactory: () => appEnvironmentSchema.parse(process.env),
    },
    DatabaseService,
    RedisService,
    PasswordHasherService,
    SessionService,
    AuthService,
    AccountSecurityService,
    AuthorizationService,
    OrganizationsService,
    MembershipsService,
    SitesReadService,
    SitesService,
    VerificationService,
    EntitlementsService,
    ScanDestinationService,
    ScanQueueService,
    ScanQueueReconciler,
    ScansService,
    IssuesService,
    DashboardsService,
    ManualChecksService,
    ArtifactsService,
    OrganizationErasureService,
    BillingService,
    SupportService,
    {
      provide: ARTIFACT_STORAGE,
      inject: [APP_ENVIRONMENT],
      useFactory: createArtifactStorage,
    },
    {
      provide: BILLING_PROVIDER,
      inject: [APP_ENVIRONMENT],
      useFactory: createStripeBillingProvider,
    },
    { provide: EMAIL_SENDER, inject: [APP_ENVIRONMENT], useFactory: createEmailSender },
    { provide: SMS_SENDER, inject: [APP_ENVIRONMENT], useFactory: createSmsSender },
    { provide: SAFE_PUBLIC_HTTP_CLIENT, useFactory: () => new SafePublicHttpClient() },
    { provide: APP_GUARD, useClass: CsrfOriginGuard },
    { provide: APP_GUARD, useClass: SessionAuthGuard },
    { provide: APP_GUARD, useClass: VerifiedAccountGuard },
    { provide: APP_GUARD, useClass: TenantAuthorizationGuard },
    { provide: APP_GUARD, useClass: DistributedRateLimitGuard },
    { provide: APP_FILTER, useClass: ProblemDetailsFilter },
  ],
})
export class AppModule {}
