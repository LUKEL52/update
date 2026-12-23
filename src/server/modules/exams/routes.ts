import { Router } from 'express';
import {
  computeGradeFromScale,
  isValidExamStatus,
  isValidIsoDate,
  roundMoney,
  validateExam,
  validateScoreEntry,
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
import type { PeopleRepository } from '../people/repository.ts';
import type { ExamsRepository } from './repository.ts';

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

export function createExamsRouter(deps: {
  authService: AuthService;
  examsRepo: ExamsRepository;
  auditRepo: AuditRepository;
  databaseConfigured: boolean;
}) {
  const router = Router();
  router.use(createRequireAuth(deps.authService), resolveTenantContext);

  router.get('/grading-scale', requirePermission('school.reports.read'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const data = await deps.examsRepo.listGradingBands(req.tenantContext!.schoolId);
      res.status(200).json({ data });
    } catch (err) {
      next(err);
    }
  });

  router.get('/', requirePermission('school.reports.read'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const termId = typeof req.query.termId === 'string' && isValidUuid(req.query.termId)
        ? req.query.termId
        : undefined;
      const classId = typeof req.query.classId === 'string' && isValidUuid(req.query.classId)
        ? req.query.classId
        : undefined;
      const data = await deps.examsRepo.listExams(req.tenantContext!.schoolId, { termId, classId });
      res.status(200).json({ data });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', requirePermission('school.exams.approve'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const v = validateExam(req.body ?? {});
      if (!v.ok || !v.value) {
        next(new HttpError(400, 'VALIDATION_ERROR', 'Check examination fields.', v.errors));
        return;
      }
      const created = await deps.examsRepo.createExam(req.tenantContext!.schoolId, {
        ...v.value,
        caMaxScore: v.value.caMaxScore ?? 30,
        examMaxScore: v.value.examMaxScore ?? 70,
      });
      await deps.auditRepo.append({
        actorUserId: req.auth!.userId,
        schoolId: req.tenantContext!.schoolId,
        action: 'exams.exam.created',
        resourceType: 'exam',
        resourceId: created.id,
        metadata: { title: created.title },
        requestId: readRequestId(res),
      });
      res.status(201).json({ data: created });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:examId/status', requirePermission('school.exams.approve'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const { examId } = req.params;
      if (!isValidUuid(examId)) {
        next(new HttpError(400, 'VALIDATION_ERROR', 'Invalid examId.'));
        return;
      }
      const status = (req.body as { status?: unknown })?.status;
      if (!isValidExamStatus(status)) {
        next(new HttpError(400, 'VALIDATION_ERROR', 'Invalid exam status.'));
        return;
      }
      const updated = await deps.examsRepo.updateExamStatus(
        req.tenantContext!.schoolId,
        examId,
        status,
        req.auth!.userId,
      );
      await deps.auditRepo.append({
        actorUserId: req.auth!.userId,
        schoolId: req.tenantContext!.schoolId,
        action: 'exams.status.updated',
        resourceType: 'exam',
        resourceId: examId,
        metadata: { status },
        requestId: readRequestId(res),
      });
      res.status(200).json({ data: updated });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:examId/scores', requirePermission('school.reports.read'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const { examId } = req.params;
      if (!isValidUuid(examId)) {
        next(new HttpError(400, 'VALIDATION_ERROR', 'Invalid examId.'));
        return;
      }
      const data = await deps.examsRepo.listScores(req.tenantContext!.schoolId, examId);
      res.status(200).json({ data });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:examId/scores', requirePermission('school.exams.score_entry'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const { examId } = req.params;
      if (!isValidUuid(examId)) {
        next(new HttpError(400, 'VALIDATION_ERROR', 'Invalid examId.'));
        return;
      }

      const exam = await deps.examsRepo.findExamById(req.tenantContext!.schoolId, examId);
      if (!exam) {
        next(new HttpError(404, 'EXAM_NOT_FOUND', 'Examination was not found in this school.'));
        return;
      }
      if (exam.status === 'published') {
        next(
          new HttpError(
            409,
            'EXAM_PUBLISHED_LOCKED',
            'Published examinations are locked and cannot be edited.',
          ),
        );
        return;
      }
      if (exam.status === 'closed') {
        next(
          new HttpError(409, 'EXAM_CLOSED', 'This examination is closed for score entry.'),
        );
        return;
      }

      // Leadership (headteacher / academic_officer) may enter scores directly;
      // teachers must be assigned to the class + subject.
      const isLeadership = req.tenantContext!.roles.some((r) =>
        ['headteacher', 'academic_officer'].includes(r),
      );
      if (!isLeadership) {
        const assigned = await deps.examsRepo.isTeacherAssignedToClassSubject(
          req.tenantContext!.schoolId,
          req.auth!.userId,
          exam.classId,
          exam.subjectId,
        );
        if (!assigned) {
          next(
            new HttpError(
              403,
              'NOT_ASSIGNED_SUBJECT',
              'You can only enter scores for classes and subjects assigned to you.',
            ),
          );
          return;
        }
      }

      const v = validateScoreEntry(req.body ?? {}, exam.caMaxScore, exam.examMaxScore);
      if (!v.ok || !v.value) {
        next(new HttpError(400, 'VALIDATION_ERROR', 'Check score values.', v.errors));
        return;
      }

      const totalScore = roundMoney(v.value.caScore + v.value.examScore);
      const bands = await deps.examsRepo.listGradingBands(req.tenantContext!.schoolId);
      const { gradeLabel, remark } = computeGradeFromScale(totalScore, bands);

      let saved;
      try {
        saved = await deps.examsRepo.upsertScore(req.tenantContext!.schoolId, {
          examId: exam.id,
          studentId: v.value.studentId,
          caScore: v.value.caScore,
          examScore: v.value.examScore,
          totalScore,
          gradeLabel,
          remark,
          enteredByUserId: req.auth!.userId,
        });
      } catch (err) {
        if (err instanceof Error && err.message === 'STUDENT_NOT_IN_CLASS') {
          next(
            new HttpError(
              400,
              'STUDENT_NOT_IN_CLASS',
              'Student does not belong to this school and examination class.',
            ),
          );
          return;
        }
        if (err instanceof Error && err.message === 'EXAM_NOT_FOUND') {
          next(new HttpError(404, 'EXAM_NOT_FOUND', 'Examination was not found in this school.'));
          return;
        }
        throw err;
      }

      await deps.auditRepo.append({
        actorUserId: req.auth!.userId,
        schoolId: req.tenantContext!.schoolId,
        action: 'exams.score.saved',
        resourceType: 'exam_score',
        resourceId: saved.id,
        metadata: { examId: exam.id, totalScore, gradeLabel },
        requestId: readRequestId(res),
      });

      res.status(200).json({ data: saved });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

export function createReportCardsRouter(deps: {
  authService: AuthService;
  examsRepo: ExamsRepository;
  peopleRepo: PeopleRepository;
  auditRepo: AuditRepository;
  databaseConfigured: boolean;
}) {
  const router = Router();
  router.use(createRequireAuth(deps.authService), resolveTenantContext);

  router.get('/student/:studentId/term/:termId', async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const { studentId, termId } = req.params;
      if (!isValidUuid(studentId) || !isValidUuid(termId)) {
        next(new HttpError(400, 'VALIDATION_ERROR', 'Invalid studentId or termId.'));
        return;
      }

      const permissions = req.auth!.permissions;
      const canStaffRead = permissions.includes('school.reports.read');
      const canParentRead = permissions.includes('parent.reports.read');

      if (!canStaffRead && !canParentRead) {
        next(new HttpError(403, 'FORBIDDEN_PERMISSION', 'You cannot access report cards.'));
        return;
      }

      let publishedOnly = false;
      if (!canStaffRead && canParentRead) {
        const wards = await deps.peopleRepo.listWardsForGuardianUser(
          req.tenantContext!.schoolId,
          req.auth!.userId,
        );
        if (!wards.some((w) => w.id === studentId)) {
          next(
            new HttpError(
              403,
              'FORBIDDEN_WARD',
              'Parents can only view report cards for their linked children.',
            ),
          );
          return;
        }
        publishedOnly = true;
      }

      const report = await deps.examsRepo.buildReportCard(
        req.tenantContext!.schoolId,
        studentId,
        termId,
        publishedOnly,
      );
      if (!report) {
        next(new HttpError(404, 'REPORT_NOT_FOUND', 'Student or term was not found.'));
        return;
      }
      res.status(200).json({ data: report });
    } catch (err) {
      next(err);
    }
  });

  router.put(
    '/student/:studentId/term/:termId/remarks',
    requirePermission('school.reports.read'),
    async (req: RequestWithAuth, res, next) => {
      try {
        assertDb(deps.databaseConfigured);
        const { studentId, termId } = req.params;
        if (!isValidUuid(studentId) || !isValidUuid(termId)) {
          next(new HttpError(400, 'VALIDATION_ERROR', 'Invalid studentId or termId.'));
          return;
        }
        const body = req.body as {
          classTeacherRemark?: unknown;
          headteacherRemark?: unknown;
          nextTermBegins?: unknown;
        };
        const classTeacherRemark =
          typeof body?.classTeacherRemark === 'string'
            ? sanitizePlainText(body.classTeacherRemark, 500)
            : undefined;
        const headteacherRemark =
          req.auth!.permissions.includes('school.reports.publish') &&
          typeof body?.headteacherRemark === 'string'
            ? sanitizePlainText(body.headteacherRemark, 500)
            : undefined;
        const nextTermBegins =
          typeof body?.nextTermBegins === 'string' && isValidIsoDate(body.nextTermBegins)
            ? body.nextTermBegins.trim()
            : undefined;

        await deps.examsRepo.saveReportCardRemark(req.tenantContext!.schoolId, {
          termId,
          studentId,
          classTeacherRemark,
          headteacherRemark,
          nextTermBegins,
        });
        await deps.auditRepo.append({
          actorUserId: req.auth!.userId,
          schoolId: req.tenantContext!.schoolId,
          action: 'reports.remark.updated',
          resourceType: 'report_card_remark',
          resourceId: studentId,
          metadata: { termId },
          requestId: readRequestId(res),
        });
        res.status(200).json({ ok: true });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
