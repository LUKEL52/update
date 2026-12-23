import type { RoleKey } from './types.ts';

/**
 * Granular RBAC permission catalog for EDUVO.
 * Detailed Phase 3+ module permissions are declared explicitly here so
 * authorization checks remain server-side and auditable.
 */
export type PermissionKey =
  | 'platform.schools.read'
  | 'platform.schools.manage'
  | 'platform.audit.read'
  | 'platform.subscriptions.manage'
  | 'platform.sms.manage'
  | 'school.settings.read'
  | 'school.settings.write'
  | 'school.memberships.read'
  | 'school.memberships.manage'
  | 'school.audit.read'
  | 'school.students.read'
  | 'school.students.manage'
  | 'school.teachers.read'
  | 'school.teachers.manage'
  | 'school.classes.read'
  | 'school.classes.manage'
  | 'school.exams.score_entry'
  | 'school.exams.approve'
  | 'school.reports.read'
  | 'school.reports.publish'
  | 'school.fees.read'
  | 'school.fees.manage'
  | 'school.subscriptions.read'
  | 'school.notices.read'
  | 'school.notices.publish'
  | 'school.sms.read'
  | 'school.sms.send'
  | 'school.certificates.read'
  | 'school.certificates.manage'
  | 'parent.wards.read'
  | 'parent.reports.read'
  | 'parent.fees.read'
  | 'parent.notices.read'
  | 'parent.certificates.read';

export const ROLE_PERMISSIONS: Record<RoleKey, readonly PermissionKey[]> = {
  platform_super_admin: [
    'platform.schools.read',
    'platform.schools.manage',
    'platform.audit.read',
    'platform.subscriptions.manage',
    'platform.sms.manage',
  ],
  proprietor: [
    'school.settings.read',
    'school.settings.write',
    'school.memberships.read',
    'school.memberships.manage',
    'school.audit.read',
    'school.students.read',
    'school.teachers.read',
    'school.classes.read',
    'school.reports.read',
    'school.fees.read',
    'school.subscriptions.read',
    'school.notices.read',
    'school.notices.publish',
    'school.sms.read',
    'school.sms.send',
    'school.certificates.read',
  ],
  headteacher: [
    'school.settings.read',
    'school.settings.write',
    'school.memberships.read',
    'school.memberships.manage',
    'school.audit.read',
    'school.students.read',
    'school.students.manage',
    'school.teachers.read',
    'school.teachers.manage',
    'school.classes.read',
    'school.classes.manage',
    'school.exams.score_entry',
    'school.exams.approve',
    'school.reports.read',
    'school.reports.publish',
    'school.fees.read',
    'school.subscriptions.read',
    'school.notices.read',
    'school.notices.publish',
    'school.sms.read',
    'school.sms.send',
    'school.certificates.read',
    'school.certificates.manage',
  ],
  accountant: [
    'school.settings.read',
    'school.students.read',
    'school.fees.read',
    'school.fees.manage',
    'school.subscriptions.read',
    'school.notices.read',
    'school.sms.read',
  ],
  secretary: [
    'school.settings.read',
    'school.memberships.read',
    'school.students.read',
    'school.students.manage',
    'school.teachers.read',
    'school.classes.read',
    'school.notices.read',
    'school.notices.publish',
    'school.sms.read',
    'school.sms.send',
    'school.certificates.read',
  ],
  academic_officer: [
    'school.settings.read',
    'school.students.read',
    'school.teachers.read',
    'school.classes.read',
    'school.classes.manage',
    'school.exams.score_entry',
    'school.exams.approve',
    'school.reports.read',
    'school.reports.publish',
    'school.notices.read',
    'school.certificates.read',
    'school.certificates.manage',
  ],
  teacher: [
    'school.students.read',
    'school.classes.read',
    'school.exams.score_entry',
    'school.reports.read',
    'school.notices.read',
    'school.certificates.read',
  ],
  parent_guardian: [
    'parent.wards.read',
    'parent.reports.read',
    'parent.fees.read',
    'parent.notices.read',
    'parent.certificates.read',
  ],
};

export function getPermissionsForRoles(roles: readonly RoleKey[]): PermissionKey[] {
  const unique = new Set<PermissionKey>();
  for (const role of roles) {
    for (const permission of ROLE_PERMISSIONS[role] ?? []) {
      unique.add(permission);
    }
  }
  return Array.from(unique);
}

export function rolesHavePermission(
  roles: readonly RoleKey[],
  permission: PermissionKey,
): boolean {
  return roles.some((role) => (ROLE_PERMISSIONS[role] ?? []).includes(permission));
}
