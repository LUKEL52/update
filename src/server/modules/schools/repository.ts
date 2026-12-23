import {
  MembershipScope,
  MembershipStatus,
  RoleKey as PrismaRoleKey,
  SmsTransactionType,
  StaffStatus,
  StudentStatus,
  SubscriptionStatus,
} from '@prisma/client';
import type {
  AuditLogDto,
  CommandCentreSchoolRowDto,
  CommandCentreSummaryDto,
  MembershipStatus as DomainMembershipStatus,
  PlatformNotificationDto,
  RoleKey,
  SchoolMembershipWithUserDto,
  SchoolProfileDto,
  SchoolProfileSubscriptionItemDto,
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

function buildSchoolLogoUrl(schoolId: string, logoObjectKey: string | null | undefined): string | null {
  return logoObjectKey ? `/api/v1/media/schools/${schoolId}/logo` : null;
}

function buildUserAvatarUrl(userId: string, avatarObjectKey: string | null | undefined): string | null {
  return avatarObjectKey ? `/api/v1/media/users/${userId}/avatar` : null;
}

function parseMetadataJson(raw: string | null): Record<string, string | number | boolean | null> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string | number | boolean | null>) : null;
  } catch {
    return null;
  }
}

export interface CreateSchoolRepoInput {
  code: string;
  name: string;
  region: string;
  logoObjectKey?: string | null;
  contactEmail: string;
  phone?: string;
  address?: string;
  proprietorName?: string | null;
  proprietorPhone?: string | null;
  proprietorEmail?: string | null;
}

export interface UpdateSchoolDetailsRepoInput {
  name: string;
  code?: string;
  region: string;
  contactEmail: string;
  phone?: string;
  address?: string;
  proprietorName?: string | null;
  proprietorPhone?: string | null;
  proprietorEmail?: string | null;
}

export interface SchoolRepository {
  listSchools(): Promise<SchoolRecordDto[]>;
  findSchoolById(schoolId: string): Promise<SchoolRecordDto | null>;
  findSchoolByCode(code: string): Promise<SchoolRecordDto | null>;
  createSchool(input: CreateSchoolRepoInput): Promise<SchoolRecordDto>;
  updateSchoolStatus(schoolId: string, status: SchoolStatus): Promise<SchoolRecordDto>;
  updateSchoolDetails(schoolId: string, input: UpdateSchoolDetailsRepoInput): Promise<SchoolRecordDto>;
  updateSchoolLogo(schoolId: string, logoObjectKey: string | null): Promise<SchoolRecordDto>;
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
  getCommandCentreSummary(): Promise<CommandCentreSummaryDto>;
  getSchoolProfile(schoolId: string): Promise<SchoolProfileDto | null>;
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
  logoObjectKey: string | null;
  contactEmail: string | null;
  phone: string | null;
  address: string | null;
  proprietorName: string | null;
  proprietorPhone: string | null;
  proprietorEmail: string | null;
  status: Parameters<typeof mapPrismaSchoolStatus>[0];
  createdAt: Date;
  updatedAt: Date;
}): SchoolRecordDto {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    region: row.region,
    logoObjectKey: row.logoObjectKey ?? null,
    logoUrl: buildSchoolLogoUrl(row.id, row.logoObjectKey),
    contactEmail: row.contactEmail,
    phone: row.phone,
    address: row.address,
    proprietorName: row.proprietorName ?? null,
    proprietorPhone: row.proprietorPhone ?? null,
    proprietorEmail: row.proprietorEmail ?? null,
    status: mapPrismaSchoolStatus(row.status),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapMembershipRow(row: {
  id: string;
  userId: string;
  schoolId: string | null;
  scope: MembershipScope;
  status: MembershipStatus;
  createdAt: Date;
  updatedAt: Date;
  user: { email: string; fullName: string; avatarObjectKey: string | null };
  school: { name: string; code: string; logoObjectKey: string | null } | null;
  roleAssignments: Array<{ roleKey: PrismaRoleKey }>;
}): SchoolMembershipWithUserDto {
  return {
    id: row.id,
    userId: row.userId,
    userEmail: row.user.email,
    userFullName: row.user.fullName,
    userAvatarObjectKey: row.user.avatarObjectKey ?? null,
    userAvatarUrl: buildUserAvatarUrl(row.userId, row.user.avatarObjectKey),
    schoolId: row.schoolId,
    schoolName: row.school?.name ?? null,
    schoolCode: row.school?.code ?? null,
    schoolLogoObjectKey: row.school?.logoObjectKey ?? null,
    schoolLogoUrl: row.schoolId ? buildSchoolLogoUrl(row.schoolId, row.school?.logoObjectKey) : null,
    scope: mapPrismaMembershipScope(row.scope),
    roleKeys: row.roleAssignments.map((ra) => mapPrismaRoleToDomain(ra.roleKey)),
    status: mapPrismaMembershipStatus(row.status),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapSubscriptionStatus(
  status: SubscriptionStatus,
): SchoolProfileSubscriptionItemDto['status'] {
  return status.toLowerCase() as SchoolProfileSubscriptionItemDto['status'];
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

  async createSchool(input: CreateSchoolRepoInput): Promise<SchoolRecordDto> {
    const prisma = getPrismaClient();
    const row = await prisma.school.create({
      data: {
        code: input.code,
        name: input.name,
        region: input.region,
        logoObjectKey: input.logoObjectKey ?? null,
        contactEmail: input.contactEmail,
        phone: input.phone ?? null,
        address: input.address ?? null,
        proprietorName: input.proprietorName ?? null,
        proprietorPhone: input.proprietorPhone ?? null,
        proprietorEmail: input.proprietorEmail ?? null,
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

  async updateSchoolDetails(
    schoolId: string,
    input: UpdateSchoolDetailsRepoInput,
  ): Promise<SchoolRecordDto> {
    const prisma = getPrismaClient();
    const row = await prisma.school.update({
      where: { id: schoolId },
      data: {
        name: input.name,
        ...(input.code !== undefined ? { code: input.code } : {}),
        region: input.region,
        contactEmail: input.contactEmail,
        phone: input.phone ?? null,
        address: input.address ?? null,
        proprietorName: input.proprietorName ?? null,
        proprietorPhone: input.proprietorPhone ?? null,
        proprietorEmail: input.proprietorEmail ?? null,
      },
    });
    return mapSchool(row);
  }

  async updateSchoolLogo(schoolId: string, logoObjectKey: string | null): Promise<SchoolRecordDto> {
    const prisma = getPrismaClient();
    const row = await prisma.school.update({
      where: { id: schoolId },
      data: { logoObjectKey },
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

  async getCommandCentreSummary(): Promise<CommandCentreSummaryDto> {
    const prisma = getPrismaClient();
    const now = new Date();
    const in14Days = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);

    const [schools, studentCounts, teacherCounts, staffMemberships, subscriptions] =
      await Promise.all([
        prisma.school.findMany({ orderBy: { createdAt: 'desc' } }),
        prisma.student.groupBy({
          by: ['schoolId'],
          where: { status: StudentStatus.ACTIVE },
          _count: { _all: true },
        }),
        prisma.teacherProfile.groupBy({
          by: ['schoolId'],
          where: { status: StaffStatus.ACTIVE },
          _count: { _all: true },
        }),
        prisma.schoolMembership.findMany({
          where: {
            scope: MembershipScope.SCHOOL,
            status: MembershipStatus.ACTIVE,
            schoolId: { not: null },
          },
          select: {
            schoolId: true,
            roleAssignments: { select: { roleKey: true } },
          },
        }),
        prisma.schoolSubscription.findMany({
          include: { plan: { select: { name: true, code: true } } },
          orderBy: { endDate: 'desc' },
        }),
      ]);

    const studentMap = new Map<string, number>();
    for (const row of studentCounts) {
      studentMap.set(row.schoolId, row._count._all);
    }

    const teacherMap = new Map<string, number>();
    for (const row of teacherCounts) {
      teacherMap.set(row.schoolId, row._count._all);
    }

    const nonParentStaffRoleSet = new Set<PrismaRoleKey>([
      PrismaRoleKey.PROPRIETOR,
      PrismaRoleKey.HEADTEACHER,
      PrismaRoleKey.ACCOUNTANT,
      PrismaRoleKey.SECRETARY,
      PrismaRoleKey.ACADEMIC_OFFICER,
    ]);
    const extraStaffMap = new Map<string, number>();
    for (const m of staffMemberships) {
      if (!m.schoolId) continue;
      if (m.roleAssignments.some((ra) => nonParentStaffRoleSet.has(ra.roleKey))) {
        extraStaffMap.set(m.schoolId, (extraStaffMap.get(m.schoolId) ?? 0) + 1);
      }
    }

    const latestSubMap = new Map<string, (typeof subscriptions)[number]>();
    let subscriptionRevenueGhs = 0;
    let outstandingPaymentsGhs = 0;
    let approachingDueCount = 0;
    let overdueCount = 0;

    for (const sub of subscriptions) {
      if (!latestSubMap.has(sub.schoolId)) {
        latestSubMap.set(sub.schoolId, sub);
      }
      const amt = Number(sub.amountGhs);
      if (sub.status === SubscriptionStatus.ACTIVE) {
        subscriptionRevenueGhs += amt;
      } else if (sub.status === SubscriptionStatus.PAST_DUE) {
        outstandingPaymentsGhs += amt;
      }
    }

    const notifications: PlatformNotificationDto[] = [];
    const schoolRows: CommandCentreSchoolRowDto[] = [];

    let activeSchools = 0;
    let pendingSchools = 0;
    let suspendedSchools = 0;
    let totalStudents = 0;
    let totalTeachersAndStaff = 0;

    for (const s of schools) {
      const status = mapPrismaSchoolStatus(s.status);
      if (status === 'active') activeSchools += 1;
      else if (status === 'pending_activation') pendingSchools += 1;
      else if (status === 'suspended') suspendedSchools += 1;

      const enrolledStudents = studentMap.get(s.id) ?? 0;
      const teachersAndStaff = (teacherMap.get(s.id) ?? 0) + (extraStaffMap.get(s.id) ?? 0);
      totalStudents += enrolledStudents;
      totalTeachersAndStaff += teachersAndStaff;

      const latestSub = latestSubMap.get(s.id) ?? null;
      const subStatus = latestSub ? mapSubscriptionStatus(latestSub.status) : 'none';
      const dueDateIso = latestSub ? latestSub.endDate.toISOString().slice(0, 10) : null;

      if (latestSub) {
        const endTime = latestSub.endDate.getTime();
        if (
          latestSub.status === SubscriptionStatus.PAST_DUE ||
          latestSub.status === SubscriptionStatus.EXPIRED ||
          (latestSub.status === SubscriptionStatus.ACTIVE && endTime < now.getTime())
        ) {
          overdueCount += 1;
          notifications.push({
            id: `sub-overdue-${latestSub.id}`,
            severity: 'danger',
            title: 'Subscription overdue',
            message: `${s.name} (${s.code}) has an overdue or expired subscription (${dueDateIso}).`,
            schoolId: s.id,
            schoolName: s.name,
            createdAt: latestSub.updatedAt.toISOString(),
          });
        } else if (
          (latestSub.status === SubscriptionStatus.ACTIVE || latestSub.status === SubscriptionStatus.TRIAL) &&
          endTime >= now.getTime() &&
          endTime <= in14Days.getTime()
        ) {
          approachingDueCount += 1;
          notifications.push({
            id: `sub-due-soon-${latestSub.id}`,
            severity: 'warning',
            title: 'Renewal due soon',
            message: `${s.name} (${s.code}) subscription renews on ${dueDateIso}.`,
            schoolId: s.id,
            schoolName: s.name,
            createdAt: latestSub.updatedAt.toISOString(),
          });
        }
      }

      if (status === 'pending_activation') {
        notifications.push({
          id: `school-pending-${s.id}`,
          severity: 'info',
          title: 'School awaiting activation',
          message: `${s.name} (${s.code}) is registered and awaiting activation.`,
          schoolId: s.id,
          schoolName: s.name,
          createdAt: s.createdAt.toISOString(),
        });
      } else if (status === 'suspended') {
        notifications.push({
          id: `school-suspended-${s.id}`,
          severity: 'danger',
          title: 'School account suspended',
          message: `${s.name} (${s.code}) is currently suspended.`,
          schoolId: s.id,
          schoolName: s.name,
          createdAt: s.updatedAt.toISOString(),
        });
      }

      schoolRows.push({
        id: s.id,
        code: s.code,
        name: s.name,
        region: s.region,
        logoObjectKey: s.logoObjectKey ?? null,
        logoUrl: buildSchoolLogoUrl(s.id, s.logoObjectKey),
        proprietorName: s.proprietorName ?? null,
        proprietorPhone: s.proprietorPhone ?? null,
        proprietorEmail: s.proprietorEmail ?? null,
        contactEmail: s.contactEmail,
        phone: s.phone,
        enrolledStudents,
        teachersAndStaff,
        subscriptionStatus: subStatus,
        subscriptionPlanName: latestSub?.plan.name ?? null,
        subscriptionDueDate: dueDateIso,
        subscriptionAmountGhs: latestSub ? Number(latestSub.amountGhs) : 0,
        schoolStatus: status,
        createdAt: s.createdAt.toISOString(),
      });
    }

    const severityRank = { danger: 0, warning: 1, info: 2 } as const;
    notifications.sort((a, b) => severityRank[a.severity] - severityRank[b.severity]);

    return {
      totals: {
        totalSchools: schools.length,
        activeSchools,
        pendingSchools,
        suspendedSchools,
        totalStudents,
        totalTeachersAndStaff,
        subscriptionRevenueGhs: Number(subscriptionRevenueGhs.toFixed(2)),
        outstandingPaymentsGhs: Number(outstandingPaymentsGhs.toFixed(2)),
        approachingDueCount,
        overdueCount,
      },
      schools: schoolRows,
      notifications: notifications.slice(0, 15),
    };
  }

  async getSchoolProfile(schoolId: string): Promise<SchoolProfileDto | null> {
    const prisma = getPrismaClient();
    const school = await prisma.school.findUnique({ where: { id: schoolId } });
    if (!school) return null;

    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const [
      enrolledStudents,
      teachersCount,
      activeMemberships,
      subscriptions,
      smsWallet,
      topUpAggregate,
      totalDispatches,
      recentDispatchCount,
      auditLogs,
    ] = await Promise.all([
      prisma.student.count({ where: { schoolId, status: StudentStatus.ACTIVE } }),
      prisma.teacherProfile.count({ where: { schoolId, status: StaffStatus.ACTIVE } }),
      prisma.schoolMembership.findMany({
        where: { schoolId, scope: MembershipScope.SCHOOL, status: MembershipStatus.ACTIVE },
        select: { roleAssignments: { select: { roleKey: true } } },
      }),
      prisma.schoolSubscription.findMany({
        where: { schoolId },
        include: { plan: { select: { name: true, code: true, billingCycle: true } } },
        orderBy: { endDate: 'desc' },
      }),
      prisma.smsWallet.findUnique({ where: { schoolId } }),
      prisma.smsTransaction.aggregate({
        where: { schoolId, type: SmsTransactionType.TOP_UP },
        _sum: { amountGhs: true },
      }),
      prisma.smsDispatchLog.count({ where: { schoolId } }),
      prisma.smsDispatchLog.count({ where: { schoolId, createdAt: { gte: thirtyDaysAgo } } }),
      prisma.auditLog.findMany({
        where: { schoolId },
        include: { actor: { select: { email: true } } },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
    ]);

    const staffRoles = new Set<PrismaRoleKey>([
      PrismaRoleKey.PROPRIETOR,
      PrismaRoleKey.HEADTEACHER,
      PrismaRoleKey.ACCOUNTANT,
      PrismaRoleKey.SECRETARY,
      PrismaRoleKey.ACADEMIC_OFFICER,
    ]);
    const staffCount = activeMemberships.filter((m) =>
      m.roleAssignments.some((ra) => staffRoles.has(ra.roleKey)),
    ).length;

    const subscriptionHistory: SchoolProfileSubscriptionItemDto[] = subscriptions.map((sub) => ({
      id: sub.id,
      planName: sub.plan.name,
      planCode: sub.plan.code,
      billingCycle: sub.plan.billingCycle.toLowerCase() as 'termly' | 'annual',
      status: mapSubscriptionStatus(sub.status),
      startDate: sub.startDate.toISOString().slice(0, 10),
      endDate: sub.endDate.toISOString().slice(0, 10),
      amountGhs: Number(sub.amountGhs),
      notes: sub.notes,
      createdAt: sub.createdAt.toISOString(),
    }));

    const recentAuditLogs: AuditLogDto[] = auditLogs.map((row) => ({
      id: row.id,
      actorUserId: row.actorUserId,
      actorEmail: row.actor?.email ?? null,
      schoolId: row.schoolId,
      action: row.action,
      resourceType: row.resourceType,
      resourceId: row.resourceId,
      metadata: parseMetadataJson(row.metadataJson),
      requestId: row.requestId,
      createdAt: row.createdAt.toISOString(),
    }));

    return {
      school: mapSchool(school),
      stats: {
        enrolledStudents,
        teachersCount,
        staffCount,
        totalMembers: activeMemberships.length,
      },
      currentSubscription: subscriptionHistory[0] ?? null,
      subscriptionHistory,
      sms: {
        creditBalance: smsWallet?.creditBalance ?? 0,
        senderId: smsWallet?.senderId ?? null,
        unitCostGhs: smsWallet ? Number(smsWallet.unitCostGhs) : 0.05,
        totalTopUpsGhs: Number(topUpAggregate._sum.amountGhs ?? 0),
        totalDispatches,
        recentDispatchCount,
      },
      recentAuditLogs,
    };
  }

  async listSchoolMemberships(schoolId: string): Promise<SchoolMembershipWithUserDto[]> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const rows = await tx.schoolMembership.findMany({
        where: { schoolId: verifiedSchoolId, scope: MembershipScope.SCHOOL },
        include: {
          user: { select: { email: true, fullName: true, avatarObjectKey: true } },
          school: { select: { name: true, code: true, logoObjectKey: true } },
          roleAssignments: true,
        },
        orderBy: { createdAt: 'desc' },
      });

      return rows.map(mapMembershipRow);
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
          user: { select: { email: true, fullName: true, avatarObjectKey: true } },
          school: { select: { name: true, code: true, logoObjectKey: true } },
          roleAssignments: true,
        },
      });
      return row ? mapMembershipRow(row) : null;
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
          user: { select: { email: true, fullName: true, avatarObjectKey: true } },
          school: { select: { name: true, code: true, logoObjectKey: true } },
          roleAssignments: true,
        },
      });

      return mapMembershipRow(membership);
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
          user: { select: { email: true, fullName: true, avatarObjectKey: true } },
          school: { select: { name: true, code: true, logoObjectKey: true } },
          roleAssignments: true,
        },
      });

      return mapMembershipRow(updated);
    });
  }
}
