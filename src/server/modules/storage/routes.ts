import { Router } from 'express';
import { isValidUuid } from '../../../shared/validation.ts';
import { HttpError } from '../../middleware/errorHandler.ts';
import { createRequireAuth, type RequestWithAuth } from '../../middleware/requireAuth.ts';
import type { AuthRepository } from '../auth/repository.ts';
import type { AuthService } from '../auth/service.ts';
import type { SchoolRepository } from '../schools/repository.ts';
import type { PhotoStorageAdapter } from './index.ts';

/**
 * Authorized private media delivery router (`/api/v1/media/*`).
 *
 * Security guarantees:
 * - Never exposes raw filesystem paths or serves user uploads from public static directories.
 * - Requires a valid Bearer session (`Authorization: Bearer ...`).
 * - Enforces tenant isolation:
 *   - School logos: readable only by Platform Super Admin OR active members of that school.
 *   - User avatars: readable only by the user themselves, Platform Super Admin, OR users sharing
 *     at least one active school membership with that user.
 * - Sends `X-Content-Type-Options: nosniff` and `Cache-Control: private, max-age=300`.
 */
export function createMediaRouter(deps: {
  authService: AuthService;
  authRepo: AuthRepository;
  schoolRepo: SchoolRepository;
  storage: PhotoStorageAdapter;
  databaseConfigured: boolean;
}) {
  const router = Router();
  const requireAuth = createRequireAuth(deps.authService);

  router.use(requireAuth);

  router.get('/schools/:schoolId/logo', async (req: RequestWithAuth, res, next) => {
    try {
      if (!deps.databaseConfigured) {
        next(new HttpError(503, 'DATABASE_NOT_CONFIGURED', 'Database is not configured.'));
        return;
      }
      const { schoolId } = req.params;
      if (!isValidUuid(schoolId)) {
        next(new HttpError(400, 'VALIDATION_ERROR', 'Invalid school identifier.'));
        return;
      }

      const isSuperAdmin = req.auth!.resolved.permissions.includes('platform.schools.read');
      const isActiveMember = req.auth!.resolved.memberships.some(
        (m) => m.status === 'active' && m.scope === 'school' && m.schoolId === schoolId,
      );

      if (!isSuperAdmin && !isActiveMember) {
        next(new HttpError(403, 'FORBIDDEN', 'You do not have access to this school logo.'));
        return;
      }

      const school = await deps.schoolRepo.findSchoolById(schoolId);
      if (!school || !school.logoObjectKey) {
        next(new HttpError(404, 'NOT_FOUND', 'School logo not found.'));
        return;
      }

      const file = await deps.storage.readPhoto(school.logoObjectKey);
      if (!file) {
        next(new HttpError(404, 'NOT_FOUND', 'School logo file not found.'));
        return;
      }

      res.setHeader('Content-Type', file.contentType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.status(200).send(file.buffer);
    } catch (err) {
      next(err);
    }
  });

  router.get('/users/:userId/avatar', async (req: RequestWithAuth, res, next) => {
    try {
      if (!deps.databaseConfigured) {
        next(new HttpError(503, 'DATABASE_NOT_CONFIGURED', 'Database is not configured.'));
        return;
      }
      const { userId } = req.params;
      if (!isValidUuid(userId)) {
        next(new HttpError(400, 'VALIDATION_ERROR', 'Invalid user identifier.'));
        return;
      }

      const isSelf = req.auth!.userId === userId;
      const isSuperAdmin = req.auth!.resolved.permissions.includes('platform.schools.read');

      let sharesActiveSchool = false;
      if (!isSelf && !isSuperAdmin) {
        const callerSchoolIds = new Set(
          req.auth!.resolved.memberships
            .filter((m) => m.status === 'active' && m.scope === 'school' && m.schoolId)
            .map((m) => m.schoolId as string),
        );
        if (callerSchoolIds.size > 0) {
          const targetMemberships = await deps.authRepo.listMembershipsForUser(userId);
          sharesActiveSchool = targetMemberships.some(
            (m) => m.status === 'active' && m.scope === 'school' && m.schoolId && callerSchoolIds.has(m.schoolId),
          );
        }
      }

      if (!isSelf && !isSuperAdmin && !sharesActiveSchool) {
        next(new HttpError(403, 'FORBIDDEN', 'You do not have access to this profile picture.'));
        return;
      }

      const targetUser = await deps.authRepo.findUserById(userId);
      if (!targetUser || !targetUser.avatarObjectKey) {
        next(new HttpError(404, 'NOT_FOUND', 'Profile picture not found.'));
        return;
      }

      const file = await deps.storage.readPhoto(targetUser.avatarObjectKey);
      if (!file) {
        next(new HttpError(404, 'NOT_FOUND', 'Profile picture file not found.'));
        return;
      }

      res.setHeader('Content-Type', file.contentType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.status(200).send(file.buffer);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
