import type { NextFunction, Request, Response } from 'express';
import type { PermissionKey } from '../../shared/permissions.ts';
import type { RoleKey, SchoolMembershipDto } from '../../shared/types.ts';
import type { AuthService, ResolvedSessionContext } from '../modules/auth/service.ts';
import { extractBearerToken } from '../modules/auth/tokens.ts';
import { hasPermission } from '../modules/rbac/index.ts';
import { HttpError } from './errorHandler.ts';

export interface AuthenticatedContext {
  userId: string;
  email: string;
  fullName: string;
  sessionId: string;
  rawToken: string;
  activeMembership: SchoolMembershipDto | null;
  memberships: SchoolMembershipDto[];
  permissions: string[];
  resolved: ResolvedSessionContext;
}

export interface RequestWithAuth extends Request {
  auth?: AuthenticatedContext;
  tenantContext?: {
    schoolId: string;
    membershipId: string;
    roles: RoleKey[];
  };
}

/**
 * Verifies Authorization: Bearer <token> against the AuthService.
 * Fails closed with 401 when missing/invalid/expired/revoked.
 */
export function createRequireAuth(authService: AuthService) {
  return async (req: RequestWithAuth, _res: Response, next: NextFunction) => {
    try {
      const rawToken = extractBearerToken(req.header('authorization'));
      if (!rawToken) {
        next(
          new HttpError(
            401,
            'AUTHENTICATION_REQUIRED',
            'Sign in to access this endpoint.',
          ),
        );
        return;
      }

      const resolved = await authService.resolveSession(rawToken);
      if (!resolved) {
        next(
          new HttpError(
            401,
            'INVALID_SESSION',
            'Your session is invalid or has expired. Please sign in again.',
          ),
        );
        return;
      }

      req.auth = {
        userId: resolved.user.id,
        email: resolved.user.email,
        fullName: resolved.user.fullName,
        sessionId: resolved.sessionId,
        rawToken,
        activeMembership: resolved.activeMembership,
        memberships: resolved.memberships,
        permissions: resolved.permissions,
        resolved,
      };
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireAuth(req: RequestWithAuth, _res: Response, next: NextFunction) {
  if (!req.auth || !req.auth.userId) {
    next(
      new HttpError(
        401,
        'AUTHENTICATION_REQUIRED',
        'Authentication is required to access this endpoint.',
      ),
    );
    return;
  }
  next();
}

export function requireRoles(allowedRoles: readonly RoleKey[]) {
  return (req: RequestWithAuth, _res: Response, next: NextFunction) => {
    const membership = req.auth?.activeMembership ?? null;
    if (!membership || membership.status !== 'active') {
      next(
        new HttpError(
          403,
          'FORBIDDEN_ROLE',
          'An active membership is required for this action.',
        ),
      );
      return;
    }
    const hasRole = allowedRoles.some((role) => membership.roleKeys.includes(role));
    if (!hasRole) {
      next(
        new HttpError(
          403,
          'FORBIDDEN_ROLE',
          'You do not have permission to perform this action.',
        ),
      );
      return;
    }
    next();
  };
}

export function requirePermission(permission: PermissionKey) {
  return (req: RequestWithAuth, _res: Response, next: NextFunction) => {
    const membership = req.auth?.activeMembership ?? null;
    if (!hasPermission(membership, permission)) {
      next(
        new HttpError(
          403,
          'FORBIDDEN_PERMISSION',
          'Your active role does not include permission for this action.',
        ),
      );
      return;
    }
    next();
  };
}
