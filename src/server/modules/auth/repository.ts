import {
  MembershipScope,
  MembershipStatus,
  RoleKey as PrismaRoleKey,
  SchoolStatus as PrismaSchoolStatus,
} from '@prisma/client';
import type { RoleKey, SchoolMembershipDto, SchoolStatus, UserIdentityDto } from '../../../shared/types.ts';
import { assertDatabaseReachable, getPrismaClient } from '../../db/prisma.ts';

export const PLATFORM_TENANT_KEY = '__PLATFORM__';

export function mapPrismaRoleToDomain(role: PrismaRoleKey): RoleKey {
  return role.toLowerCase() as RoleKey;
}

export function mapDomainRoleToPrisma(role: RoleKey): PrismaRoleKey {
  return role.toUpperCase() as PrismaRoleKey;
}

export function mapPrismaSchoolStatus(status: PrismaSchoolStatus): SchoolStatus {
  return status.toLowerCase() as SchoolStatus;
}

export function mapDomainSchoolStatus(status: SchoolStatus): PrismaSchoolStatus {
  return status.toUpperCase() as PrismaSchoolStatus;
}

export function mapPrismaMembershipScope(scope: MembershipScope): 'platform' | 'school' {
  return scope === MembershipScope.PLATFORM ? 'platform' : 'school';
}

export function mapPrismaMembershipStatus(status: MembershipStatus): 'invited' | 'active' | 'revoked' {
  return status.toLowerCase() as 'invited' | 'active' | 'revoked';
}

export interface StoredUserRecord extends UserIdentityDto {
  passwordHash: string | null;
}

export interface StoredSessionRecord {
  id: string;
  userId: string;
  tokenHash: string;
  activeMembershipId: string | null;
  expiresAt: string;
  revokedAt: string | null;
}

export interface AuthRepository {
  countPlatformSuperAdmins(): Promise<number>;
  createPlatformSuperAdmin(input: {
    fullName: string;
    email: string;
    passwordHash: string;
  }): Promise<{ user: UserIdentityDto; membership: SchoolMembershipDto }>;
  findUserByEmail(email: string): Promise<StoredUserRecord | null>;
  findUserById(userId: string): Promise<UserIdentityDto | null>;
  updateUserAvatar(userId: string, avatarObjectKey: string | null): Promise<UserIdentityDto>;
  listMembershipsForUser(userId: string): Promise<SchoolMembershipDto[]>;
  createSession(input: {
    userId: string;
    tokenHash: string;
    activeMembershipId: string | null;
    expiresAt: Date;
    userAgent?: string | null;
    ipAddress?: string | null;
  }): Promise<StoredSessionRecord>;
  findActiveSessionByTokenHash(tokenHash: string): Promise<StoredSessionRecord | null>;
  updateSessionActiveMembership(sessionId: string, membershipId: string | null): Promise<void>;
  revokeSessionByTokenHash(tokenHash: string): Promise<void>;
}

function buildUserAvatarUrl(userId: string, avatarObjectKey: string | null): string | null {
  return avatarObjectKey ? `/api/v1/media/users/${userId}/avatar` : null;
}

function buildSchoolLogoUrl(schoolId: string | null, logoObjectKey: string | null | undefined): string | null {
  return schoolId && logoObjectKey ? `/api/v1/media/schools/${schoolId}/logo` : null;
}

export class PrismaAuthRepository implements AuthRepository {
  async countPlatformSuperAdmins(): Promise<number> {
    await assertDatabaseReachable();
    const prisma = getPrismaClient();
    return prisma.roleAssignment.count({
      where: {
        roleKey: PrismaRoleKey.PLATFORM_SUPER_ADMIN,
        membership: {
          scope: MembershipScope.PLATFORM,
          status: MembershipStatus.ACTIVE,
        },
      },
    });
  }

  async createPlatformSuperAdmin(input: {
    fullName: string;
    email: string;
    passwordHash: string;
  }): Promise<{ user: UserIdentityDto; membership: SchoolMembershipDto }> {
    await assertDatabaseReachable();
    const prisma = getPrismaClient();
    return prisma.$transaction(async (tx) => {
      const existingAdmins = await tx.roleAssignment.count({
        where: {
          roleKey: PrismaRoleKey.PLATFORM_SUPER_ADMIN,
          membership: {
            scope: MembershipScope.PLATFORM,
            status: MembershipStatus.ACTIVE,
          },
        },
      });
      if (existingAdmins > 0) {
        const err = new Error('BOOTSTRAP_ALREADY_COMPLETED');
        err.name = 'BootstrapLockedError';
        throw err;
      }

      const user = await tx.user.create({
        data: {
          email: input.email,
          fullName: input.fullName,
          passwordHash: input.passwordHash,
          isPlatformActive: true,
        },
      });

      const membership = await tx.schoolMembership.create({
        data: {
          userId: user.id,
          schoolId: null,
          tenantKey: PLATFORM_TENANT_KEY,
          scope: MembershipScope.PLATFORM,
          status: MembershipStatus.ACTIVE,
          roleAssignments: {
            create: [{ roleKey: PrismaRoleKey.PLATFORM_SUPER_ADMIN }],
          },
        },
        include: {
          roleAssignments: true,
        },
      });

      return {
        user: {
          id: user.id,
          email: user.email,
          fullName: user.fullName,
          avatarObjectKey: user.avatarObjectKey,
          avatarUrl: buildUserAvatarUrl(user.id, user.avatarObjectKey),
          isPlatformActive: user.isPlatformActive,
          createdAt: user.createdAt.toISOString(),
          updatedAt: user.updatedAt.toISOString(),
        },
        membership: {
          id: membership.id,
          userId: membership.userId,
          schoolId: membership.schoolId,
          schoolName: null,
          schoolCode: null,
          schoolLogoObjectKey: null,
          schoolLogoUrl: null,
          scope: mapPrismaMembershipScope(membership.scope),
          roleKeys: membership.roleAssignments.map((ra) => mapPrismaRoleToDomain(ra.roleKey)),
          status: mapPrismaMembershipStatus(membership.status),
          createdAt: membership.createdAt.toISOString(),
          updatedAt: membership.updatedAt.toISOString(),
        },
      };
    });
  }

  async findUserByEmail(email: string): Promise<StoredUserRecord | null> {
    await assertDatabaseReachable();
    const prisma = getPrismaClient();
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) return null;
    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      avatarObjectKey: user.avatarObjectKey,
      avatarUrl: buildUserAvatarUrl(user.id, user.avatarObjectKey),
      passwordHash: user.passwordHash,
      isPlatformActive: user.isPlatformActive,
      createdAt: user.createdAt.toISOString(),
      updatedAt: user.updatedAt.toISOString(),
    };
  }

  async findUserById(userId: string): Promise<UserIdentityDto | null> {
    const prisma = getPrismaClient();
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) return null;
    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      avatarObjectKey: user.avatarObjectKey,
      avatarUrl: buildUserAvatarUrl(user.id, user.avatarObjectKey),
      isPlatformActive: user.isPlatformActive,
      createdAt: user.createdAt.toISOString(),
      updatedAt: user.updatedAt.toISOString(),
    };
  }

  async updateUserAvatar(userId: string, avatarObjectKey: string | null): Promise<UserIdentityDto> {
    const prisma = getPrismaClient();
    const user = await prisma.user.update({
      where: { id: userId },
      data: { avatarObjectKey },
    });
    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      avatarObjectKey: user.avatarObjectKey,
      avatarUrl: buildUserAvatarUrl(user.id, user.avatarObjectKey),
      isPlatformActive: user.isPlatformActive,
      createdAt: user.createdAt.toISOString(),
      updatedAt: user.updatedAt.toISOString(),
    };
  }

  async listMembershipsForUser(userId: string): Promise<SchoolMembershipDto[]> {
    const prisma = getPrismaClient();
    const rows = await prisma.schoolMembership.findMany({
      where: { userId },
      include: {
        roleAssignments: true,
        school: {
          select: { name: true, code: true, logoObjectKey: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    return rows.map((row) => ({
      id: row.id,
      userId: row.userId,
      schoolId: row.schoolId,
      schoolName: row.school?.name ?? null,
      schoolCode: row.school?.code ?? null,
      schoolLogoObjectKey: row.school?.logoObjectKey ?? null,
      schoolLogoUrl: buildSchoolLogoUrl(row.schoolId, row.school?.logoObjectKey),
      scope: mapPrismaMembershipScope(row.scope),
      roleKeys: row.roleAssignments.map((ra) => mapPrismaRoleToDomain(ra.roleKey)),
      status: mapPrismaMembershipStatus(row.status),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  async createSession(input: {
    userId: string;
    tokenHash: string;
    activeMembershipId: string | null;
    expiresAt: Date;
    userAgent?: string | null;
    ipAddress?: string | null;
  }): Promise<StoredSessionRecord> {
    const prisma = getPrismaClient();
    const session = await prisma.session.create({
      data: {
        userId: input.userId,
        tokenHash: input.tokenHash,
        activeMembershipId: input.activeMembershipId,
        expiresAt: input.expiresAt,
        userAgent: input.userAgent?.slice(0, 255) ?? null,
        ipAddress: input.ipAddress?.slice(0, 64) ?? null,
      },
    });
    return {
      id: session.id,
      userId: session.userId,
      tokenHash: session.tokenHash,
      activeMembershipId: session.activeMembershipId,
      expiresAt: session.expiresAt.toISOString(),
      revokedAt: session.revokedAt?.toISOString() ?? null,
    };
  }

  async findActiveSessionByTokenHash(tokenHash: string): Promise<StoredSessionRecord | null> {
    const prisma = getPrismaClient();
    const session = await prisma.session.findUnique({ where: { tokenHash } });
    if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now()) {
      return null;
    }
    return {
      id: session.id,
      userId: session.userId,
      tokenHash: session.tokenHash,
      activeMembershipId: session.activeMembershipId,
      expiresAt: session.expiresAt.toISOString(),
      revokedAt: null,
    };
  }

  async updateSessionActiveMembership(sessionId: string, membershipId: string | null): Promise<void> {
    const prisma = getPrismaClient();
    await prisma.session.update({
      where: { id: sessionId },
      data: { activeMembershipId: membershipId },
    });
  }

  async revokeSessionByTokenHash(tokenHash: string): Promise<void> {
    const prisma = getPrismaClient();
    await prisma.session.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}
