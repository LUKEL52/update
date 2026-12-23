import { Router } from 'express';
import {
  validateGuardian,
  validateStudent,
  validateTeacherProfile,
} from '../../../shared/domainValidation.ts';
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
import type { PeopleRepository } from './repository.ts';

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

export function createStudentsRouter(deps: {
  authService: AuthService;
  peopleRepo: PeopleRepository;
  auditRepo: AuditRepository;
  databaseConfigured: boolean;
}) {
  const router = Router();
  router.use(createRequireAuth(deps.authService), resolveTenantContext);

  router.get('/', requirePermission('school.students.read'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const classId = typeof req.query.classId === 'string' && isValidUuid(req.query.classId)
        ? req.query.classId
        : undefined;
      const data = await deps.peopleRepo.listStudents(
        req.tenantContext!.schoolId,
        classId ? { classId } : undefined,
      );
      res.status(200).json({ data });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', requirePermission('school.students.manage'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const v = validateStudent(req.body ?? {});
      if (!v.ok || !v.value) {
        next(new HttpError(400, 'VALIDATION_ERROR', 'Check student enrollment fields.', v.errors));
        return;
      }
      const created = await deps.peopleRepo.createStudent(req.tenantContext!.schoolId, v.value);
      await deps.auditRepo.append({
        actorUserId: req.auth!.userId,
        schoolId: req.tenantContext!.schoolId,
        action: 'people.student.created',
        resourceType: 'student',
        resourceId: created.id,
        metadata: { admissionNumber: created.admissionNumber },
        requestId: readRequestId(res),
      });
      res.status(201).json({ data: created });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

export function createTeachersRouter(deps: {
  authService: AuthService;
  peopleRepo: PeopleRepository;
  auditRepo: AuditRepository;
  databaseConfigured: boolean;
}) {
  const router = Router();
  router.use(createRequireAuth(deps.authService), resolveTenantContext);

  router.get('/', requirePermission('school.teachers.read'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const data = await deps.peopleRepo.listTeachers(req.tenantContext!.schoolId);
      res.status(200).json({ data });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', requirePermission('school.teachers.manage'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const v = validateTeacherProfile(req.body ?? {});
      if (!v.ok || !v.value) {
        next(new HttpError(400, 'VALIDATION_ERROR', 'Check teacher profile fields.', v.errors));
        return;
      }
      const created = await deps.peopleRepo.createTeacher(req.tenantContext!.schoolId, v.value);
      await deps.auditRepo.append({
        actorUserId: req.auth!.userId,
        schoolId: req.tenantContext!.schoolId,
        action: 'people.teacher.created',
        resourceType: 'teacher',
        resourceId: created.id,
        metadata: { staffCode: created.staffCode },
        requestId: readRequestId(res),
      });
      res.status(201).json({ data: created });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

export function createParentsRouter(deps: {
  authService: AuthService;
  peopleRepo: PeopleRepository;
  auditRepo: AuditRepository;
  databaseConfigured: boolean;
}) {
  const router = Router();
  router.use(createRequireAuth(deps.authService), resolveTenantContext);

  // Parent self-service: strictly wards linked to authenticated userId
  router.get('/my-children', requirePermission('parent.wards.read'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const data = await deps.peopleRepo.listWardsForGuardianUser(
        req.tenantContext!.schoolId,
        req.auth!.userId,
      );
      res.status(200).json({ data });
    } catch (err) {
      next(err);
    }
  });

  // School admin guardian management
  router.get('/', requirePermission('school.students.read'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const data = await deps.peopleRepo.listGuardians(req.tenantContext!.schoolId);
      res.status(200).json({ data });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', requirePermission('school.students.manage'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const v = validateGuardian(req.body ?? {});
      if (!v.ok || !v.value) {
        next(new HttpError(400, 'VALIDATION_ERROR', 'Check guardian fields.', v.errors));
        return;
      }
      const created = await deps.peopleRepo.createGuardian(req.tenantContext!.schoolId, v.value);
      await deps.auditRepo.append({
        actorUserId: req.auth!.userId,
        schoolId: req.tenantContext!.schoolId,
        action: 'people.guardian.created',
        resourceType: 'guardian',
        resourceId: created.id,
        requestId: readRequestId(res),
      });
      res.status(201).json({ data: created });
    } catch (err) {
      next(err);
    }
  });

  router.get('/links', requirePermission('school.students.read'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const data = await deps.peopleRepo.listGuardianLinks(req.tenantContext!.schoolId);
      res.status(200).json({ data });
    } catch (err) {
      next(err);
    }
  });

  router.post('/links', requirePermission('school.students.manage'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const body = req.body as {
        studentId?: unknown;
        guardianId?: unknown;
        relationship?: unknown;
        isPrimary?: unknown;
      };
      const relationship = sanitizePlainText(body?.relationship, 40) || 'Parent';
      if (!isValidUuid(body?.studentId) || !isValidUuid(body?.guardianId)) {
        next(new HttpError(400, 'VALIDATION_ERROR', 'Select a valid student and guardian.'));
        return;
      }
      const created = await deps.peopleRepo.linkStudentGuardian(req.tenantContext!.schoolId, {
        studentId: body.studentId.trim(),
        guardianId: body.guardianId.trim(),
        relationship,
        isPrimary: Boolean(body.isPrimary),
      });
      await deps.auditRepo.append({
        actorUserId: req.auth!.userId,
        schoolId: req.tenantContext!.schoolId,
        action: 'people.guardian_link.created',
        resourceType: 'student_guardian_link',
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
