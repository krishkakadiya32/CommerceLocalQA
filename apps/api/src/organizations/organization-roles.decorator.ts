import type { MembershipRole } from '@accesspulse/shared';
import { SetMetadata } from '@nestjs/common';

export const REQUIRED_ORGANIZATION_ROLES = 'accesspulse:requiredOrganizationRoles';

export const RequireOrganizationRoles = (...roles: MembershipRole[]) =>
  SetMetadata(REQUIRED_ORGANIZATION_ROLES, roles);
