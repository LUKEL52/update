import type {
  MembershipStatus,
  RoleKey,
  SchoolMembershipWithUserDto,
  SchoolRecordDto,
  SchoolStatus,
} from '../../../shared/types.ts';
import { HttpError } from '../../middleware/errorHandler.ts';
import type { AuditRepository } from '../audit/repository.ts';
import type { PasswordHasher } from '../auth/index.ts';
import { scryptPasswordHasher } from '../auth/password.ts';
import type { SchoolRepository } from './repository.ts';

export class SchoolService {
  private readonly repo: SchoolRepository;
  private readonly auditRepo: AuditRepository;
  private readonly hasher: PasswordHasher;
  private readonly databaseConfigured: boolean;

  constructor(deps: {
    repo: SchoolRepository;
    auditRepo: AuditRepository;
    databaseConfigured: boolean;
    hasher?: PasswordHasher;
  }) {
    this.repo = deps.repo;
    this.auditRepo = deps.auditRepo;
    this.databaseConfigured = deps.databaseConfigured;
    this.hasher = deps.hasher ?? scryptPasswordHasher;
  }

  private assertDatabaseReady() {
    if (!this.databaseConfigured) {
      throw new HttpError(
        503,
        'DATABASE_NOT_CONFIGURED',
        'MySQL is not configured yet. Set DATABASE_URL in .env and run Prisma migrations.',
      );
    }
  }

  async listAllSchools(): Promise<SchoolRecordDto[]> {
    this.assertDatabaseReady();
    return this.repo.listSchools();
  }

  async onboardSchool(
    input: {
      code: string;
      name: string;
      region: string;
      contactEmail: string;
      phone?: string;
      address?: string;
    },
    actorUserId: string,
    requestId?: string,
  ): Promise<SchoolRecordDto> {
    this.assertDatabaseReady();

    const existing = await this.repo.findSchoolByCode(input.code);
    if (existing) {
      throw new HttpError(
        409,
        'DUPLICATE_SCHOOL_CODE',
        `A school with code "${input.code}" already exists.`,
      );
    }

    const school = await this.repo.createSchool(input);
    await this.auditRepo.append({
      actorUserId,
      schoolId: school.id,
      action: 'platform.school.onboarded',
      resourceType: 'school',
      resourceId: school.id,
      metadata: { code: school.code, region: school.region },
      requestId,
    });
    return school;
  }

  async changeSchoolStatus(
    schoolId: string,
    nextStatus: SchoolStatus,
    actorUserId: string,
    requestId?: string,
  ): Promise<SchoolRecordDto> {
    this.assertDatabaseReady();

    const existing = await this.repo.findSchoolById(schoolId);
    if (!existing) {
      throw new HttpError(404, 'SCHOOL_NOT_FOUND', 'School was not found.');
    }

    const updated = await this.repo.updateSchoolStatus(schoolId, nextStatus);
    await this.auditRepo.append({
      actorUserId,
      schoolId: updated.id,
      action: 'platform.school.status_changed',
      resourceType: 'school',
      resourceId: updated.id,
      metadata: { from: existing.status, to: nextStatus },
      requestId,
    });
    return updated;
  }

  async getSchoolSettings(verifiedSchoolId: string): Promise<SchoolRecordDto> {
    this.assertDatabaseReady();
    const school = await this.repo.findSchoolById(verifiedSchoolId);
    if (!school) {
      throw new HttpError(404, 'SCHOOL_NOT_FOUND', 'School was not found.');
    }
    return school;
  }

  async updateSchoolSettings(
    verifiedSchoolId: string,
    input: {
      name: string;
      region: string;
      contactEmail: string;
      phone?: string;
      address?: string;
    },
    actorUserId: string,
    requestId?: string,
  ): Promise<SchoolRecordDto> {
    this.assertDatabaseReady();
    const updated = await this.repo.updateSchoolSettings(verifiedSchoolId, input);
    await this.auditRepo.append({
      actorUserId,
      schoolId: verifiedSchoolId,
      action: 'school.settings.updated',
      resourceType: 'school',
      resourceId: verifiedSchoolId,
      metadata: { region: updated.region },
      requestId,
    });
    return updated;
  }

  async listMemberships(verifiedSchoolId: string): Promise<SchoolMembershipWithUserDto[]> {
    this.assertDatabaseReady();
    return this.repo.listSchoolMemberships(verifiedSchoolId);
  }

  async addMembership(
    verifiedSchoolId: string,
    input: {
      email: string;
      fullName: string;
      roleKeys: RoleKey[];
      temporaryPassword?: string;
    },
    actorUserId: string,
    requestId?: string,
  ): Promise<SchoolMembershipWithUserDto> {
    this.assertDatabaseReady();
    const school = await this.repo.findSchoolById(verifiedSchoolId);
    if (!school) {
      throw new HttpError(404, 'SCHOOL_NOT_FOUND', 'School was not found.');
    }

    const passwordHash = input.temporaryPassword
      ? await this.hasher.hash(input.temporaryPassword)
      : null;

    const status: MembershipStatus = passwordHash ? 'active' : 'invited';

    let membership: SchoolMembershipWithUserDto;
    try {
      membership = await this.repo.createOrAttachSchoolMembership({
        schoolId: verifiedSchoolId,
        email: input.email,
        fullName: input.fullName,
        roleKeys: input.roleKeys,
        passwordHash,
        status,
      });
    } catch (err) {
      if (err instanceof Error && err.message.includes('Unique')) {
        throw new HttpError(
          409,
          'DUPLICATE_MEMBERSHIP',
          'This user already has a membership in this school.',
        );
      }
      throw err;
    }

    await this.auditRepo.append({
      actorUserId,
      schoolId: verifiedSchoolId,
      action: 'school.membership.created',
      resourceType: 'membership',
      resourceId: membership.id,
      metadata: {
        email: membership.userEmail,
        roles: membership.roleKeys.join(','),
        status: membership.status,
      },
      requestId,
    });
    return membership;
  }

  async updateMembershipStatus(
    verifiedSchoolId: string,
    membershipId: string,
    nextStatus: MembershipStatus,
    actorUserId: string,
    requestId?: string,
  ): Promise<SchoolMembershipWithUserDto> {
    this.assertDatabaseReady();
    const existing = await this.repo.findSchoolMembershipById(verifiedSchoolId, membershipId);
    if (!existing) {
      throw new HttpError(404, 'MEMBERSHIP_NOT_FOUND', 'Membership was not found in this school.');
    }

    const updated = await this.repo.updateSchoolMembershipStatus(
      verifiedSchoolId,
      membershipId,
      nextStatus,
    );

    await this.auditRepo.append({
      actorUserId,
      schoolId: verifiedSchoolId,
      action: 'school.membership.status_changed',
      resourceType: 'membership',
      resourceId: updated.id,
      metadata: { from: existing.status, to: nextStatus },
      requestId,
    });
    return updated;
  }
}
