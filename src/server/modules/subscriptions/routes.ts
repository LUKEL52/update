import { Router } from 'express';
import {
  isValidSubscriptionStatus,
  validateAssignSubscription,
  validateSubscriptionPlan,
} from '../../../shared/domainValidation.ts';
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
import type { SubscriptionsRepository } from './repository.ts';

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

export function createSubscriptionsRouter(deps: {
  authService: AuthService;
  subscriptionsRepo: SubscriptionsRepository;
  auditRepo: AuditRepository;
  databaseConfigured: boolean;
}) {
  const router = Router();
  router.use(createRequireAuth(deps.authService));

  // School-scoped read-only subscription status
  router.get(
    '/my-school',
    resolveTenantContext,
    requirePermission('school.subscriptions.read'),
    async (req: RequestWithAuth, res, next) => {
      try {
        assertDb(deps.databaseConfigured);
        const data = await deps.subscriptionsRepo.listSchoolSubscriptions(
          req.tenantContext!.schoolId,
        );
        res.status(200).json({ data });
      } catch (err) {
        next(err);
      }
    },
  );

  // Platform Super Admin routes
  router.get('/plans', requirePermission('platform.subscriptions.manage'), async (_req, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const data = await deps.subscriptionsRepo.listPlans();
      res.status(200).json({ data });
    } catch (err) {
      next(err);
    }
  });

  router.post('/plans', requirePermission('platform.subscriptions.manage'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const v = validateSubscriptionPlan(req.body ?? {});
      if (!v.ok || !v.value) {
        next(new HttpError(400, 'VALIDATION_ERROR', 'Check subscription plan fields.', v.errors));
        return;
      }
      const created = await deps.subscriptionsRepo.createPlan(v.value);
      await deps.auditRepo.append({
        actorUserId: req.auth!.userId,
        schoolId: null,
        action: 'subscriptions.plan.created',
        resourceType: 'subscription_plan',
        resourceId: created.id,
        metadata: { code: created.code, priceGhs: created.priceGhs },
        requestId: readRequestId(res),
      });
      res.status(201).json({ data: created });
    } catch (err) {
      next(err);
    }
  });

  router.get('/schools', requirePermission('platform.subscriptions.manage'), async (_req, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const data = await deps.subscriptionsRepo.listAllSchoolSubscriptions();
      res.status(200).json({ data });
    } catch (err) {
      next(err);
    }
  });

  router.post('/schools', requirePermission('platform.subscriptions.manage'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const v = validateAssignSubscription(req.body ?? {});
      if (!v.ok || !v.value) {
        next(new HttpError(400, 'VALIDATION_ERROR', 'Check subscription fields.', v.errors));
        return;
      }
      try {
        const created = await deps.subscriptionsRepo.assignSubscription({
          ...v.value,
          status: v.value.status ?? 'active',
        });
        await deps.auditRepo.append({
          actorUserId: req.auth!.userId,
          schoolId: created.schoolId,
          action: 'subscriptions.school.assigned',
          resourceType: 'school_subscription',
          resourceId: created.id,
          metadata: { planId: created.planId, status: created.status },
          requestId: readRequestId(res),
        });
        res.status(201).json({ data: created });
      } catch (err) {
        if (err instanceof Error && err.message === 'PLAN_NOT_FOUND') {
          next(new HttpError(404, 'PLAN_NOT_FOUND', 'Subscription plan was not found.'));
          return;
        }
        throw err;
      }
    } catch (err) {
      next(err);
    }
  });

  router.patch('/schools/:subscriptionId/status', requirePermission('platform.subscriptions.manage'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const { subscriptionId } = req.params;
      if (!isValidUuid(subscriptionId)) {
        next(new HttpError(400, 'VALIDATION_ERROR', 'Invalid subscriptionId.'));
        return;
      }
      const status = (req.body as { status?: unknown })?.status;
      if (!isValidSubscriptionStatus(status)) {
        next(new HttpError(400, 'VALIDATION_ERROR', 'Invalid subscription status.'));
        return;
      }
      const updated = await deps.subscriptionsRepo.updateSubscriptionStatus(subscriptionId, status);
      await deps.auditRepo.append({
        actorUserId: req.auth!.userId,
        schoolId: updated.schoolId,
        action: 'subscriptions.school.status_updated',
        resourceType: 'school_subscription',
        resourceId: updated.id,
        metadata: { status },
        requestId: readRequestId(res),
      });
      res.status(200).json({ data: updated });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
