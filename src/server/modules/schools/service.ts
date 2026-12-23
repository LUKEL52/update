import type {
  CommandCentreSummaryDto,
  MembershipStatus,
  RoleKey,
  SchoolMembershipWithUserDto,
  SchoolProfileDto,
  SchoolRecordDto,
  SchoolStatus,
} from '../../../shared/types.ts';
import { HttpError } from '../../middleware/errorHandler.ts';
import type { AuditRepository } from '../audit/repository.ts';
import type { PasswordHasher } from '../auth/index.ts';
import { scryptPasswordHasher } from '../auth/password.ts';
import {
  validateAndDecodeImageDataUrl,
  type PhotoStorageAdapter,
} from '../storage/index.ts';
import type { SchoolRepository, UpdateSchoolDetailsRepoInput } from './repository.ts';

export class SchoolService {
  private readonly repo: SchoolRepository;
  private readonly auditRepo: AuditRepository;
  private readonly hasher: PasswordHasher;
  private readonly storage: PhotoStorageAdapter | null;
  private readonly databaseConfigured: boolean;

  constructor(deps: {
    repo: SchoolRepository;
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
        'MySQL is not configured yet. Set DATABASE_URL in .env and run Prisma migrations.',
      );
    }
  }

  async listAllSchools(): Promise<SchoolRecordDto[]> {
    this.assertDatabaseReady();
    return this.repo.listSchools();
  }

  async getCommandCentreSummary(): Promise<CommandCentreSummaryDto> {
    this.assertDatabaseReady();
    return this.repo.getCommandCentreSummary();
  }

  async getSchoolProfile(schoolId: string): Promise<SchoolProfileDto> {
    this.assertDatabaseReady();
    const profile = await this.repo.getSchoolProfile(schoolId);
    if (!profile) {
      throw new HttpError(404, 'SCHOOL_NOT_FOUND', 'School was not found.');
    }
    return profile;
  }

  async onboardSchool(
    input: {
      code: string;
      name: string;
      region: string;
      contactEmail: string;
      phone?: string;
      address?: string;
      proprietorName?: string;
      proprietorPhone?: string;
      proprietorEmail?: string;
      logoDataUrl?: string;
    },
    actorUserId: string,
    requestId?: string,
  ): Promise<SchoolRecordDto> {
    this.assertDatabaseReady();

    if (!this.storage) {
      throw new HttpError(503, 'STORAGE_NOT_CONFIGURED', 'File storage is not configured.');
    }

    const decodedLogo = validateAndDecodeImageDataUrl(input.logoDataUrl);
    if (!decodedLogo.ok) {
      throw new HttpError(400, decodedLogo.code, decodedLogo.message, {
        logo: decodedLogo.message,
      });
    }

    const existing = await this.repo.findSchoolByCode(input.code);
    if (existing) {
      throw new HttpError(
        409,
        'DUPLICATE_SCHOOL_CODE',
        `A school with code "${input.code}" already exists.`,
        { code: `A school with code "${input.code}" already exists.` },
      );
    }

    const school = await this.repo.createSchool({
      code: input.code,
      name: input.name,
      region: input.region,
      logoObjectKey: null,
      contactEmail: input.contactEmail,
      phone: input.phone,
      address: input.address,
      proprietorName: input.proprietorName ?? null,
      proprietorPhone: input.proprietorPhone ?? null,
      proprietorEmail: input.proprietorEmail ?? null,
    });

    const stored = await this.storage.uploadPhoto({
      schoolId: school.id,
      ownerType: 'school_logo',
      ownerId: school.id,
      contentType: decodedLogo.value.contentType,
      sizeBytes: decodedLogo.value.sizeBytes,
      buffer: decodedLogo.value.buffer,
    });

    const updatedSchool = await this.repo.updateSchoolLogo(school.id, stored.objectKey);

    await this.auditRepo.append({
      actorUserId,
      schoolId: updatedSchool.id,
      action: 'platform.school.onboarded',
      resourceType: 'school',
      resourceId: updatedSchool.id,
      metadata: {
        code: updatedSchool.code,
        region: updatedSchool.region,
        hasLogo: true,
        hasProprietor: Boolean(input.proprietorName),
      },
      requestId,
    });
    return updatedSchool;
  }

  async updateSchoolDetails(
    schoolId: string,
    input: UpdateSchoolDetailsRepoInput,
    actorUserId: string,
    requestId?: string,
  ): Promise<SchoolRecordDto> {
    this.assertDatabaseReady();

    const existing = await this.repo.findSchoolById(schoolId);
    if (!existing) {
      throw new HttpError(404, 'SCHOOL_NOT_FOUND', 'School was not found.');
    }

    if (input.code && input.code !== existing.code) {
      const codeOwner = await this.repo.findSchoolByCode(input.code);
      if (codeOwner && codeOwner.id !== schoolId) {
        throw new HttpError(
          409,
          'DUPLICATE_SCHOOL_CODE',
          `A school with code "${input.code}" already exists.`,
          { code: `A school with code "${input.code}" already exists.` },
        );
      }
    }

    const updated = await this.repo.updateSchoolDetails(schoolId, input);
    await this.auditRepo.append({
      actorUserId,
      schoolId: updated.id,
      action: 'platform.school.updated',
      resourceType: 'school',
      resourceId: updated.id,
      metadata: { code: updated.code, region: updated.region },
      requestId,
    });
    return updated;
  }

  async updateSchoolLogo(
    schoolId: string,
    logoDataUrl: unknown,
    actorUserId: string,
    requestId?: string,
  ): Promise<SchoolRecordDto> {
    this.assertDatabaseReady();
    if (!this.storage) {
      throw new HttpError(503, 'STORAGE_NOT_CONFIGURED', 'File storage is not configured.');
    }

    const existing = await this.repo.findSchoolById(schoolId);
    if (!existing) {
      throw new HttpError(404, 'SCHOOL_NOT_FOUND', 'School was not found.');
    }

    const decoded = validateAndDecodeImageDataUrl(logoDataUrl);
    if (!decoded.ok) {
      throw new HttpError(400, decoded.code, decoded.message, { logo: decoded.message });
    }

    const stored = await this.storage.uploadPhoto({
      schoolId,
      ownerType: 'school_logo',
      ownerId: schoolId,
      contentType: decoded.value.contentType,
      sizeBytes: decoded.value.sizeBytes,
      buffer: decoded.value.buffer,
    });

    const updated = await this.repo.updateSchoolLogo(schoolId, stored.objectKey);

    if (existing.logoObjectKey && existing.logoObjectKey !== stored.objectKey) {
      await this.storage.deletePhoto(existing.logoObjectKey).catch(() => {});
    }

    await this.auditRepo.append({
      actorUserId,
      schoolId,
      action: 'platform.school.logo_updated',
      resourceType: 'school',
      resourceId: schoolId,
      metadata: {
        contentType: stored.contentType,
        sizeBytes: stored.sizeBytes,
      },
      requestId,
    });
    return updated;
  }

  async removeSchoolLogo(
    schoolId: string,
    actorUserId: string,
    requestId?: string,
  ): Promise<SchoolRecordDto> {
    this.assertDatabaseReady();
    const existing = await this.repo.findSchoolById(schoolId);
    if (!existing) {
      throw new HttpError(404, 'SCHOOL_NOT_FOUND', 'School was not found.');
    }

    const oldKey = existing.logoObjectKey ?? null;
    const updated = await this.repo.updateSchoolLogo(schoolId, null);

    if (oldKey && this.storage) {
      await this.storage.deletePhoto(oldKey).catch(() => {});
    }

    await this.auditRepo.append({
      actorUserId,
      schoolId,
      action: 'platform.school.logo_removed',
      resourceType: 'school',
      resourceId: schoolId,
      metadata: { hadPrevious: Boolean(oldKey) },
      requestId,
    });
    return updated;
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
