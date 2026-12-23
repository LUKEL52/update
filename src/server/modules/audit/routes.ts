import { Router } from 'express';
import { HttpError } from '../../middleware/errorHandler.ts';
import {
  createRequireAuth,
  requirePermission,
  type RequestWithAuth,
} from '../../middleware/requireAuth.ts';
import { resolveTenantContext } from '../../middleware/tenantContext.ts';
import type { AuthService } from '../auth/service.ts';
import type { AuditRepository } from './repository.ts';

export function createAuditRouter(deps: {
  authService: AuthService;
  auditRepo: AuditRepository;
  databaseConfigured: boolean;
}) {
  const router = Router();
  const requireAuth = createRequireAuth(deps.authService);

  router.use(requireAuth);

  // Explicit immutability guard: audit records are strictly append-only via the application API.
  const rejectMutation = (_req: RequestWithAuth, _res: unknown, next: (err: unknown) => void) => {
    next(
      new HttpError(
        405,
        'AUDIT_LOG_IMMUTABLE',
        'Audit log records are append-only and cannot be created directly, modified, or deleted.',
      ),
    );
  };

  router.get('/platform', requirePermission('platform.audit.read'), async (req, res, next) => {
    try {
      if (!deps.databaseConfigured) {
        throw new HttpError(
          503,
          'DATABASE_NOT_CONFIGURED',
          'MySQL is not configured yet. Set DATABASE_URL in .env and run Prisma migrations.',
        );
      }
      const limit = Number(req.query.limit ?? 50);
      const logs = await deps.auditRepo.listPlatformLogs(Number.isFinite(limit) ? limit : 50);
      res.status(200).json({ data: logs });
    } catch (err) {
      next(err);
    }
  });

  router.get(
    '/school',
    resolveTenantContext,
    requirePermission('school.audit.read'),
    async (req: RequestWithAuth, res, next) => {
      try {
        if (!deps.databaseConfigured) {
          throw new HttpError(
            503,
            'DATABASE_NOT_CONFIGURED',
            'MySQL is not configured yet. Set DATABASE_URL in .env and run Prisma migrations.',
          );
        }
        const limit = Number(req.query.limit ?? 50);
        const logs = await deps.auditRepo.listSchoolLogs(
          req.tenantContext!.schoolId,
          Number.isFinite(limit) ? limit : 50,
        );
        res.status(200).json({ data: logs });
      } catch (err) {
        next(err);
      }
    },
  );

  // Explicitly block any direct write/edit/delete attempts against audit endpoints.
  router.post('/', rejectMutation);
  router.post('/platform', rejectMutation);
  router.post('/school', rejectMutation);
  router.put('/:id', rejectMutation);
  router.patch('/:id', rejectMutation);
  router.delete('/:id', rejectMutation);
  router.put('/platform/:id', rejectMutation);
  router.patch('/platform/:id', rejectMutation);
  router.delete('/platform/:id', rejectMutation);
  router.put('/school/:id', rejectMutation);
  router.patch('/school/:id', rejectMutation);
  router.delete('/school/:id', rejectMutation);

  return router;
}
