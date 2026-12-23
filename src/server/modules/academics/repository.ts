import { TermName as PrismaTermName } from '@prisma/client';
import type {
  AcademicTermDto,
  AcademicYearDto,
  ClassSubjectAssignmentDto,
  SchoolClassDto,
  SubjectDto,
  TermName,
} from '../../../shared/domainTypes.ts';
import { withTenantTransaction } from '../../db/prisma.ts';

function toIsoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function mapTermName(t: PrismaTermName): TermName {
  return t.toLowerCase() as TermName;
}

function toPrismaTermName(t: TermName): PrismaTermName {
  return t.toUpperCase() as PrismaTermName;
}

export interface AcademicsRepository {
  listYears(schoolId: string): Promise<AcademicYearDto[]>;
  createYear(
    schoolId: string,
    input: { label: string; startDate: string; endDate: string; isCurrent?: boolean },
  ): Promise<AcademicYearDto>;
  listTerms(schoolId: string): Promise<AcademicTermDto[]>;
  createTerm(
    schoolId: string,
    input: { academicYearId: string; name: TermName; startDate: string; endDate: string; isCurrent?: boolean },
  ): Promise<AcademicTermDto>;
  listClasses(schoolId: string): Promise<SchoolClassDto[]>;
  createClass(
    schoolId: string,
    input: { name: string; level: string; stream?: string; capacity?: number },
  ): Promise<SchoolClassDto>;
  listSubjects(schoolId: string): Promise<SubjectDto[]>;
  createSubject(
    schoolId: string,
    input: { code: string; name: string; isCore?: boolean },
  ): Promise<SubjectDto>;
  listAssignments(schoolId: string, filter?: { teacherUserId?: string }): Promise<ClassSubjectAssignmentDto[]>;
  createAssignment(
    schoolId: string,
    input: { classId: string; subjectId: string; teacherId: string },
  ): Promise<ClassSubjectAssignmentDto>;
}

export class PrismaAcademicsRepository implements AcademicsRepository {
  async listYears(schoolId: string): Promise<AcademicYearDto[]> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const rows = await tx.academicYear.findMany({
        where: { schoolId: verifiedSchoolId },
        orderBy: { startDate: 'desc' },
      });
      return rows.map((r) => ({
        id: r.id,
        schoolId: r.schoolId,
        label: r.label,
        startDate: toIsoDate(r.startDate),
        endDate: toIsoDate(r.endDate),
        isCurrent: r.isCurrent,
        createdAt: r.createdAt.toISOString(),
      }));
    });
  }

  async createYear(
    schoolId: string,
    input: { label: string; startDate: string; endDate: string; isCurrent?: boolean },
  ): Promise<AcademicYearDto> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      if (input.isCurrent) {
        await tx.academicYear.updateMany({
          where: { schoolId: verifiedSchoolId, isCurrent: true },
          data: { isCurrent: false },
        });
      }
      const r = await tx.academicYear.create({
        data: {
          schoolId: verifiedSchoolId,
          label: input.label,
          startDate: new Date(`${input.startDate}T00:00:00.000Z`),
          endDate: new Date(`${input.endDate}T00:00:00.000Z`),
          isCurrent: Boolean(input.isCurrent),
        },
      });
      return {
        id: r.id,
        schoolId: r.schoolId,
        label: r.label,
        startDate: toIsoDate(r.startDate),
        endDate: toIsoDate(r.endDate),
        isCurrent: r.isCurrent,
        createdAt: r.createdAt.toISOString(),
      };
    });
  }

  async listTerms(schoolId: string): Promise<AcademicTermDto[]> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const rows = await tx.academicTerm.findMany({
        where: { schoolId: verifiedSchoolId },
        include: { academicYear: { select: { label: true } } },
        orderBy: { startDate: 'desc' },
      });
      return rows.map((r) => ({
        id: r.id,
        schoolId: r.schoolId,
        academicYearId: r.academicYearId,
        academicYearLabel: r.academicYear.label,
        name: mapTermName(r.name),
        startDate: toIsoDate(r.startDate),
        endDate: toIsoDate(r.endDate),
        isCurrent: r.isCurrent,
        createdAt: r.createdAt.toISOString(),
      }));
    });
  }

  async createTerm(
    schoolId: string,
    input: { academicYearId: string; name: TermName; startDate: string; endDate: string; isCurrent?: boolean },
  ): Promise<AcademicTermDto> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      if (input.isCurrent) {
        await tx.academicTerm.updateMany({
          where: { schoolId: verifiedSchoolId, isCurrent: true },
          data: { isCurrent: false },
        });
      }
      const r = await tx.academicTerm.create({
        data: {
          schoolId: verifiedSchoolId,
          academicYearId: input.academicYearId,
          name: toPrismaTermName(input.name),
          startDate: new Date(`${input.startDate}T00:00:00.000Z`),
          endDate: new Date(`${input.endDate}T00:00:00.000Z`),
          isCurrent: Boolean(input.isCurrent),
        },
        include: { academicYear: { select: { label: true } } },
      });
      return {
        id: r.id,
        schoolId: r.schoolId,
        academicYearId: r.academicYearId,
        academicYearLabel: r.academicYear.label,
        name: mapTermName(r.name),
        startDate: toIsoDate(r.startDate),
        endDate: toIsoDate(r.endDate),
        isCurrent: r.isCurrent,
        createdAt: r.createdAt.toISOString(),
      };
    });
  }

  async listClasses(schoolId: string): Promise<SchoolClassDto[]> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const rows = await tx.schoolClass.findMany({
        where: { schoolId: verifiedSchoolId },
        include: { _count: { select: { students: true } } },
        orderBy: [{ level: 'asc' }, { name: 'asc' }],
      });
      return rows.map((r) => ({
        id: r.id,
        schoolId: r.schoolId,
        name: r.name,
        level: r.level,
        stream: r.stream,
        capacity: r.capacity,
        studentCount: r._count.students,
        createdAt: r.createdAt.toISOString(),
      }));
    });
  }

  async createClass(
    schoolId: string,
    input: { name: string; level: string; stream?: string; capacity?: number },
  ): Promise<SchoolClassDto> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const r = await tx.schoolClass.create({
        data: {
          schoolId: verifiedSchoolId,
          name: input.name,
          level: input.level,
          stream: input.stream ?? null,
          capacity: input.capacity ?? null,
        },
      });
      return {
        id: r.id,
        schoolId: r.schoolId,
        name: r.name,
        level: r.level,
        stream: r.stream,
        capacity: r.capacity,
        studentCount: 0,
        createdAt: r.createdAt.toISOString(),
      };
    });
  }

  async listSubjects(schoolId: string): Promise<SubjectDto[]> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const rows = await tx.subject.findMany({
        where: { schoolId: verifiedSchoolId },
        orderBy: { name: 'asc' },
      });
      return rows.map((r) => ({
        id: r.id,
        schoolId: r.schoolId,
        code: r.code,
        name: r.name,
        isCore: r.isCore,
        createdAt: r.createdAt.toISOString(),
      }));
    });
  }

  async createSubject(
    schoolId: string,
    input: { code: string; name: string; isCore?: boolean },
  ): Promise<SubjectDto> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const r = await tx.subject.create({
        data: {
          schoolId: verifiedSchoolId,
          code: input.code,
          name: input.name,
          isCore: input.isCore ?? true,
        },
      });
      return {
        id: r.id,
        schoolId: r.schoolId,
        code: r.code,
        name: r.name,
        isCore: r.isCore,
        createdAt: r.createdAt.toISOString(),
      };
    });
  }

  async listAssignments(
    schoolId: string,
    filter?: { teacherUserId?: string },
  ): Promise<ClassSubjectAssignmentDto[]> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const rows = await tx.classSubjectAssignment.findMany({
        where: {
          schoolId: verifiedSchoolId,
          ...(filter?.teacherUserId
            ? { teacher: { userId: filter.teacherUserId, schoolId: verifiedSchoolId } }
            : {}),
        },
        include: {
          schoolClass: { select: { name: true } },
          subject: { select: { name: true, code: true } },
          teacher: { select: { fullName: true } },
        },
        orderBy: { createdAt: 'desc' },
      });
      return rows.map((r) => ({
        id: r.id,
        schoolId: r.schoolId,
        classId: r.classId,
        className: r.schoolClass.name,
        subjectId: r.subjectId,
        subjectName: r.subject.name,
        subjectCode: r.subject.code,
        teacherId: r.teacherId,
        teacherName: r.teacher.fullName,
        createdAt: r.createdAt.toISOString(),
      }));
    });
  }

  async createAssignment(
    schoolId: string,
    input: { classId: string; subjectId: string; teacherId: string },
  ): Promise<ClassSubjectAssignmentDto> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const r = await tx.classSubjectAssignment.create({
        data: {
          schoolId: verifiedSchoolId,
          classId: input.classId,
          subjectId: input.subjectId,
          teacherId: input.teacherId,
        },
        include: {
          schoolClass: { select: { name: true } },
          subject: { select: { name: true, code: true } },
          teacher: { select: { fullName: true } },
        },
      });
      return {
        id: r.id,
        schoolId: r.schoolId,
        classId: r.classId,
        className: r.schoolClass.name,
        subjectId: r.subjectId,
        subjectName: r.subject.name,
        subjectCode: r.subject.code,
        teacherId: r.teacherId,
        teacherName: r.teacher.fullName,
        createdAt: r.createdAt.toISOString(),
      };
    });
  }
}
