import { getPermissionsForRoles } from '../../../shared/permissions.ts';
import type {
  AuthSessionDto,
  AuthTokenResponse,
  BootstrapStatusDto,
  SchoolMembershipDto,
  UserIdentityDto,
} from '../../../shared/types.ts';
import {
  isDatabaseSchemaMissingError,
  isDatabaseUnavailableError,
} from '../../db/prisma.ts';
import { HttpError } from '../../middleware/errorHandler.ts';
import type { AuditRepository } from '../audit/repository.ts';
import {
  validateAndDecodeImageDataUrl,
  type PhotoStorageAdapter,
} from '../storage/index.ts';
import type { PasswordHasher } from './index.ts';
import { scryptPasswordHasher } from './password.ts';
import type { AuthRepository } from './repository.ts';
import {
  computeSessionExpiry,
  generateOpaqueSessionToken,
  hashSessionToken,
} from './tokens.ts';

export interface ResolvedSessionContext {
  sessionId: string;
  tokenHash: string;
  user: UserIdentityDto;
  activeMembership: SchoolMembershipDto | null;
  memberships: SchoolMembershipDto[];
  permissions: string[];
  expiresAt: string;
}

export class AuthService {
  private readonly repo: AuthRepository;
  private readonly auditRepo: AuditRepository;
  private readonly hasher: PasswordHasher;
  private readonly storage: PhotoStorageAdapter | null;
  private readonly databaseConfigured: boolean;

  constructor(deps: {
    repo: AuthRepository;
    auditRepo: AuditRepository;
    databaseConfigured: boolean;
    hasher?: PasswordHasher;
    storage?: PhotoStorageAdapter;
  }) {
    this.repo = deps.repo;
    this.auditRepo = deps.auditRepo;
    this.databaseConfigured = deps.databaseConfigured;
    this.hasher = deps.hasher ?? scryptPasswordHasher;
    this.storage = deps.storage ?? null;
  }

  private assertDatabaseReady() {
    if (!this.databaseConfigured) {
      throw new HttpError(
        503,
        'DATABASE_NOT_CONFIGURED',
        'MySQL is not configured yet. Set DATABASE_URL in .env and run Prisma migrations to enable authentication.',
      );
    }
  }

  private buildSessionDto(
    user: UserIdentityDto,
    memberships: SchoolMembershipDto[],
    activeMembership: SchoolMembershipDto | null,
    expiresAt: string,
  ): AuthSessionDto {
    const permissions =
      activeMembership && activeMembership.status === 'active'
        ? getPermissionsForRoles(activeMembership.roleKeys)
        : [];
    return {
      user,
      activeMembership,
      memberships,
      permissions,
      expiresAt,
    };
  }

  async getBootstrapStatus(): Promise<BootstrapStatusDto> {
    if (!this.databaseConfigured) {
      return {
        databaseConfigured: false,
        bootstrapAvailable: false,
        message: 'Configure DATABASE_URL in .env and run Prisma migrations before claiming the first Platform Super Admin account.',
      };
    }

    try {
      const adminCount = await this.repo.countPlatformSuperAdmins();
      return {
        databaseConfigured: true,
        bootstrapAvailable: adminCount === 0,
        message:
          adminCount === 0
            ? 'No Platform Super Admin exists yet. Use first-run setup to claim the initial account.'
            : 'Platform Super Admin is already configured. Sign in with your account.',
      };
    } catch (err) {
      if (isDatabaseUnavailableError(err)) {
        return {
          databaseConfigured: false,
          bootstrapAvailable: false,
          message:
            'MySQL is configured in DATABASE_URL, but the database server is currently unreachable. Start MySQL and run Prisma migrations to enable authentication.',
        };
      }
      if (isDatabaseSchemaMissingError(err)) {
        return {
          databaseConfigured: false,
          bootstrapAvailable: false,
          message:
            'MySQL is reachable, but EDUVO tables are missing or outdated. Run npm run prisma:migrate:deploy to apply pending migrations.',
        };
      }
      throw err;
    }
  }

  async bootstrapPlatformAdmin(
    input: { fullName: string; email: string; password: string },
    meta?: { userAgent?: string | null; ipAddress?: string | null; requestId?: string },
  ): Promise<AuthTokenResponse> {
    this.assertDatabaseReady();

    const adminCount = await this.repo.countPlatformSuperAdmins();
    if (adminCount > 0) {
      throw new HttpError(
        409,
        'BOOTSTRAP_LOCKED',
        'A Platform Super Admin account already exists. Public bootstrap is locked.',
      );
    }

    const passwordHash = await this.hasher.hash(input.password);
    let created: { user: UserIdentityDto; membership: SchoolMembershipDto };
    try {
      created = await this.repo.createPlatformSuperAdmin({
        fullName: input.fullName,
        email: input.email,
        passwordHash,
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'BootstrapLockedError') {
        throw new HttpError(
          409,
          'BOOTSTRAP_LOCKED',
          'A Platform Super Admin account already exists. Public bootstrap is locked.',
        );
      }
      throw err;
    }

    const rawToken = generateOpaqueSessionToken();
    const tokenHash = hashSessionToken(rawToken);
    const expiresAt = computeSessionExpiry();
    await this.repo.createSession({
      userId: created.user.id,
      tokenHash,
      activeMembershipId: created.membership.id,
      expiresAt,
      userAgent: meta?.userAgent,
      ipAddress: meta?.ipAddress,
    });

    await this.auditRepo.append({
      actorUserId: created.user.id,
      schoolId: null,
      action: 'platform.super_admin.bootstrapped',
      resourceType: 'user',
      resourceId: created.user.id,
      metadata: { email: created.user.email },
      requestId: meta?.requestId,
    });

    return {
      token: rawToken,
      session: this.buildSessionDto(
        created.user,
        [created.membership],
        created.membership,
        expiresAt.toISOString(),
      ),
    };
  }

  async login(
    input: { email: string; password: string },
    meta?: { userAgent?: string | null; ipAddress?: string | null; requestId?: string },
  ): Promise<AuthTokenResponse> {
    this.assertDatabaseReady();

    const storedUser = await this.repo.findUserByEmail(input.email);
    if (!storedUser || !storedUser.passwordHash) {
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }

    const validPassword = await this.hasher.verify(input.password, storedUser.passwordHash);
    if (!validPassword) {
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }

    if (!storedUser.isPlatformActive) {
      throw new HttpError(403, 'ACCOUNT_DISABLED', 'This account has been deactivated.');
    }

    const memberships = await this.repo.listMembershipsForUser(storedUser.id);
    const activeMemberships = memberships.filter((m) => m.status === 'active');
    if (activeMemberships.length === 0) {
      throw new HttpError(
        403,
        'NO_ACTIVE_MEMBERSHIP',
        'No active platform or school membership is linked to this account.',
      );
    }

    const initialMembership =
      activeMemberships.find((m) => m.scope === 'platform') ?? activeMemberships[0];

    const rawToken = generateOpaqueSessionToken();
    const tokenHash = hashSessionToken(rawToken);
    const expiresAt = computeSessionExpiry();
    await this.repo.createSession({
      userId: storedUser.id,
      tokenHash,
      activeMembershipId: initialMembership.id,
      expiresAt,
      userAgent: meta?.userAgent,
      ipAddress: meta?.ipAddress,
    });

    const safeUser: UserIdentityDto = {
      id: storedUser.id,
      email: storedUser.email,
      fullName: storedUser.fullName,
      avatarObjectKey: storedUser.avatarObjectKey ?? null,
      avatarUrl: storedUser.avatarUrl ?? null,
      isPlatformActive: storedUser.isPlatformActive,
      createdAt: storedUser.createdAt,
      updatedAt: storedUser.updatedAt,
    };

    await this.auditRepo.append({
      actorUserId: safeUser.id,
      schoolId: initialMembership.schoolId,
      action: 'auth.session.created',
      resourceType: 'session',
      resourceId: null,
      metadata: { scope: initialMembership.scope },
      requestId: meta?.requestId,
    });

    return {
      token: rawToken,
      session: this.buildSessionDto(safeUser, memberships, initialMembership, expiresAt.toISOString()),
    };
  }

  async resolveSession(rawToken: string): Promise<ResolvedSessionContext | null> {
    if (!this.databaseConfigured) {
      throw new HttpError(
        503,
        'DATABASE_NOT_CONFIGURED',
        'MySQL is not configured yet. Set DATABASE_URL in .env and run Prisma migrations.',
      );
    }

    const tokenHash = hashSessionToken(rawToken);
    const session = await this.repo.findActiveSessionByTokenHash(tokenHash);
    if (!session) {
      return null;
    }

    const user = await this.repo.findUserById(session.userId);
    if (!user || !user.isPlatformActive) {
      return null;
    }

    const memberships = await this.repo.listMembershipsForUser(user.id);
    const activeMembership =
      memberships.find((m) => m.id === session.activeMembershipId && m.status === 'active') ??
      memberships.find((m) => m.status === 'active') ??
      null;

    return {
      sessionId: session.id,
      tokenHash,
      user,
      activeMembership,
      memberships,
      permissions:
        activeMembership && activeMembership.status === 'active'
          ? getPermissionsForRoles(activeMembership.roleKeys)
          : [],
      expiresAt: session.expiresAt,
    };
  }

  async switchActiveMembership(
    resolved: ResolvedSessionContext,
    membershipId: string,
    requestId?: string,
  ): Promise<AuthSessionDto> {
    this.assertDatabaseReady();

    const target = resolved.memberships.find((m) => m.id === membershipId);
    if (!target) {
      throw new HttpError(
        403,
        'MEMBERSHIP_NOT_OWNED',
        'You can only switch to a membership linked to your own account.',
      );
    }
    if (target.status !== 'active') {
      throw new HttpError(
        403,
        'MEMBERSHIP_NOT_ACTIVE',
        'Only active memberships can be selected.',
      );
    }

    await this.repo.updateSessionActiveMembership(resolved.sessionId, target.id);

    await this.auditRepo.append({
      actorUserId: resolved.user.id,
      schoolId: target.schoolId,
      action: 'auth.membership.switched',
      resourceType: 'membership',
      resourceId: target.id,
      metadata: { scope: target.scope, schoolCode: target.schoolCode ?? null },
      requestId,
    });

    return this.buildSessionDto(resolved.user, resolved.memberships, target, resolved.expiresAt);
  }

  async uploadMyAvatar(
    userId: string,
    schoolId: string | null,
    dataUrl: unknown,
    requestId?: string,
  ): Promise<UserIdentityDto> {
    this.assertDatabaseReady();
    if (!this.storage) {
      throw new HttpError(503, 'STORAGE_NOT_CONFIGURED', 'File storage is not configured.');
    }

    const decoded = validateAndDecodeImageDataUrl(dataUrl);
    if (!decoded.ok) {
      throw new HttpError(400, decoded.code, decoded.message);
    }

    const existingUser = await this.repo.findUserById(userId);
    if (!existingUser) {
      throw new HttpError(404, 'USER_NOT_FOUND', 'User account not found.');
    }

    const stored = await this.storage.uploadPhoto({
      schoolId,
      ownerType: 'user_avatar',
      ownerId: userId,
      contentType: decoded.value.contentType,
      sizeBytes: decoded.value.sizeBytes,
      buffer: decoded.value.buffer,
    });

    const updated = await this.repo.updateUserAvatar(userId, stored.objectKey);

    // Clean up old file if extension changed (e.g. .png -> .jpg)
    if (existingUser.avatarObjectKey && existingUser.avatarObjectKey !== stored.objectKey) {
      await this.storage.deletePhoto(existingUser.avatarObjectKey).catch(() => {});
    }

    await this.auditRepo.append({
      actorUserId: userId,
      schoolId,
      action: 'user.avatar.updated',
      resourceType: 'user',
      resourceId: userId,
      metadata: {
        contentType: stored.contentType,
        sizeBytes: stored.sizeBytes,
      },
      requestId,
    });

    return updated;
  }

  async removeMyAvatar(
    userId: string,
    schoolId: string | null,
    requestId?: string,
  ): Promise<UserIdentityDto> {
    this.assertDatabaseReady();
    const existingUser = await this.repo.findUserById(userId);
    if (!existingUser) {
      throw new HttpError(404, 'USER_NOT_FOUND', 'User account not found.');
    }

    const oldKey = existingUser.avatarObjectKey ?? null;
    const updated = await this.repo.updateUserAvatar(userId, null);

    if (oldKey && this.storage) {
      await this.storage.deletePhoto(oldKey).catch(() => {});
    }

    await this.auditRepo.append({
      actorUserId: userId,
      schoolId,
      action: 'user.avatar.removed',
      resourceType: 'user',
      resourceId: userId,
      metadata: { hadPrevious: Boolean(oldKey) },
      requestId,
    });

    return updated;
  }

  async logout(rawToken: string, actorUserId?: string, schoolId?: string | null, requestId?: string): Promise<void> {
    if (!this.databaseConfigured) {
      return;
    }
    const tokenHash = hashSessionToken(rawToken);
    await this.repo.revokeSessionByTokenHash(tokenHash);
    if (actorUserId) {
      await this.auditRepo.append({
        actorUserId,
        schoolId: schoolId ?? null,
        action: 'auth.session.revoked',
        resourceType: 'session',
        resourceId: null,
        requestId,
      });
    }
  }
}
