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
  logoObjectKey?: string | null;
  logoUrl?: string | null;
  contactEmail: string | null;
  phone: string | null;
  address: string | null;
  proprietorName?: string | null;
  proprietorPhone?: string | null;
  proprietorEmail?: string | null;
  status: SchoolStatus;
  createdAt: string;
  updatedAt: string;
}

export interface UserIdentityDto {
  id: string;
  email: string;
  fullName: string;
  avatarObjectKey?: string | null;
  avatarUrl?: string | null;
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
  schoolLogoObjectKey?: string | null;
  schoolLogoUrl?: string | null;
  scope: MembershipScope;
  roleKeys: RoleKey[];
  status: MembershipStatus;
  createdAt: string;
  updatedAt: string;
}

export interface SchoolMembershipWithUserDto extends SchoolMembershipDto {
  userEmail: string;
  userFullName: string;
  userAvatarObjectKey?: string | null;
  userAvatarUrl?: string | null;
}

export interface PlatformNotificationDto {
  id: string;
  severity: 'info' | 'warning' | 'danger';
  title: string;
  message: string;
  schoolId?: string;
  schoolName?: string;
  createdAt: string;
}

export interface CommandCentreSchoolRowDto {
  id: string;
  code: string;
  name: string;
  region: string;
  logoObjectKey: string | null;
  logoUrl: string | null;
  proprietorName: string | null;
  proprietorPhone: string | null;
  proprietorEmail: string | null;
  contactEmail: string | null;
  phone: string | null;
  enrolledStudents: number;
  teachersAndStaff: number;
  subscriptionStatus: 'trial' | 'active' | 'past_due' | 'expired' | 'cancelled' | 'none';
  subscriptionPlanName: string | null;
  subscriptionDueDate: string | null;
  subscriptionAmountGhs: number;
  schoolStatus: SchoolStatus;
  createdAt: string;
}

export interface CommandCentreSummaryDto {
  totals: {
    totalSchools: number;
    activeSchools: number;
    pendingSchools: number;
    suspendedSchools: number;
    totalStudents: number;
    totalTeachersAndStaff: number;
    subscriptionRevenueGhs: number;
    outstandingPaymentsGhs: number;
    approachingDueCount: number;
    overdueCount: number;
  };
  schools: CommandCentreSchoolRowDto[];
  notifications: PlatformNotificationDto[];
}

export interface SchoolProfileSubscriptionItemDto {
  id: string;
  planName: string;
  planCode: string;
  billingCycle: 'termly' | 'annual';
  status: 'trial' | 'active' | 'past_due' | 'expired' | 'cancelled';
  startDate: string;
  endDate: string;
  amountGhs: number;
  notes: string | null;
  createdAt: string;
}

export interface SchoolProfileDto {
  school: SchoolRecordDto;
  stats: {
    enrolledStudents: number;
    teachersCount: number;
    staffCount: number;
    totalMembers: number;
  };
  currentSubscription: SchoolProfileSubscriptionItemDto | null;
  subscriptionHistory: SchoolProfileSubscriptionItemDto[];
  sms: {
    creditBalance: number;
    senderId: string | null;
    unitCostGhs: number;
    totalTopUpsGhs: number;
    totalDispatches: number;
    recentDispatchCount: number;
  };
  recentAuditLogs: AuditLogDto[];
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
