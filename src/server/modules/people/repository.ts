import {
  Gender as PrismaGender,
  StaffStatus as PrismaStaffStatus,
  StudentStatus as PrismaStudentStatus,
} from '@prisma/client';
import type {
  Gender,
  GuardianDto,
  StaffStatus,
  StudentDto,
  StudentGuardianLinkDto,
  StudentStatus,
  TeacherProfileDto,
} from '../../../shared/domainTypes.ts';
import { withTenantTransaction } from '../../db/prisma.ts';
import { buildTenantPhotoKey } from '../storage/index.ts';

function toIsoDate(d: Date | null): string | null {
  return d ? d.toISOString().slice(0, 10) : null;
}

export interface PeopleRepository {
  listTeachers(schoolId: string): Promise<TeacherProfileDto[]>;
  createTeacher(
    schoolId: string,
    input: {
      staffCode: string;
      fullName: string;
      email?: string;
      phone?: string;
      qualification?: string;
      userId?: string;
      status?: StaffStatus;
    },
  ): Promise<TeacherProfileDto>;
  listStudents(schoolId: string, filter?: { classId?: string }): Promise<StudentDto[]>;
  createStudent(
    schoolId: string,
    input: {
      admissionNumber: string;
      firstName: string;
      lastName: string;
      gender: Gender;
      dateOfBirth?: string;
      classId: string;
      house?: string;
      status?: StudentStatus;
    },
  ): Promise<StudentDto>;
  listGuardians(schoolId: string): Promise<GuardianDto[]>;
  createGuardian(
    schoolId: string,
    input: { fullName: string; phone: string; email?: string; occupation?: string; userId?: string },
  ): Promise<GuardianDto>;
  linkStudentGuardian(
    schoolId: string,
    input: { studentId: string; guardianId: string; relationship: string; isPrimary?: boolean },
  ): Promise<StudentGuardianLinkDto>;
  listGuardianLinks(schoolId: string): Promise<StudentGuardianLinkDto[]>;
  listWardsForGuardianUser(schoolId: string, userId: string): Promise<StudentDto[]>;
}

export class PrismaPeopleRepository implements PeopleRepository {
  async listTeachers(schoolId: string): Promise<TeacherProfileDto[]> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const rows = await tx.teacherProfile.findMany({
        where: { schoolId: verifiedSchoolId },
        orderBy: { fullName: 'asc' },
      });
      return rows.map((r) => ({
        id: r.id,
        schoolId: r.schoolId,
        userId: r.userId,
        staffCode: r.staffCode,
        fullName: r.fullName,
        email: r.email,
        phone: r.phone,
        qualification: r.qualification,
        photoObjectKey: r.photoObjectKey,
        status: r.status.toLowerCase() as StaffStatus,
        createdAt: r.createdAt.toISOString(),
      }));
    });
  }

  async createTeacher(
    schoolId: string,
    input: {
      staffCode: string;
      fullName: string;
      email?: string;
      phone?: string;
      qualification?: string;
      userId?: string;
      status?: StaffStatus;
    },
  ): Promise<TeacherProfileDto> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const r = await tx.teacherProfile.create({
        data: {
          schoolId: verifiedSchoolId,
          staffCode: input.staffCode,
          fullName: input.fullName,
          email: input.email ?? null,
          phone: input.phone ?? null,
          qualification: input.qualification ?? null,
          userId: input.userId ?? null,
          status: (input.status ?? 'active').toUpperCase() as PrismaStaffStatus,
        },
      });
      const photoObjectKey = buildTenantPhotoKey(verifiedSchoolId, 'teacher', r.id, 'jpg');
      return {
        id: r.id,
        schoolId: r.schoolId,
        userId: r.userId,
        staffCode: r.staffCode,
        fullName: r.fullName,
        email: r.email,
        phone: r.phone,
        qualification: r.qualification,
        photoObjectKey: r.photoObjectKey ?? photoObjectKey,
        status: r.status.toLowerCase() as StaffStatus,
        createdAt: r.createdAt.toISOString(),
      };
    });
  }

  async listStudents(schoolId: string, filter?: { classId?: string }): Promise<StudentDto[]> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const rows = await tx.student.findMany({
        where: {
          schoolId: verifiedSchoolId,
          ...(filter?.classId ? { classId: filter.classId } : {}),
        },
        include: { schoolClass: { select: { name: true } } },
        orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
      });
      return rows.map((r) => ({
        id: r.id,
        schoolId: r.schoolId,
        admissionNumber: r.admissionNumber,
        firstName: r.firstName,
        lastName: r.lastName,
        fullName: `${r.firstName} ${r.lastName}`,
        gender: r.gender.toLowerCase() as Gender,
        dateOfBirth: toIsoDate(r.dateOfBirth),
        classId: r.classId,
        className: r.schoolClass.name,
        house: r.house,
        photoObjectKey: r.photoObjectKey,
        status: r.status.toLowerCase() as StudentStatus,
        createdAt: r.createdAt.toISOString(),
      }));
    });
  }

  async createStudent(
    schoolId: string,
    input: {
      admissionNumber: string;
      firstName: string;
      lastName: string;
      gender: Gender;
      dateOfBirth?: string;
      classId: string;
      house?: string;
      status?: StudentStatus;
    },
  ): Promise<StudentDto> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const r = await tx.student.create({
        data: {
          schoolId: verifiedSchoolId,
          admissionNumber: input.admissionNumber,
          firstName: input.firstName,
          lastName: input.lastName,
          gender: input.gender.toUpperCase() as PrismaGender,
          dateOfBirth: input.dateOfBirth ? new Date(`${input.dateOfBirth}T00:00:00.000Z`) : null,
          classId: input.classId,
          house: input.house ?? null,
          status: (input.status ?? 'active').toUpperCase() as PrismaStudentStatus,
        },
        include: { schoolClass: { select: { name: true } } },
      });
      const photoObjectKey = buildTenantPhotoKey(verifiedSchoolId, 'student', r.id, 'jpg');
      return {
        id: r.id,
        schoolId: r.schoolId,
        admissionNumber: r.admissionNumber,
        firstName: r.firstName,
        lastName: r.lastName,
        fullName: `${r.firstName} ${r.lastName}`,
        gender: r.gender.toLowerCase() as Gender,
        dateOfBirth: toIsoDate(r.dateOfBirth),
        classId: r.classId,
        className: r.schoolClass.name,
        house: r.house,
        photoObjectKey: r.photoObjectKey ?? photoObjectKey,
        status: r.status.toLowerCase() as StudentStatus,
        createdAt: r.createdAt.toISOString(),
      };
    });
  }

  async listGuardians(schoolId: string): Promise<GuardianDto[]> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const rows = await tx.guardian.findMany({
        where: { schoolId: verifiedSchoolId },
        orderBy: { fullName: 'asc' },
      });
      return rows.map((r) => ({
        id: r.id,
        schoolId: r.schoolId,
        userId: r.userId,
        fullName: r.fullName,
        email: r.email,
        phone: r.phone,
        occupation: r.occupation,
        createdAt: r.createdAt.toISOString(),
      }));
    });
  }

  async createGuardian(
    schoolId: string,
    input: { fullName: string; phone: string; email?: string; occupation?: string; userId?: string },
  ): Promise<GuardianDto> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const r = await tx.guardian.create({
        data: {
          schoolId: verifiedSchoolId,
          fullName: input.fullName,
          phone: input.phone,
          email: input.email ?? null,
          occupation: input.occupation ?? null,
          userId: input.userId ?? null,
        },
      });
      return {
        id: r.id,
        schoolId: r.schoolId,
        userId: r.userId,
        fullName: r.fullName,
        email: r.email,
        phone: r.phone,
        occupation: r.occupation,
        createdAt: r.createdAt.toISOString(),
      };
    });
  }

  async linkStudentGuardian(
    schoolId: string,
    input: { studentId: string; guardianId: string; relationship: string; isPrimary?: boolean },
  ): Promise<StudentGuardianLinkDto> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const r = await tx.studentGuardianLink.create({
        data: {
          schoolId: verifiedSchoolId,
          studentId: input.studentId,
          guardianId: input.guardianId,
          relationship: input.relationship,
          isPrimary: Boolean(input.isPrimary),
        },
        include: {
          student: { select: { firstName: true, lastName: true } },
          guardian: { select: { fullName: true, phone: true } },
        },
      });
      return {
        id: r.id,
        schoolId: r.schoolId,
        studentId: r.studentId,
        studentName: `${r.student.firstName} ${r.student.lastName}`,
        guardianId: r.guardianId,
        guardianName: r.guardian.fullName,
        guardianPhone: r.guardian.phone,
        relationship: r.relationship,
        isPrimary: r.isPrimary,
        createdAt: r.createdAt.toISOString(),
      };
    });
  }

  async listGuardianLinks(schoolId: string): Promise<StudentGuardianLinkDto[]> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const rows = await tx.studentGuardianLink.findMany({
        where: { schoolId: verifiedSchoolId },
        include: {
          student: { select: { firstName: true, lastName: true } },
          guardian: { select: { fullName: true, phone: true } },
        },
        orderBy: { createdAt: 'desc' },
      });
      return rows.map((r) => ({
        id: r.id,
        schoolId: r.schoolId,
        studentId: r.studentId,
        studentName: `${r.student.firstName} ${r.student.lastName}`,
        guardianId: r.guardianId,
        guardianName: r.guardian.fullName,
        guardianPhone: r.guardian.phone,
        relationship: r.relationship,
        isPrimary: r.isPrimary,
        createdAt: r.createdAt.toISOString(),
      }));
    });
  }

  async listWardsForGuardianUser(schoolId: string, userId: string): Promise<StudentDto[]> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const links = await tx.studentGuardianLink.findMany({
        where: {
          schoolId: verifiedSchoolId,
          guardian: { userId, schoolId: verifiedSchoolId },
        },
        include: {
          student: {
            include: { schoolClass: { select: { name: true } } },
          },
        },
      });
      return links.map(({ student: r }) => ({
        id: r.id,
        schoolId: r.schoolId,
        admissionNumber: r.admissionNumber,
        firstName: r.firstName,
        lastName: r.lastName,
        fullName: `${r.firstName} ${r.lastName}`,
        gender: r.gender.toLowerCase() as Gender,
        dateOfBirth: toIsoDate(r.dateOfBirth),
        classId: r.classId,
        className: r.schoolClass.name,
        house: r.house,
        photoObjectKey: r.photoObjectKey,
        status: r.status.toLowerCase() as StudentStatus,
        createdAt: r.createdAt.toISOString(),
      }));
    });
  }
}
