import { Router } from 'express';
import {
  isValidUuid,
  validateBootstrapAdmin,
  validateLoginInput,
} from '../../../shared/validation.ts';
import { HttpError } from '../../middleware/errorHandler.ts';
import { createRequireAuth, type RequestWithAuth } from '../../middleware/requireAuth.ts';
import type { AuthService } from './service.ts';

function readRequestId(res: { locals: Record<string, unknown> }): string | undefined {
  return typeof res.locals.requestId === 'string' ? res.locals.requestId : undefined;
}

export function createAuthRouter(authService: AuthService) {
  const router = Router();
  const requireAuth = createRequireAuth(authService);

  router.get('/bootstrap-status', async (_req, res, next) => {
    try {
      const status = await authService.getBootstrapStatus();
      res.status(200).json(status);
    } catch (err) {
      next(err);
    }
  });

  router.post('/bootstrap-admin', async (req, res, next) => {
    try {
      const validated = validateBootstrapAdmin(req.body ?? {});
      if (!validated.ok || !validated.value) {
        next(new HttpError(400, 'VALIDATION_ERROR', 'Check the required fields.', validated.errors));
        return;
      }

      const result = await authService.bootstrapPlatformAdmin(validated.value, {
        userAgent: req.header('user-agent') ?? null,
        ipAddress: req.ip ?? null,
        requestId: readRequestId(res),
      });
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/login', async (req, res, next) => {
    try {
      const validated = validateLoginInput(req.body ?? {});
      if (!validated.ok || !validated.value) {
        next(new HttpError(400, 'VALIDATION_ERROR', 'Check your email and password.', validated.errors));
        return;
      }

      const result = await authService.login(validated.value, {
        userAgent: req.header('user-agent') ?? null,
        ipAddress: req.ip ?? null,
        requestId: readRequestId(res),
      });
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/me', requireAuth, (req: RequestWithAuth, res) => {
    const resolved = req.auth!.resolved;
    res.status(200).json({
      user: resolved.user,
      activeMembership: resolved.activeMembership,
      memberships: resolved.memberships,
      permissions: resolved.permissions,
      expiresAt: resolved.expiresAt,
    });
  });

  router.post('/switch-membership', requireAuth, async (req: RequestWithAuth, res, next) => {
    try {
      const membershipId = (req.body as { membershipId?: unknown } | undefined)?.membershipId;
      if (!isValidUuid(membershipId)) {
        next(new HttpError(400, 'VALIDATION_ERROR', 'Provide a valid membershipId.'));
        return;
      }

      const updatedSession = await authService.switchActiveMembership(
        req.auth!.resolved,
        membershipId,
        readRequestId(res),
      );
      res.status(200).json(updatedSession);
    } catch (err) {
      next(err);
    }
  });

  router.post('/me/avatar', requireAuth, async (req: RequestWithAuth, res, next) => {
    try {
      const imageDataUrl = (req.body as { imageDataUrl?: unknown } | undefined)?.imageDataUrl;
      const updatedUser = await authService.uploadMyAvatar(
        req.auth!.userId,
        req.auth!.activeMembership?.schoolId ?? null,
        imageDataUrl,
        readRequestId(res),
      );
      res.status(200).json({ data: updatedUser });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/me/avatar', requireAuth, async (req: RequestWithAuth, res, next) => {
    try {
      const updatedUser = await authService.removeMyAvatar(
        req.auth!.userId,
        req.auth!.activeMembership?.schoolId ?? null,
        readRequestId(res),
      );
      res.status(200).json({ data: updatedUser });
    } catch (err) {
      next(err);
    }
  });

  router.post('/logout', requireAuth, async (req: RequestWithAuth, res, next) => {
    try {
      await authService.logout(
        req.auth!.rawToken,
        req.auth!.userId,
        req.auth!.activeMembership?.schoolId ?? null,
        readRequestId(res),
      );
      res.status(200).json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
