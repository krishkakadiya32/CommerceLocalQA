import type { DatabaseClient } from '@accesspulse/db';
import { resolveEffectivePlan } from '@accesspulse/shared';

import type { ArtifactEntitlementResolver, ArtifactLimits } from './artifact-writer.js';

export class DatabaseArtifactEntitlementResolver implements ArtifactEntitlementResolver {
  constructor(
    private readonly database: DatabaseClient,
    private readonly deploymentCeilings: ArtifactLimits,
  ) {}

  async forOrganization(organizationId: string): Promise<ArtifactLimits> {
    const subscription = await this.database.subscription.findUnique({
      where: { organizationId },
      select: { planKey: true, status: true },
    });
    const plan = resolveEffectivePlan(subscription?.planKey, subscription?.status);
    return {
      maximumBytes: Math.min(
        plan.entitlements.artifactMaximumBytes,
        this.deploymentCeilings.maximumBytes,
      ),
      organizationQuotaBytes: Math.min(
        plan.entitlements.artifactOrganizationQuotaBytes,
        this.deploymentCeilings.organizationQuotaBytes,
      ),
      retentionDays: Math.min(
        plan.entitlements.artifactRetentionDays,
        this.deploymentCeilings.retentionDays,
      ),
    };
  }
}
