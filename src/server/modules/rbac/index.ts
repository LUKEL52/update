import { getPermissionsForRoles, rolesHavePermission, type PermissionKey } from '../../../shared/permissions.ts';
import type { RoleKey, SchoolMembershipDto } from '../../../shared/types.ts';

/**
 * Role-based access control (RBAC) helpers backed by the shared permission matrix.
 */

export function hasRoleInMembership(
  membership: SchoolMembershipDto | null,
  roleKey: RoleKey,
): boolean {
  if (!membership || membership.status !== 'active') {
    return false;
  }
  return membership.roleKeys.includes(roleKey);
}

export function canAccessPortal(
  membership: SchoolMembershipDto | null,
  allowedRoles: readonly RoleKey[],
): boolean {
  if (!membership || membership.status !== 'active') {
    return false;
  }
  return allowedRoles.some((role) => membership.roleKeys.includes(role));
}

export function hasPermission(
  membership: SchoolMembershipDto | null,
  permission: PermissionKey,
): boolean {
  if (!membership || membership.status !== 'active') {
    return false;
  }
  return rolesHavePermission(membership.roleKeys, permission);
}

export function getMembershipPermissions(
  membership: SchoolMembershipDto | null,
): PermissionKey[] {
  if (!membership || membership.status !== 'active') {
    return [];
  }
  return getPermissionsForRoles(membership.roleKeys);
}
