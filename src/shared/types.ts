/**
 * Shared domain types for EDUVO (Phase 2: Auth, Tenancy, Schools, RBAC, Audit).
 * Shared between React frontend and Express backend without importing server-only code.
 */

export type PortalId = 'super-admin' | 'school-admin' | 'teacher' | 'parent';

export type RoleKey =
  | 'platform_super_admin'
  | 'proprietor'
  | 'headteacher'
  | 'accountant'
  | 'secretary'
  | 'academic_officer'
  | 'teacher'
  | 'parent_guardian';

export type MembershipScope = 'platform' | 'school';
export type MembershipStatus = 'invited' | 'active' | 'revoked';
export type SchoolStatus = 'pending_activation' | 'active' | 'suspended';

export type ModuleStatus = 'foundation_ready' | 'implemented' | 'planned';

export interface PortalDefinition {
  id: PortalId;
  name: string;
  shortName: string;
  audience: string;
  description: string;
  routeHash: string;
  defaultRoleKeys: RoleKey[];
}

export interface DomainModuleSpec {
  id: string;
  order: number;
  name: string;
  category: 'Core Platform' | 'People' | 'Academics' | 'Finance & Billing' | 'Communications';
  description: string;
  tenantScoped: boolean;
  primaryPortals: PortalId[];
  targetPhase: string;
  status: ModuleStatus;
}

export interface RoleDefinition {
  key: RoleKey;
  label: string;
  scope: MembershipScope;
  primaryPortal: PortalId;
  description: string;
  multiMembershipAllowed: boolean;
}

export interface SchoolRecordDto {
  id: string;
  code: string;
  name: string;
  region: string;
  contactEmail: string | null;
  phone: string | null;
  address: string | null;
  status: SchoolStatus;
  createdAt: string;
  updatedAt: string;
}

export interface UserIdentityDto {
  id: string;
  email: string;
  fullName: string;
  isPlatformActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SchoolMembershipDto {
  id: string;
  userId: string;
  schoolId: string | null;
  schoolName?: string | null;
  schoolCode?: string | null;
  scope: MembershipScope;
  roleKeys: RoleKey[];
  status: MembershipStatus;
  createdAt: string;
  updatedAt: string;
}

export interface SchoolMembershipWithUserDto extends SchoolMembershipDto {
  userEmail: string;
  userFullName: string;
}

export interface AuthSessionDto {
  user: UserIdentityDto;
  activeMembership: SchoolMembershipDto | null;
  memberships: SchoolMembershipDto[];
  permissions: string[];
  expiresAt: string;
}

export interface AuthTokenResponse {
  token: string;
  session: AuthSessionDto;
}

export interface BootstrapStatusDto {
  databaseConfigured: boolean;
  bootstrapAvailable: boolean;
  message: string;
}

export interface AuditLogDto {
  id: string;
  actorUserId: string;
  actorEmail?: string | null;
  schoolId: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  metadata: Record<string, string | number | boolean | null> | null;
  requestId: string | null;
  createdAt: string;
}

export interface Phase1ChecklistItem {
  id: string;
  title: string;
  area: string;
  state: 'completed' | 'pending_database_approval';
  notes: string;
}

export interface HealthCheckResponse {
  status: 'ok';
  service: string;
  environment: string;
  phase: 'Phases 2–6 — Complete SaaS Platform';
  database: 'mysql';
  orm: 'prisma';
  databaseConfigured: boolean;
  databaseConnectionStatus: 'unconfigured' | 'not_checked';
  authConfigured: boolean;
  smsConfigured?: boolean;
  storageProvider: string;
  timestamp: string;
}

export interface ApiErrorPayload {
  error: {
    code: string;
    message: string;
    fields?: Record<string, string>;
    requestId?: string;
  };
}
