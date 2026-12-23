/**
 * School & tenant lifecycle module boundary.
 * Schools are manually created and onboarded by the Platform Super Admin only.
 * No public self-registration endpoint is exposed.
 */

export type SchoolLifecycleStatus = 'pending_activation' | 'active' | 'suspended';

export interface OnboardSchoolCommand {
  name: string;
  code: string;
  region: string;
  contactEmail: string;
  actorPlatformAdminId: string;
}

export const TENANT_ISOLATION_RULES = {
  singleCentralDatabase: 'MySQL',
  tenantColumn: 'school_id',
  enforceRowLevelSecurity: false,
  enforceServerQueryScoping: true,
  compositeForeignKeysRequired: true,
  allowFrontendTenantOverride: false,
} as const;
