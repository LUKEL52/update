import type { NextFunction, Response } from 'express';
import { isValidUuid } from '../../shared/validation.ts';
import { HttpError } from './errorHandler.ts';
import type { RequestWithAuth } from './requireAuth.ts';

/**
 * Server-authoritative tenant context resolution.
 *
 * Security rule:
 *   Never trust a school_id sent via query string, header, or request body
 *   unless it matches an ACTIVE, verified membership belonging to the caller.
 *
 * In Phase 2, all tenant-scoped Prisma queries execute inside withTenantTransaction()
 * using this verified schoolId, backed by MySQL InnoDB composite foreign keys
 * (because MySQL does not provide native Row-Level Security).
 */
export function resolveTenantContext(
  req: RequestWithAuth,
  _res: Response,
  next: NextFunction,
) {
  const membership = req.auth?.activeMembership;

  if (!membership || membership.status !== 'active' || membership.scope !== 'school') {
    next(
      new HttpError(
        403,
        'TENANT_MEMBERSHIP_REQUIRED',
        'An active school membership is required for this resource.',
      ),
    );
    return;
  }

  if (!membership.schoolId || !isValidUuid(membership.schoolId)) {
    next(
      new HttpError(
        403,
        'INVALID_TENANT_CONTEXT',
        'Verified tenant context is missing or invalid.',
      ),
    );
    return;
  }

  // Reject attempts by the browser to spoof or override another school via header or query string.
  const requestedSchoolHeader = req.header('x-school-id');
  if (requestedSchoolHeader && requestedSchoolHeader !== membership.schoolId) {
    next(
      new HttpError(
        403,
        'TENANT_MISMATCH',
        'Requested school context does not match your verified membership.',
      ),
    );
    return;
  }

  const querySchoolId =
    typeof req.query?.school_id === 'string'
      ? req.query.school_id
      : typeof req.query?.schoolId === 'string'
        ? req.query.schoolId
        : null;
  if (querySchoolId && querySchoolId !== membership.schoolId) {
    next(
      new HttpError(
        403,
        'TENANT_MISMATCH',
        'Requested school identifier does not match your verified membership.',
      ),
    );
    return;
  }

  const paramSchoolId =
    typeof req.params?.schoolId === 'string' ? req.params.schoolId : null;
  if (paramSchoolId && paramSchoolId !== membership.schoolId) {
    next(
      new HttpError(
        403,
        'TENANT_MISMATCH',
        'Requested school route parameter does not match your verified membership.',
      ),
    );
    return;
  }

  if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
    const bodyObj = req.body as Record<string, unknown>;
    const bodySchoolId =
      typeof bodyObj.school_id === 'string'
        ? bodyObj.school_id
        : typeof bodyObj.schoolId === 'string'
          ? bodyObj.schoolId
          : null;
    if (bodySchoolId && bodySchoolId !== membership.schoolId) {
      next(
        new HttpError(
          403,
          'TENANT_MISMATCH',
          'Requested school identifier in request body does not match your verified membership.',
        ),
      );
      return;
    }
  }

  req.tenantContext = {
    schoolId: membership.schoolId,
    membershipId: membership.id,
    roles: membership.roleKeys,
  };

  next();
}
