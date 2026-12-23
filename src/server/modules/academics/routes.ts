import { Router } from 'express';
import {
  validateAcademicTerm,
  validateAcademicYear,
  validateSchoolClass,
  validateSubject,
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
import type { AcademicsRepository } from './repository.ts';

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

export function createAcademicsRouter(deps: {
  authService: AuthService;
  academicsRepo: AcademicsRepository;
  auditRepo: AuditRepository;
  databaseConfigured: boolean;
}) {
  const router = Router();
  const requireAuth = createRequireAuth(deps.authService);

  router.use(requireAuth, resolveTenantContext);

  // Academic years
  router.get('/years', requirePermission('school.classes.read'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const data = await deps.academicsRepo.listYears(req.tenantContext!.schoolId);
      res.status(200).json({ data });
    } catch (err) {
      next(err);
    }
  });

  router.post('/years', requirePermission('school.classes.manage'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const v = validateAcademicYear(req.body ?? {});
      if (!v.ok || !v.value) {
        next(new HttpError(400, 'VALIDATION_ERROR', 'Check academic year fields.', v.errors));
        return;
      }
      const created = await deps.academicsRepo.createYear(req.tenantContext!.schoolId, v.value);
      await deps.auditRepo.append({
        actorUserId: req.auth!.userId,
        schoolId: req.tenantContext!.schoolId,
        action: 'academics.year.created',
        resourceType: 'academic_year',
        resourceId: created.id,
        metadata: { label: created.label },
        requestId: readRequestId(res),
      });
      res.status(201).json({ data: created });
    } catch (err) {
      next(err);
    }
  });

  // Academic terms
  router.get('/terms', requirePermission('school.classes.read'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const data = await deps.academicsRepo.listTerms(req.tenantContext!.schoolId);
      res.status(200).json({ data });
    } catch (err) {
      next(err);
    }
  });

  router.post('/terms', requirePermission('school.classes.manage'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const v = validateAcademicTerm(req.body ?? {});
      if (!v.ok || !v.value) {
        next(new HttpError(400, 'VALIDATION_ERROR', 'Check academic term fields.', v.errors));
        return;
      }
      const created = await deps.academicsRepo.createTerm(req.tenantContext!.schoolId, v.value);
      await deps.auditRepo.append({
        actorUserId: req.auth!.userId,
        schoolId: req.tenantContext!.schoolId,
        action: 'academics.term.created',
        resourceType: 'academic_term',
        resourceId: created.id,
        metadata: { name: created.name },
        requestId: readRequestId(res),
      });
      res.status(201).json({ data: created });
    } catch (err) {
      next(err);
    }
  });

  // Classes
  router.get('/classes', requirePermission('school.classes.read'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const data = await deps.academicsRepo.listClasses(req.tenantContext!.schoolId);
      res.status(200).json({ data });
    } catch (err) {
      next(err);
    }
  });

  router.post('/classes', requirePermission('school.classes.manage'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const v = validateSchoolClass(req.body ?? {});
      if (!v.ok || !v.value) {
        next(new HttpError(400, 'VALIDATION_ERROR', 'Check class fields.', v.errors));
        return;
      }
      const created = await deps.academicsRepo.createClass(req.tenantContext!.schoolId, v.value);
      await deps.auditRepo.append({
        actorUserId: req.auth!.userId,
        schoolId: req.tenantContext!.schoolId,
        action: 'academics.class.created',
        resourceType: 'school_class',
        resourceId: created.id,
        metadata: { name: created.name },
        requestId: readRequestId(res),
      });
      res.status(201).json({ data: created });
    } catch (err) {
      next(err);
    }
  });

  // Subjects
  router.get('/subjects', requirePermission('school.classes.read'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const data = await deps.academicsRepo.listSubjects(req.tenantContext!.schoolId);
      res.status(200).json({ data });
    } catch (err) {
      next(err);
    }
  });

  router.post('/subjects', requirePermission('school.classes.manage'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const v = validateSubject(req.body ?? {});
      if (!v.ok || !v.value) {
        next(new HttpError(400, 'VALIDATION_ERROR', 'Check subject fields.', v.errors));
        return;
      }
      const created = await deps.academicsRepo.createSubject(req.tenantContext!.schoolId, v.value);
      await deps.auditRepo.append({
        actorUserId: req.auth!.userId,
        schoolId: req.tenantContext!.schoolId,
        action: 'academics.subject.created',
        resourceType: 'subject',
        resourceId: created.id,
        metadata: { code: created.code },
        requestId: readRequestId(res),
      });
      res.status(201).json({ data: created });
    } catch (err) {
      next(err);
    }
  });

  // Class-subject-teacher assignments
  router.get('/assignments', requirePermission('school.classes.read'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const roles = req.tenantContext!.roles;
      const isLeadership = roles.some((r) =>
        ['proprietor', 'headteacher', 'academic_officer', 'secretary'].includes(r),
      );
      const filter = !isLeadership && req.query.mine !== 'false' ? { teacherUserId: req.auth!.userId } : undefined;
      const data = await deps.academicsRepo.listAssignments(req.tenantContext!.schoolId, filter);
      res.status(200).json({ data });
    } catch (err) {
      next(err);
    }
  });

  router.post('/assignments', requirePermission('school.classes.manage'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const body = req.body as { classId?: unknown; subjectId?: unknown; teacherId?: unknown };
      if (!isValidUuid(body?.classId) || !isValidUuid(body?.subjectId) || !isValidUuid(body?.teacherId)) {
        next(
          new HttpError(
            400,
            'VALIDATION_ERROR',
            'Select a valid class, subject, and teacher assignment.',
          ),
        );
        return;
      }
      const created = await deps.academicsRepo.createAssignment(req.tenantContext!.schoolId, {
        classId: body.classId.trim(),
        subjectId: body.subjectId.trim(),
        teacherId: body.teacherId.trim(),
      });
      await deps.auditRepo.append({
        actorUserId: req.auth!.userId,
        schoolId: req.tenantContext!.schoolId,
        action: 'academics.assignment.created',
        resourceType: 'class_subject_assignment',
        resourceId: created.id,
        requestId: readRequestId(res),
      });
      res.status(201).json({ data: created });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
