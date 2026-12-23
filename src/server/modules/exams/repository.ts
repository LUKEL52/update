import { ExamStatus as PrismaExamStatus } from '@prisma/client';
import type {
  ExamDto,
  ExamScoreDto,
  ExamStatus,
  GradingScaleBandDto,
  ReportCardDto,
  TermName,
} from '../../../shared/domainTypes.ts';
import {
  DEFAULT_GHANA_GRADING_SCALE,
  roundMoney,
} from '../../../shared/domainValidation.ts';
import { withTenantTransaction } from '../../db/prisma.ts';

function toNum(v: { toString(): string } | number): number {
  return typeof v === 'number' ? v : Number(v.toString());
}

export interface ExamsRepository {
  listGradingBands(schoolId: string): Promise<GradingScaleBandDto[]>;
  listExams(schoolId: string, filter?: { termId?: string; classId?: string }): Promise<ExamDto[]>;
  findExamById(schoolId: string, examId: string): Promise<ExamDto | null>;
  createExam(
    schoolId: string,
    input: {
      termId: string;
      classId: string;
      subjectId: string;
      title: string;
      caMaxScore: number;
      examMaxScore: number;
    },
  ): Promise<ExamDto>;
  updateExamStatus(
    schoolId: string,
    examId: string,
    status: ExamStatus,
    actorUserId: string,
  ): Promise<ExamDto>;
  isTeacherAssignedToClassSubject(
    schoolId: string,
    userId: string,
    classId: string,
    subjectId: string,
  ): Promise<boolean>;
  listScores(schoolId: string, examId: string): Promise<ExamScoreDto[]>;
  upsertScore(
    schoolId: string,
    input: {
      examId: string;
      studentId: string;
      caScore: number;
      examScore: number;
      totalScore: number;
      gradeLabel: string;
      remark: string;
      enteredByUserId: string;
    },
  ): Promise<ExamScoreDto>;
  saveReportCardRemark(
    schoolId: string,
    input: {
      termId: string;
      studentId: string;
      classTeacherRemark?: string;
      headteacherRemark?: string;
      nextTermBegins?: string;
    },
  ): Promise<void>;
  buildReportCard(
    schoolId: string,
    studentId: string,
    termId: string,
    publishedOnly: boolean,
  ): Promise<ReportCardDto | null>;
}

export class PrismaExamsRepository implements ExamsRepository {
  async listGradingBands(schoolId: string): Promise<GradingScaleBandDto[]> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const rows = await tx.gradingScaleBand.findMany({
        where: { schoolId: verifiedSchoolId },
        orderBy: { gradePoint: 'asc' },
      });
      if (rows.length === 0) {
        return DEFAULT_GHANA_GRADING_SCALE.map((b, i) => ({
          id: `default-${i + 1}`,
          schoolId: verifiedSchoolId,
          ...b,
        }));
      }
      return rows.map((r) => ({
        id: r.id,
        schoolId: r.schoolId,
        label: r.label,
        minScore: toNum(r.minScore),
        maxScore: toNum(r.maxScore),
        gradePoint: r.gradePoint,
        remark: r.remark,
      }));
    });
  }

  async listExams(
    schoolId: string,
    filter?: { termId?: string; classId?: string },
  ): Promise<ExamDto[]> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const rows = await tx.exam.findMany({
        where: {
          schoolId: verifiedSchoolId,
          ...(filter?.termId ? { termId: filter.termId } : {}),
          ...(filter?.classId ? { classId: filter.classId } : {}),
        },
        include: {
          term: { select: { name: true } },
          schoolClass: { select: { name: true } },
          subject: { select: { name: true, code: true } },
        },
        orderBy: { createdAt: 'desc' },
      });
      return rows.map((r) => ({
        id: r.id,
        schoolId: r.schoolId,
        termId: r.termId,
        termName: r.term.name.toLowerCase() as TermName,
        classId: r.classId,
        className: r.schoolClass.name,
        subjectId: r.subjectId,
        subjectName: r.subject.name,
        subjectCode: r.subject.code,
        title: r.title,
        caMaxScore: toNum(r.caMaxScore),
        examMaxScore: toNum(r.examMaxScore),
        status: r.status.toLowerCase() as ExamStatus,
        publishedAt: r.publishedAt?.toISOString() ?? null,
        createdAt: r.createdAt.toISOString(),
      }));
    });
  }

  async findExamById(schoolId: string, examId: string): Promise<ExamDto | null> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const r = await tx.exam.findFirst({
        where: { id: examId, schoolId: verifiedSchoolId },
        include: {
          term: { select: { name: true } },
          schoolClass: { select: { name: true } },
          subject: { select: { name: true, code: true } },
        },
      });
      if (!r) return null;
      return {
        id: r.id,
        schoolId: r.schoolId,
        termId: r.termId,
        termName: r.term.name.toLowerCase() as TermName,
        classId: r.classId,
        className: r.schoolClass.name,
        subjectId: r.subjectId,
        subjectName: r.subject.name,
        subjectCode: r.subject.code,
        title: r.title,
        caMaxScore: toNum(r.caMaxScore),
        examMaxScore: toNum(r.examMaxScore),
        status: r.status.toLowerCase() as ExamStatus,
        publishedAt: r.publishedAt?.toISOString() ?? null,
        createdAt: r.createdAt.toISOString(),
      };
    });
  }

  async createExam(
    schoolId: string,
    input: {
      termId: string;
      classId: string;
      subjectId: string;
      title: string;
      caMaxScore: number;
      examMaxScore: number;
    },
  ): Promise<ExamDto> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const r = await tx.exam.create({
        data: {
          schoolId: verifiedSchoolId,
          termId: input.termId,
          classId: input.classId,
          subjectId: input.subjectId,
          title: input.title,
          caMaxScore: input.caMaxScore,
          examMaxScore: input.examMaxScore,
          status: PrismaExamStatus.OPEN,
        },
        include: {
          term: { select: { name: true } },
          schoolClass: { select: { name: true } },
          subject: { select: { name: true, code: true } },
        },
      });
      return {
        id: r.id,
        schoolId: r.schoolId,
        termId: r.termId,
        termName: r.term.name.toLowerCase() as TermName,
        classId: r.classId,
        className: r.schoolClass.name,
        subjectId: r.subjectId,
        subjectName: r.subject.name,
        subjectCode: r.subject.code,
        title: r.title,
        caMaxScore: toNum(r.caMaxScore),
        examMaxScore: toNum(r.examMaxScore),
        status: r.status.toLowerCase() as ExamStatus,
        publishedAt: r.publishedAt?.toISOString() ?? null,
        createdAt: r.createdAt.toISOString(),
      };
    });
  }

  async updateExamStatus(
    schoolId: string,
    examId: string,
    status: ExamStatus,
    actorUserId: string,
  ): Promise<ExamDto> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const existing = await tx.exam.findFirst({
        where: { id: examId, schoolId: verifiedSchoolId },
      });
      if (!existing) throw new Error('EXAM_NOT_FOUND');

      const r = await tx.exam.update({
        where: { id: existing.id },
        data: {
          status: status.toUpperCase() as PrismaExamStatus,
          ...(status === 'published'
            ? { publishedAt: new Date(), publishedByUserId: actorUserId }
            : {}),
        },
        include: {
          term: { select: { name: true } },
          schoolClass: { select: { name: true } },
          subject: { select: { name: true, code: true } },
        },
      });
      return {
        id: r.id,
        schoolId: r.schoolId,
        termId: r.termId,
        termName: r.term.name.toLowerCase() as TermName,
        classId: r.classId,
        className: r.schoolClass.name,
        subjectId: r.subjectId,
        subjectName: r.subject.name,
        subjectCode: r.subject.code,
        title: r.title,
        caMaxScore: toNum(r.caMaxScore),
        examMaxScore: toNum(r.examMaxScore),
        status: r.status.toLowerCase() as ExamStatus,
        publishedAt: r.publishedAt?.toISOString() ?? null,
        createdAt: r.createdAt.toISOString(),
      };
    });
  }

  async isTeacherAssignedToClassSubject(
    schoolId: string,
    userId: string,
    classId: string,
    subjectId: string,
  ): Promise<boolean> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const assignment = await tx.classSubjectAssignment.findFirst({
        where: {
          schoolId: verifiedSchoolId,
          classId,
          subjectId,
          teacher: { userId, schoolId: verifiedSchoolId },
        },
        select: { id: true },
      });
      return Boolean(assignment);
    });
  }

  async listScores(schoolId: string, examId: string): Promise<ExamScoreDto[]> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const rows = await tx.examScore.findMany({
        where: { schoolId: verifiedSchoolId, examId },
        include: {
          student: { select: { firstName: true, lastName: true, admissionNumber: true } },
        },
        orderBy: { student: { lastName: 'asc' } },
      });
      return rows.map((r) => ({
        id: r.id,
        schoolId: r.schoolId,
        examId: r.examId,
        studentId: r.studentId,
        studentName: `${r.student.firstName} ${r.student.lastName}`,
        admissionNumber: r.student.admissionNumber,
        caScore: toNum(r.caScore),
        examScore: toNum(r.examScore),
        totalScore: toNum(r.totalScore),
        gradeLabel: r.gradeLabel,
        remark: r.remark,
        enteredByUserId: r.enteredByUserId,
        updatedAt: r.updatedAt.toISOString(),
      }));
    });
  }

  async upsertScore(
    schoolId: string,
    input: {
      examId: string;
      studentId: string;
      caScore: number;
      examScore: number;
      totalScore: number;
      gradeLabel: string;
      remark: string;
      enteredByUserId: string;
    },
  ): Promise<ExamScoreDto> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const exam = await tx.exam.findFirst({
        where: { id: input.examId, schoolId: verifiedSchoolId },
        select: { id: true, classId: true },
      });
      if (!exam) {
        throw new Error('EXAM_NOT_FOUND');
      }
      const student = await tx.student.findFirst({
        where: { id: input.studentId, schoolId: verifiedSchoolId },
        select: { id: true, classId: true },
      });
      if (!student || student.classId !== exam.classId) {
        throw new Error('STUDENT_NOT_IN_CLASS');
      }
      const r = await tx.examScore.upsert({
        where: {
          schoolId_examId_studentId: {
            schoolId: verifiedSchoolId,
            examId: input.examId,
            studentId: input.studentId,
          },
        },
        update: {
          caScore: input.caScore,
          examScore: input.examScore,
          totalScore: input.totalScore,
          gradeLabel: input.gradeLabel,
          remark: input.remark,
          enteredByUserId: input.enteredByUserId,
        },
        create: {
          schoolId: verifiedSchoolId,
          examId: input.examId,
          studentId: input.studentId,
          caScore: input.caScore,
          examScore: input.examScore,
          totalScore: input.totalScore,
          gradeLabel: input.gradeLabel,
          remark: input.remark,
          enteredByUserId: input.enteredByUserId,
        },
        include: {
          student: { select: { firstName: true, lastName: true, admissionNumber: true } },
        },
      });
      return {
        id: r.id,
        schoolId: r.schoolId,
        examId: r.examId,
        studentId: r.studentId,
        studentName: `${r.student.firstName} ${r.student.lastName}`,
        admissionNumber: r.student.admissionNumber,
        caScore: toNum(r.caScore),
        examScore: toNum(r.examScore),
        totalScore: toNum(r.totalScore),
        gradeLabel: r.gradeLabel,
        remark: r.remark,
        enteredByUserId: r.enteredByUserId,
        updatedAt: r.updatedAt.toISOString(),
      };
    });
  }

  async saveReportCardRemark(
    schoolId: string,
    input: {
      termId: string;
      studentId: string;
      classTeacherRemark?: string;
      headteacherRemark?: string;
      nextTermBegins?: string;
    },
  ): Promise<void> {
    await withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      await tx.reportCardRemark.upsert({
        where: {
          schoolId_termId_studentId: {
            schoolId: verifiedSchoolId,
            termId: input.termId,
            studentId: input.studentId,
          },
        },
        update: {
          ...(input.classTeacherRemark !== undefined
            ? { classTeacherRemark: input.classTeacherRemark || null }
            : {}),
          ...(input.headteacherRemark !== undefined
            ? { headteacherRemark: input.headteacherRemark || null }
            : {}),
          ...(input.nextTermBegins !== undefined
            ? {
                nextTermBegins: input.nextTermBegins
                  ? new Date(`${input.nextTermBegins}T00:00:00.000Z`)
                  : null,
              }
            : {}),
        },
        create: {
          schoolId: verifiedSchoolId,
          termId: input.termId,
          studentId: input.studentId,
          classTeacherRemark: input.classTeacherRemark ?? null,
          headteacherRemark: input.headteacherRemark ?? null,
          nextTermBegins: input.nextTermBegins
            ? new Date(`${input.nextTermBegins}T00:00:00.000Z`)
            : null,
        },
      });
    });
  }

  async buildReportCard(
    schoolId: string,
    studentId: string,
    termId: string,
    publishedOnly: boolean,
  ): Promise<ReportCardDto | null> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const student = await tx.student.findFirst({
        where: { id: studentId, schoolId: verifiedSchoolId },
        include: {
          school: { select: { name: true } },
          schoolClass: { select: { name: true } },
        },
      });
      if (!student) return null;

      const term = await tx.academicTerm.findFirst({
        where: { id: termId, schoolId: verifiedSchoolId },
        include: { academicYear: { select: { label: true } } },
      });
      if (!term) return null;

      const scores = await tx.examScore.findMany({
        where: {
          schoolId: verifiedSchoolId,
          studentId,
          exam: {
            schoolId: verifiedSchoolId,
            termId,
            ...(publishedOnly ? { status: PrismaExamStatus.PUBLISHED } : {}),
          },
        },
        include: {
          exam: {
            include: {
              subject: { select: { name: true, code: true } },
            },
          },
        },
        orderBy: { exam: { subject: { name: 'asc' } } },
      });

      const classScores = await tx.examScore.findMany({
        where: {
          schoolId: verifiedSchoolId,
          exam: {
            schoolId: verifiedSchoolId,
            termId,
            classId: student.classId,
            ...(publishedOnly ? { status: PrismaExamStatus.PUBLISHED } : {}),
          },
        },
        select: { studentId: true, totalScore: true },
      });

      const totalsByStudent = new Map<string, number>();
      for (const row of classScores) {
        totalsByStudent.set(
          row.studentId,
          roundMoney((totalsByStudent.get(row.studentId) ?? 0) + toNum(row.totalScore)),
        );
      }
      const ranked = Array.from(totalsByStudent.entries()).sort((a, b) => b[1] - a[1]);
      const posIndex = ranked.findIndex(([id]) => id === studentId);
      const classPosition = posIndex >= 0 ? posIndex + 1 : null;

      const classSize = await tx.student.count({
        where: { schoolId: verifiedSchoolId, classId: student.classId },
      });

      const remark = await tx.reportCardRemark.findUnique({
        where: {
          schoolId_termId_studentId: {
            schoolId: verifiedSchoolId,
            termId,
            studentId,
          },
        },
      });

      const subjects = scores.map((s) => ({
        examId: s.examId,
        subjectName: s.exam.subject.name,
        subjectCode: s.exam.subject.code,
        caScore: toNum(s.caScore),
        examScore: toNum(s.examScore),
        totalScore: toNum(s.totalScore),
        maxPossible: roundMoney(toNum(s.exam.caMaxScore) + toNum(s.exam.examMaxScore)),
        gradeLabel: s.gradeLabel,
        remark: s.remark,
      }));

      const totalScore = roundMoney(subjects.reduce((acc, s) => acc + s.totalScore, 0));
      const averageScore = subjects.length > 0 ? roundMoney(totalScore / subjects.length) : 0;

      return {
        schoolId,
        studentId: student.id,
        admissionNumber: student.admissionNumber,
        studentName: `${student.firstName} ${student.lastName}`,
        classId: student.classId,
        className: student.schoolClass.name,
        schoolName: student.school.name,
        termId: term.id,
        termName: term.name.toLowerCase() as TermName,
        academicYearLabel: term.academicYear.label,
        subjects,
        totalScore,
        averageScore,
        classPosition,
        classSize,
        classTeacherRemark: remark?.classTeacherRemark ?? null,
        headteacherRemark: remark?.headteacherRemark ?? null,
        nextTermBegins: remark?.nextTermBegins
          ? remark.nextTermBegins.toISOString().slice(0, 10)
          : null,
      };
    });
  }
}
