import { MembershipScope, MembershipStatus } from '@prisma/client';
import type {
  MembershipStatus as DomainMembershipStatus,
  RoleKey,
  SchoolMembershipWithUserDto,
  SchoolRecordDto,
  SchoolStatus,
} from '../../../shared/types.ts';
import { getPrismaClient, withTenantTransaction } from '../../db/prisma.ts';
import {
  mapDomainRoleToPrisma,
  mapDomainSchoolStatus,
  mapPrismaMembershipScope,
  mapPrismaMembershipStatus,
  mapPrismaRoleToDomain,
  mapPrismaSchoolStatus,
} from '../auth/repository.ts';

export interface SchoolRepository {
  listSchools(): Promise<SchoolRecordDto[]>;
  findSchoolById(schoolId: string): Promise<SchoolRecordDto | null>;
  findSchoolByCode(code: string): Promise<SchoolRecordDto | null>;
  createSchool(input: {
    code: string;
    name: string;
    region: string;
    contactEmail: string;
    phone?: string;
    address?: string;
  }): Promise<SchoolRecordDto>;
  updateSchoolStatus(schoolId: string, status: SchoolStatus): Promise<SchoolRecordDto>;
  updateSchoolSettings(
    schoolId: string,
    input: {
      name: string;
      region: string;
      contactEmail: string;
      phone?: string;
      address?: string;
    },
  ): Promise<SchoolRecordDto>;
  listSchoolMemberships(schoolId: string): Promise<SchoolMembershipWithUserDto[]>;
  findSchoolMembershipById(
    schoolId: string,
    membershipId: string,
  ): Promise<SchoolMembershipWithUserDto | null>;
  createOrAttachSchoolMembership(input: {
    schoolId: string;
    email: string;
    fullName: string;
    roleKeys: RoleKey[];
    passwordHash: string | null;
    status: DomainMembershipStatus;
  }): Promise<SchoolMembershipWithUserDto>;
  updateSchoolMembershipStatus(
    schoolId: string,
    membershipId: string,
    status: DomainMembershipStatus,
  ): Promise<SchoolMembershipWithUserDto>;
}

function mapSchool(row: {
  id: string;
  code: string;
  name: string;
  region: string;
  contactEmail: string | null;
  phone: string | null;
  address: string | null;
  status: Parameters<typeof mapPrismaSchoolStatus>[0];
  createdAt: Date;
  updatedAt: Date;
}): SchoolRecordDto {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    region: row.region,
    contactEmail: row.contactEmail,
    phone: row.phone,
    address: row.address,
    status: mapPrismaSchoolStatus(row.status),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class PrismaSchoolRepository implements SchoolRepository {
  async listSchools(): Promise<SchoolRecordDto[]> {
    const prisma = getPrismaClient();
    const rows = await prisma.school.findMany({ orderBy: { createdAt: 'desc' } });
    return rows.map(mapSchool);
  }

  async findSchoolById(schoolId: string): Promise<SchoolRecordDto | null> {
    const prisma = getPrismaClient();
    const row = await prisma.school.findUnique({ where: { id: schoolId } });
    return row ? mapSchool(row) : null;
  }

  async findSchoolByCode(code: string): Promise<SchoolRecordDto | null> {
    const prisma = getPrismaClient();
    const row = await prisma.school.findUnique({ where: { code } });
    return row ? mapSchool(row) : null;
  }

  async createSchool(input: {
    code: string;
    name: string;
    region: string;
    contactEmail: string;
    phone?: string;
    address?: string;
  }): Promise<SchoolRecordDto> {
    const prisma = getPrismaClient();
    const row = await prisma.school.create({
      data: {
        code: input.code,
        name: input.name,
        region: input.region,
        contactEmail: input.contactEmail,
        phone: input.phone ?? null,
        address: input.address ?? null,
      },
    });
    return mapSchool(row);
  }

  async updateSchoolStatus(schoolId: string, status: SchoolStatus): Promise<SchoolRecordDto> {
    const prisma = getPrismaClient();
    const row = await prisma.school.update({
      where: { id: schoolId },
      data: { status: mapDomainSchoolStatus(status) },
    });
    return mapSchool(row);
  }

  async updateSchoolSettings(
    schoolId: string,
    input: {
      name: string;
      region: string;
      contactEmail: string;
      phone?: string;
      address?: string;
    },
  ): Promise<SchoolRecordDto> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const row = await tx.school.update({
        where: { id: verifiedSchoolId },
        data: {
          name: input.name,
          region: input.region,
          contactEmail: input.contactEmail,
          phone: input.phone ?? null,
          address: input.address ?? null,
        },
      });
      return mapSchool(row);
    });
  }

  async listSchoolMemberships(schoolId: string): Promise<SchoolMembershipWithUserDto[]> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const rows = await tx.schoolMembership.findMany({
        where: { schoolId: verifiedSchoolId, scope: MembershipScope.SCHOOL },
        include: {
          user: { select: { email: true, fullName: true } },
          school: { select: { name: true, code: true } },
          roleAssignments: true,
        },
        orderBy: { createdAt: 'desc' },
      });

      return rows.map((row) => ({
        id: row.id,
        userId: row.userId,
        userEmail: row.user.email,
        userFullName: row.user.fullName,
        schoolId: row.schoolId,
        schoolName: row.school?.name ?? null,
        schoolCode: row.school?.code ?? null,
        scope: mapPrismaMembershipScope(row.scope),
        roleKeys: row.roleAssignments.map((ra) => mapPrismaRoleToDomain(ra.roleKey)),
        status: mapPrismaMembershipStatus(row.status),
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      }));
    });
  }

  async findSchoolMembershipById(
    schoolId: string,
    membershipId: string,
  ): Promise<SchoolMembershipWithUserDto | null> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const row = await tx.schoolMembership.findFirst({
        where: {
          id: membershipId,
          schoolId: verifiedSchoolId,
          scope: MembershipScope.SCHOOL,
        },
        include: {
          user: { select: { email: true, fullName: true } },
          school: { select: { name: true, code: true } },
          roleAssignments: true,
        },
      });
      if (!row) return null;
      return {
        id: row.id,
        userId: row.userId,
        userEmail: row.user.email,
        userFullName: row.user.fullName,
        schoolId: row.schoolId,
        schoolName: row.school?.name ?? null,
        schoolCode: row.school?.code ?? null,
        scope: mapPrismaMembershipScope(row.scope),
        roleKeys: row.roleAssignments.map((ra) => mapPrismaRoleToDomain(ra.roleKey)),
        status: mapPrismaMembershipStatus(row.status),
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      };
    });
  }

  async createOrAttachSchoolMembership(input: {
    schoolId: string;
    email: string;
    fullName: string;
    roleKeys: RoleKey[];
    passwordHash: string | null;
    status: DomainMembershipStatus;
  }): Promise<SchoolMembershipWithUserDto> {
    return withTenantTransaction(input.schoolId, async (tx, verifiedSchoolId) => {
      let user = await tx.user.findUnique({ where: { email: input.email } });
      if (!user) {
        user = await tx.user.create({
          data: {
            email: input.email,
            fullName: input.fullName,
            passwordHash: input.passwordHash,
            isPlatformActive: true,
          },
        });
      }

      const prismaStatus =
        input.status === 'active'
          ? MembershipStatus.ACTIVE
          : input.status === 'revoked'
            ? MembershipStatus.REVOKED
            : MembershipStatus.INVITED;

      const membership = await tx.schoolMembership.create({
        data: {
          userId: user.id,
          schoolId: verifiedSchoolId,
          tenantKey: verifiedSchoolId,
          scope: MembershipScope.SCHOOL,
          status: prismaStatus,
          roleAssignments: {
            create: input.roleKeys.map((role) => ({ roleKey: mapDomainRoleToPrisma(role) })),
          },
        },
        include: {
          user: { select: { email: true, fullName: true } },
          school: { select: { name: true, code: true } },
          roleAssignments: true,
        },
      });

      return {
        id: membership.id,
        userId: membership.userId,
        userEmail: membership.user.email,
        userFullName: membership.user.fullName,
        schoolId: membership.schoolId,
        schoolName: membership.school?.name ?? null,
        schoolCode: membership.school?.code ?? null,
        scope: mapPrismaMembershipScope(membership.scope),
        roleKeys: membership.roleAssignments.map((ra) => mapPrismaRoleToDomain(ra.roleKey)),
        status: mapPrismaMembershipStatus(membership.status),
        createdAt: membership.createdAt.toISOString(),
        updatedAt: membership.updatedAt.toISOString(),
      };
    });
  }

  async updateSchoolMembershipStatus(
    schoolId: string,
    membershipId: string,
    status: DomainMembershipStatus,
  ): Promise<SchoolMembershipWithUserDto> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const existing = await tx.schoolMembership.findFirst({
        where: {
          id: membershipId,
          schoolId: verifiedSchoolId,
          scope: MembershipScope.SCHOOL,
        },
      });
      if (!existing) {
        throw new Error('MEMBERSHIP_NOT_FOUND');
      }

      const prismaStatus =
        status === 'active'
          ? MembershipStatus.ACTIVE
          : status === 'revoked'
            ? MembershipStatus.REVOKED
            : MembershipStatus.INVITED;

      const updated = await tx.schoolMembership.update({
        where: { id: existing.id },
        data: { status: prismaStatus },
        include: {
          user: { select: { email: true, fullName: true } },
          school: { select: { name: true, code: true } },
          roleAssignments: true,
        },
      });

      return {
        id: updated.id,
        userId: updated.userId,
        userEmail: updated.user.email,
        userFullName: updated.user.fullName,
        schoolId: updated.schoolId,
        schoolName: updated.school?.name ?? null,
        schoolCode: updated.school?.code ?? null,
        scope: mapPrismaMembershipScope(updated.scope),
        roleKeys: updated.roleAssignments.map((ra) => mapPrismaRoleToDomain(ra.roleKey)),
        status: mapPrismaMembershipStatus(updated.status),
        createdAt: updated.createdAt.toISOString(),
        updatedAt: updated.updatedAt.toISOString(),
      };
    });
  }
}
