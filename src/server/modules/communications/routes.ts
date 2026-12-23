import { Router } from 'express';
import { isValidNoticeStatus, validateNotice } from '../../../shared/phase6Validation.ts';
import { isValidUuid } from '../../../shared/validation.ts';
import { HttpError } from '../../middleware/errorHandler.ts';
import {
  createRequireAuth,
  requirePermission,
  type RequestWithAuth,
} from '../../middleware/requireAuth.ts';
import { resolveTenantContext } from '../../middleware/tenantContext.ts';
import type { AuditRepository } from '../audit/repository.ts';
import type { AuthService } from '../auth/service.ts';
import type { PeopleRepository } from '../people/repository.ts';
import type { CommunicationsRepository } from './repository.ts';

function assertDb(configured: boolean) {
  if (!configured) {
    throw new HttpError(
      503,
      'DATABASE_NOT_CONFIGURED',
      'MySQL is not configured yet. Set DATABASE_URL in .env and run Prisma migrations.',
    );
  }
}

function readRequestId(res: { locals: Record<string, unknown> }): string | undefined {
  return typeof res.locals.requestId === 'string' ? res.locals.requestId : undefined;
}

export function createCommunicationsRouter(deps: {
  authService: AuthService;
  communicationsRepo: CommunicationsRepository;
  peopleRepo: PeopleRepository;
  auditRepo: AuditRepository;
  databaseConfigured: boolean;
}) {
  const router = Router();
  router.use(createRequireAuth(deps.authService), resolveTenantContext);

  // Parent self-service: published notices targeted at all, parents, or their children's classes
  router.get('/my-notices', requirePermission('parent.notices.read'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const wards = await deps.peopleRepo.listWardsForGuardianUser(
        req.tenantContext!.schoolId,
        req.auth!.userId,
      );
      const classIds = Array.from(new Set(wards.map((w) => w.classId)));
      const data = await deps.communicationsRepo.listNotices(req.tenantContext!.schoolId, {
        publishedOnly: true,
        audiences: ['all', 'parents'],
        classIds,
      });
      res.status(200).json({ data });
    } catch (err) {
      next(err);
    }
  });

  // Staff list (teachers see published announcements & teacher notices; publishers see all including drafts)
  router.get('/', requirePermission('school.notices.read'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const canPublish = req.auth!.permissions.includes('school.notices.publish');
      const data = await deps.communicationsRepo.listNotices(
        req.tenantContext!.schoolId,
        canPublish
          ? undefined
          : { publishedOnly: true, audiences: ['all', 'teachers'] },
      );
      res.status(200).json({ data });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', requirePermission('school.notices.publish'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const v = validateNotice(req.body ?? {});
      if (!v.ok || !v.value) {
        next(new HttpError(400, 'VALIDATION_ERROR', 'Check notice fields.', v.errors));
        return;
      }
      const created = await deps.communicationsRepo.createNotice(req.tenantContext!.schoolId, {
        ...v.value,
        createdByUserId: req.auth!.userId,
      });
      await deps.auditRepo.append({
        actorUserId: req.auth!.userId,
        schoolId: req.tenantContext!.schoolId,
        action: 'communications.notice.created',
        resourceType: 'notice',
        resourceId: created.id,
        metadata: { category: created.category, audience: created.audience, status: created.status },
        requestId: readRequestId(res),
      });
      res.status(201).json({ data: created });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:noticeId/status', requirePermission('school.notices.publish'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const { noticeId } = req.params;
      if (!isValidUuid(noticeId)) {
        next(new HttpError(400, 'VALIDATION_ERROR', 'Invalid noticeId.'));
        return;
      }
      const status = (req.body as { status?: unknown })?.status;
      if (!isValidNoticeStatus(status)) {
        next(new HttpError(400, 'VALIDATION_ERROR', 'Invalid notice status.'));
        return;
      }
      try {
        const updated = await deps.communicationsRepo.updateNoticeStatus(
          req.tenantContext!.schoolId,
          noticeId,
          status,
        );
        await deps.auditRepo.append({
          actorUserId: req.auth!.userId,
          schoolId: req.tenantContext!.schoolId,
          action: 'communications.notice.status_updated',
          resourceType: 'notice',
          resourceId: updated.id,
          metadata: { status },
          requestId: readRequestId(res),
        });
        res.status(200).json({ data: updated });
      } catch (err) {
        if (err instanceof Error && err.message === 'NOTICE_NOT_FOUND') {
          next(new HttpError(404, 'NOTICE_NOT_FOUND', 'Notice was not found in this school.'));
          return;
        }
        throw err;
      }
    } catch (err) {
      next(err);
    }
  });

  return router;
}
