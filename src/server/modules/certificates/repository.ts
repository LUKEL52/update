import {
  AwardCategory as PrismaAwardCategory,
  CertificateStatus as PrismaCertificateStatus,
} from '@prisma/client';
import type {
  AwardCategory,
  AwardDefinitionDto,
  CertificateStatus,
  StudentCertificateDto,
} from '../../../shared/phase6Types.ts';
import { withTenantTransaction } from '../../db/prisma.ts';

function makeCertNumber(): string {
  const year = new Date().getUTCFullYear();
  const suffix = Math.floor(100000 + Math.random() * 900000);
  return `CERT-${year}-${suffix}`;
}

export interface CertificatesRepository {
  listAwards(schoolId: string): Promise<AwardDefinitionDto[]>;
  createAward(
    schoolId: string,
    input: { name: string; category: AwardCategory; description?: string },
  ): Promise<AwardDefinitionDto>;
  listCertificates(
    schoolId: string,
    filter?: { studentId?: string; studentIds?: string[]; issuedOnly?: boolean },
  ): Promise<StudentCertificateDto[]>;
  issueCertificate(
    schoolId: string,
    input: {
      studentId: string;
      termId: string;
      awardId?: string;
      title: string;
      category: AwardCategory;
      citation?: string;
      issuedByUserId: string;
    },
  ): Promise<StudentCertificateDto>;
  revokeCertificate(
    schoolId: string,
    certificateId: string,
    actorUserId: string,
    reason: string,
  ): Promise<StudentCertificateDto>;
}

export class PrismaCertificatesRepository implements CertificatesRepository {
  async listAwards(schoolId: string): Promise<AwardDefinitionDto[]> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const rows = await tx.awardDefinition.findMany({
        where: { schoolId: verifiedSchoolId },
        orderBy: { name: 'asc' },
      });
      return rows.map((r) => ({
        id: r.id,
        schoolId: r.schoolId,
        name: r.name,
        category: r.category.toLowerCase() as AwardCategory,
        description: r.description,
        createdAt: r.createdAt.toISOString(),
      }));
    });
  }

  async createAward(
    schoolId: string,
    input: { name: string; category: AwardCategory; description?: string },
  ): Promise<AwardDefinitionDto> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const r = await tx.awardDefinition.create({
        data: {
          schoolId: verifiedSchoolId,
          name: input.name,
          category: input.category.toUpperCase() as PrismaAwardCategory,
          description: input.description ?? null,
        },
      });
      return {
        id: r.id,
        schoolId: r.schoolId,
        name: r.name,
        category: r.category.toLowerCase() as AwardCategory,
        description: r.description,
        createdAt: r.createdAt.toISOString(),
      };
    });
  }

  async listCertificates(
    schoolId: string,
    filter?: { studentId?: string; studentIds?: string[]; issuedOnly?: boolean },
  ): Promise<StudentCertificateDto[]> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      if (filter?.studentIds && filter.studentIds.length === 0) return [];
      const rows = await tx.studentCertificate.findMany({
        where: {
          schoolId: verifiedSchoolId,
          ...(filter?.studentId ? { studentId: filter.studentId } : {}),
          ...(filter?.studentIds ? { studentId: { in: filter.studentIds } } : {}),
          ...(filter?.issuedOnly ? { status: PrismaCertificateStatus.ISSUED } : {}),
        },
        include: {
          school: { select: { name: true } },
          student: { select: { firstName: true, lastName: true, admissionNumber: true } },
          term: { include: { academicYear: { select: { label: true } } } },
          award: { select: { name: true } },
        },
        orderBy: { issuedAt: 'desc' },
      });
      return rows.map((r) => ({
        id: r.id,
        schoolId: r.schoolId,
        schoolName: r.school.name,
        studentId: r.studentId,
        studentName: `${r.student.firstName} ${r.student.lastName}`,
        admissionNumber: r.student.admissionNumber,
        termId: r.termId,
        termName: r.term.name.toLowerCase(),
        academicYearLabel: r.term.academicYear.label,
        awardId: r.awardId,
        awardName: r.award?.name ?? null,
        certificateNumber: r.certificateNumber,
        title: r.title,
        category: r.category.toLowerCase() as AwardCategory,
        citation: r.citation,
        status: r.status.toLowerCase() as CertificateStatus,
        issuedAt: r.issuedAt.toISOString(),
        issuedByUserId: r.issuedByUserId,
        revokedAt: r.revokedAt?.toISOString() ?? null,
        revocationReason: r.revocationReason,
      }));
    });
  }

  async issueCertificate(
    schoolId: string,
    input: {
      studentId: string;
      termId: string;
      awardId?: string;
      title: string;
      category: AwardCategory;
      citation?: string;
      issuedByUserId: string;
    },
  ): Promise<StudentCertificateDto> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const r = await tx.studentCertificate.create({
        data: {
          schoolId: verifiedSchoolId,
          studentId: input.studentId,
          termId: input.termId,
          awardId: input.awardId ?? null,
          certificateNumber: makeCertNumber(),
          title: input.title,
          category: input.category.toUpperCase() as PrismaAwardCategory,
          citation: input.citation ?? null,
          status: PrismaCertificateStatus.ISSUED,
          issuedByUserId: input.issuedByUserId,
        },
        include: {
          school: { select: { name: true } },
          student: { select: { firstName: true, lastName: true, admissionNumber: true } },
          term: { include: { academicYear: { select: { label: true } } } },
          award: { select: { name: true } },
        },
      });
      return {
        id: r.id,
        schoolId: r.schoolId,
        schoolName: r.school.name,
        studentId: r.studentId,
        studentName: `${r.student.firstName} ${r.student.lastName}`,
        admissionNumber: r.student.admissionNumber,
        termId: r.termId,
        termName: r.term.name.toLowerCase(),
        academicYearLabel: r.term.academicYear.label,
        awardId: r.awardId,
        awardName: r.award?.name ?? null,
        certificateNumber: r.certificateNumber,
        title: r.title,
        category: r.category.toLowerCase() as AwardCategory,
        citation: r.citation,
        status: r.status.toLowerCase() as CertificateStatus,
        issuedAt: r.issuedAt.toISOString(),
        issuedByUserId: r.issuedByUserId,
        revokedAt: r.revokedAt?.toISOString() ?? null,
        revocationReason: r.revocationReason,
      };
    });
  }

  async revokeCertificate(
    schoolId: string,
    certificateId: string,
    actorUserId: string,
    reason: string,
  ): Promise<StudentCertificateDto> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const existing = await tx.studentCertificate.findFirst({
        where: { schoolId: verifiedSchoolId, id: certificateId },
      });
      if (!existing) throw new Error('CERTIFICATE_NOT_FOUND');
      if (existing.status === PrismaCertificateStatus.REVOKED) {
        throw new Error('ALREADY_REVOKED');
      }
      const r = await tx.studentCertificate.update({
        where: { id: existing.id },
        data: {
          status: PrismaCertificateStatus.REVOKED,
          revokedAt: new Date(),
          revokedByUserId: actorUserId,
          revocationReason: reason,
        },
        include: {
          school: { select: { name: true } },
          student: { select: { firstName: true, lastName: true, admissionNumber: true } },
          term: { include: { academicYear: { select: { label: true } } } },
          award: { select: { name: true } },
        },
      });
      return {
        id: r.id,
        schoolId: r.schoolId,
        schoolName: r.school.name,
        studentId: r.studentId,
        studentName: `${r.student.firstName} ${r.student.lastName}`,
        admissionNumber: r.student.admissionNumber,
        termId: r.termId,
        termName: r.term.name.toLowerCase(),
        academicYearLabel: r.term.academicYear.label,
        awardId: r.awardId,
        awardName: r.award?.name ?? null,
        certificateNumber: r.certificateNumber,
        title: r.title,
        category: r.category.toLowerCase() as AwardCategory,
        citation: r.citation,
        status: r.status.toLowerCase() as CertificateStatus,
        issuedAt: r.issuedAt.toISOString(),
        issuedByUserId: r.issuedByUserId,
        revokedAt: r.revokedAt?.toISOString() ?? null,
        revocationReason: r.revocationReason,
      };
    });
  }
}
