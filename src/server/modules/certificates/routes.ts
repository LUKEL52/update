import { Router } from 'express';
import {
  validateAwardDefinition,
  validateIssueCertificate,
} from '../../../shared/phase6Validation.ts';
import { isValidUuid, sanitizePlainText } from '../../../shared/validation.ts';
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
import type { CertificatesRepository } from './repository.ts';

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

export function createCertificatesRouter(deps: {
  authService: AuthService;
  certificatesRepo: CertificatesRepository;
  peopleRepo: PeopleRepository;
  auditRepo: AuditRepository;
  databaseConfigured: boolean;
}) {
  const router = Router();
  router.use(createRequireAuth(deps.authService), resolveTenantContext);

  // Parent self-service: strictly issued certificates for linked wards
  router.get('/my-certificates', requirePermission('parent.certificates.read'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const wards = await deps.peopleRepo.listWardsForGuardianUser(
        req.tenantContext!.schoolId,
        req.auth!.userId,
      );
      const data = await deps.certificatesRepo.listCertificates(req.tenantContext!.schoolId, {
        studentIds: wards.map((w) => w.id),
        issuedOnly: true,
      });
      res.status(200).json({ data });
    } catch (err) {
      next(err);
    }
  });

  // Award definitions
  router.get('/awards', requirePermission('school.certificates.read'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const data = await deps.certificatesRepo.listAwards(req.tenantContext!.schoolId);
      res.status(200).json({ data });
    } catch (err) {
      next(err);
    }
  });

  router.post('/awards', requirePermission('school.certificates.manage'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const v = validateAwardDefinition(req.body ?? {});
      if (!v.ok || !v.value) {
        next(new HttpError(400, 'VALIDATION_ERROR', 'Check award definition fields.', v.errors));
        return;
      }
      const created = await deps.certificatesRepo.createAward(req.tenantContext!.schoolId, v.value);
      await deps.auditRepo.append({
        actorUserId: req.auth!.userId,
        schoolId: req.tenantContext!.schoolId,
        action: 'certificates.award.created',
        resourceType: 'award_definition',
        resourceId: created.id,
        metadata: { name: created.name, category: created.category },
        requestId: readRequestId(res),
      });
      res.status(201).json({ data: created });
    } catch (err) {
      next(err);
    }
  });

  // Issued certificates
  router.get('/', requirePermission('school.certificates.read'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const studentId =
        typeof req.query.studentId === 'string' && isValidUuid(req.query.studentId)
          ? req.query.studentId
          : undefined;
      const data = await deps.certificatesRepo.listCertificates(
        req.tenantContext!.schoolId,
        studentId ? { studentId } : undefined,
      );
      res.status(200).json({ data });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', requirePermission('school.certificates.manage'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const v = validateIssueCertificate(req.body ?? {});
      if (!v.ok || !v.value) {
        next(new HttpError(400, 'VALIDATION_ERROR', 'Check certificate fields.', v.errors));
        return;
      }
      const created = await deps.certificatesRepo.issueCertificate(req.tenantContext!.schoolId, {
        ...v.value,
        issuedByUserId: req.auth!.userId,
      });
      await deps.auditRepo.append({
        actorUserId: req.auth!.userId,
        schoolId: req.tenantContext!.schoolId,
        action: 'certificates.issued',
        resourceType: 'student_certificate',
        resourceId: created.id,
        metadata: { certificateNumber: created.certificateNumber, title: created.title },
        requestId: readRequestId(res),
      });
      res.status(201).json({ data: created });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:certificateId/revoke', requirePermission('school.certificates.manage'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const { certificateId } = req.params;
      if (!isValidUuid(certificateId)) {
        next(new HttpError(400, 'VALIDATION_ERROR', 'Invalid certificateId.'));
        return;
      }
      const reason = sanitizePlainText((req.body as { reason?: unknown })?.reason, 255);
      if (reason.length < 3) {
        next(new HttpError(400, 'VALIDATION_ERROR', 'Enter a revocation reason (minimum 3 characters).'));
        return;
      }
      try {
        const revoked = await deps.certificatesRepo.revokeCertificate(
          req.tenantContext!.schoolId,
          certificateId,
          req.auth!.userId,
          reason,
        );
        await deps.auditRepo.append({
          actorUserId: req.auth!.userId,
          schoolId: req.tenantContext!.schoolId,
          action: 'certificates.revoked',
          resourceType: 'student_certificate',
          resourceId: revoked.id,
          metadata: { certificateNumber: revoked.certificateNumber, reason },
          requestId: readRequestId(res),
        });
        res.status(200).json({ data: revoked });
      } catch (err) {
        if (err instanceof Error && err.message === 'CERTIFICATE_NOT_FOUND') {
          next(new HttpError(404, 'CERTIFICATE_NOT_FOUND', 'Certificate was not found in this school.'));
          return;
        }
        if (err instanceof Error && err.message === 'ALREADY_REVOKED') {
          next(new HttpError(409, 'ALREADY_REVOKED', 'This certificate has already been revoked.'));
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
