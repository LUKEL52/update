import { Router } from 'express';
import {
  isValidMembershipStatus,
  isValidSchoolStatus,
  isValidUuid,
  validateCreateSchoolMembership,
  validateSchoolDraft,
  validateSchoolSettings,
  validateSchoolUpdate,
} from '../../../shared/validation.ts';
import { HttpError } from '../../middleware/errorHandler.ts';
import {
  createRequireAuth,
  requirePermission,
  type RequestWithAuth,
} from '../../middleware/requireAuth.ts';
import { resolveTenantContext } from '../../middleware/tenantContext.ts';
import type { AuthService } from '../auth/service.ts';
import type { SchoolService } from './service.ts';

function readRequestId(res: { locals: Record<string, unknown> }): string | undefined {
  return typeof res.locals.requestId === 'string' ? res.locals.requestId : undefined;
}

/**
 * Platform Super Admin routes (/api/v1/schools/*)
 * Restricted strictly to verified platform_super_admin permissions.
 */
export function createPlatformSchoolsRouter(authService: AuthService, schoolService: SchoolService) {
  const router = Router();
  const requireAuth = createRequireAuth(authService);

  router.use(requireAuth);

  // IMPORTANT: register /command-centre before /:schoolId/* routes
  router.get(
    '/command-centre',
    requirePermission('platform.schools.read'),
    async (_req, res, next) => {
      try {
        const summary = await schoolService.getCommandCentreSummary();
        res.status(200).json({ data: summary });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get('/', requirePermission('platform.schools.read'), async (_req, res, next) => {
    try {
      const schools = await schoolService.listAllSchools();
      res.status(200).json({ data: schools });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', requirePermission('platform.schools.manage'), async (req: RequestWithAuth, res, next) => {
    try {
      const validated = validateSchoolDraft(req.body ?? {}, { requireLogo: true });
      if (!validated.ok || !validated.value) {
        next(new HttpError(400, 'VALIDATION_ERROR', 'Check the school onboarding fields.', validated.errors));
        return;
      }

      const school = await schoolService.onboardSchool(
        validated.value,
        req.auth!.userId,
        readRequestId(res),
      );
      res.status(201).json({ data: school });
    } catch (err) {
      next(err);
    }
  });

  router.get(
    '/:schoolId/profile',
    requirePermission('platform.schools.read'),
    async (req, res, next) => {
      try {
        const { schoolId } = req.params;
        if (!isValidUuid(schoolId)) {
          next(new HttpError(400, 'VALIDATION_ERROR', 'Invalid schoolId parameter.'));
          return;
        }
        const profile = await schoolService.getSchoolProfile(schoolId);
        res.status(200).json({ data: profile });
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/:schoolId',
    requirePermission('platform.schools.manage'),
    async (req: RequestWithAuth, res, next) => {
      try {
        const { schoolId } = req.params;
        if (!isValidUuid(schoolId)) {
          next(new HttpError(400, 'VALIDATION_ERROR', 'Invalid schoolId parameter.'));
          return;
        }
        const validated = validateSchoolUpdate(req.body ?? {});
        if (!validated.ok || !validated.value) {
          next(new HttpError(400, 'VALIDATION_ERROR', 'Check the school details.', validated.errors));
          return;
        }
        const school = await schoolService.updateSchoolDetails(
          schoolId,
          validated.value,
          req.auth!.userId,
          readRequestId(res),
        );
        res.status(200).json({ data: school });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/:schoolId/logo',
    requirePermission('platform.schools.manage'),
    async (req: RequestWithAuth, res, next) => {
      try {
        const { schoolId } = req.params;
        if (!isValidUuid(schoolId)) {
          next(new HttpError(400, 'VALIDATION_ERROR', 'Invalid schoolId parameter.'));
          return;
        }
        const logoDataUrl = (req.body as { logoDataUrl?: unknown } | undefined)?.logoDataUrl;
        const school = await schoolService.updateSchoolLogo(
          schoolId,
          logoDataUrl,
          req.auth!.userId,
          readRequestId(res),
        );
        res.status(200).json({ data: school });
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/:schoolId/logo',
    requirePermission('platform.schools.manage'),
    async (req: RequestWithAuth, res, next) => {
      try {
        const { schoolId } = req.params;
        if (!isValidUuid(schoolId)) {
          next(new HttpError(400, 'VALIDATION_ERROR', 'Invalid schoolId parameter.'));
          return;
        }
        const school = await schoolService.removeSchoolLogo(
          schoolId,
          req.auth!.userId,
          readRequestId(res),
        );
        res.status(200).json({ data: school });
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/:schoolId/status',
    requirePermission('platform.schools.manage'),
    async (req: RequestWithAuth, res, next) => {
      try {
        const { schoolId } = req.params;
        if (!isValidUuid(schoolId)) {
          next(new HttpError(400, 'VALIDATION_ERROR', 'Invalid schoolId parameter.'));
          return;
        }
        const status = (req.body as { status?: unknown } | undefined)?.status;
        if (!isValidSchoolStatus(status)) {
          next(new HttpError(400, 'VALIDATION_ERROR', 'Invalid school status value.'));
          return;
        }

        const school = await schoolService.changeSchoolStatus(
          schoolId,
          status,
          req.auth!.userId,
          readRequestId(res),
        );
        res.status(200).json({ data: school });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/:schoolId/memberships',
    requirePermission('platform.schools.read'),
    async (req, res, next) => {
      try {
        const { schoolId } = req.params;
        if (!isValidUuid(schoolId)) {
          next(new HttpError(400, 'VALIDATION_ERROR', 'Invalid schoolId parameter.'));
          return;
        }
        const memberships = await schoolService.listMemberships(schoolId);
        res.status(200).json({ data: memberships });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/:schoolId/memberships',
    requirePermission('platform.schools.manage'),
    async (req: RequestWithAuth, res, next) => {
      try {
        const { schoolId } = req.params;
        if (!isValidUuid(schoolId)) {
          next(new HttpError(400, 'VALIDATION_ERROR', 'Invalid schoolId parameter.'));
          return;
        }
        const validated = validateCreateSchoolMembership(req.body ?? {});
        if (!validated.ok || !validated.value) {
          next(new HttpError(400, 'VALIDATION_ERROR', 'Check the membership details.', validated.errors));
          return;
        }

        const membership = await schoolService.addMembership(
          schoolId,
          validated.value,
          req.auth!.userId,
          readRequestId(res),
        );
        res.status(201).json({ data: membership });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}

/**
 * Tenant-scoped School Administration routes (/api/v1/school/*)
 * Every request resolves schoolId strictly from verified active membership.
 */
export function createTenantSchoolRouter(authService: AuthService, schoolService: SchoolService) {
  const router = Router();
  const requireAuth = createRequireAuth(authService);

  router.use(requireAuth, resolveTenantContext);

  router.get(
    '/settings',
    requirePermission('school.settings.read'),
    async (req: RequestWithAuth, res, next) => {
      try {
        const school = await schoolService.getSchoolSettings(req.tenantContext!.schoolId);
        res.status(200).json({ data: school });
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/settings',
    requirePermission('school.settings.write'),
    async (req: RequestWithAuth, res, next) => {
      try {
        const validated = validateSchoolSettings(req.body ?? {});
        if (!validated.ok || !validated.value) {
          next(new HttpError(400, 'VALIDATION_ERROR', 'Check the school settings fields.', validated.errors));
          return;
        }

        const school = await schoolService.updateSchoolSettings(
          req.tenantContext!.schoolId,
          validated.value,
          req.auth!.userId,
          readRequestId(res),
        );
        res.status(200).json({ data: school });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/memberships',
    requirePermission('school.memberships.read'),
    async (req: RequestWithAuth, res, next) => {
      try {
        const memberships = await schoolService.listMemberships(req.tenantContext!.schoolId);
        res.status(200).json({ data: memberships });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/memberships',
    requirePermission('school.memberships.manage'),
    async (req: RequestWithAuth, res, next) => {
      try {
        const validated = validateCreateSchoolMembership(req.body ?? {});
        if (!validated.ok || !validated.value) {
          next(new HttpError(400, 'VALIDATION_ERROR', 'Check the membership details.', validated.errors));
          return;
        }

        const membership = await schoolService.addMembership(
          req.tenantContext!.schoolId,
          validated.value,
          req.auth!.userId,
          readRequestId(res),
        );
        res.status(201).json({ data: membership });
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/memberships/:membershipId/status',
    requirePermission('school.memberships.manage'),
    async (req: RequestWithAuth, res, next) => {
      try {
        const { membershipId } = req.params;
        if (!isValidUuid(membershipId)) {
          next(new HttpError(400, 'VALIDATION_ERROR', 'Invalid membershipId parameter.'));
          return;
        }
        const status = (req.body as { status?: unknown } | undefined)?.status;
        if (!isValidMembershipStatus(status)) {
          next(new HttpError(400, 'VALIDATION_ERROR', 'Invalid membership status value.'));
          return;
        }

        const membership = await schoolService.updateMembershipStatus(
          req.tenantContext!.schoolId,
          membershipId,
          status,
          req.auth!.userId,
          readRequestId(res),
        );
        res.status(200).json({ data: membership });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
