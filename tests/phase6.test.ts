import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { createApiApp } from '../src/server/app.ts';
import { sanitizeAuditMetadata, type AuditEventInput } from '../src/server/modules/audit/index.ts';
import type { AuditRepository } from '../src/server/modules/audit/repository.ts';
import type {
  AuthRepository,
  StoredSessionRecord,
  StoredUserRecord,
} from '../src/server/modules/auth/repository.ts';
import type { CertificatesRepository } from '../src/server/modules/certificates/repository.ts';
import type { CommunicationsRepository } from '../src/server/modules/communications/repository.ts';
import type { PeopleRepository } from '../src/server/modules/people/repository.ts';
import type { SchoolRepository } from '../src/server/modules/schools/repository.ts';
import {
  computeMonthlySmsBilling,
  type SmsRepository,
} from '../src/server/modules/sms/repository.ts';
import { InMemoryPhotoStorageAdapter } from '../src/server/modules/storage/localAdapter.ts';
import { roundMoney } from '../src/shared/domainValidation.ts';

const TEST_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
import type {
  GuardianDto,
  StudentDto,
  StudentGuardianLinkDto,
  TeacherProfileDto,
} from '../src/shared/domainTypes.ts';
import type {
  AwardDefinitionDto,
  NoticeDto,
  SmsDispatchLogDto,
  SmsTransactionDto,
  SmsWalletDto,
  StudentCertificateDto,
} from '../src/shared/phase6Types.ts';
import type {
  AuditLogDto,
  MembershipStatus,
  RoleKey,
  SchoolMembershipDto,
  SchoolMembershipWithUserDto,
  SchoolRecordDto,
  UserIdentityDto,
} from '../src/shared/types.ts';

function createPhase6InMemoryRepos() {
  const users = new Map<string, StoredUserRecord>();
  const schools = new Map<string, SchoolRecordDto>();
  const memberships = new Map<
    string,
    {
      id: string;
      userId: string;
      schoolId: string | null;
      scope: 'platform' | 'school';
      roleKeys: RoleKey[];
      status: MembershipStatus;
      createdAt: string;
      updatedAt: string;
    }
  >();
  const sessions = new Map<string, StoredSessionRecord>();
  const audits: AuditLogDto[] = [];

  const students = new Map<string, StudentDto>();
  const guardians = new Map<string, GuardianDto>();
  const guardianLinks = new Map<string, StudentGuardianLinkDto>();
  const teachers = new Map<string, TeacherProfileDto>();

  const notices = new Map<string, NoticeDto>();
  const wallets = new Map<string, SmsWalletDto>();
  const smsTxs = new Map<string, SmsTransactionDto>();
  const smsLogs = new Map<string, SmsDispatchLogDto>();
  const awards = new Map<string, AwardDefinitionDto>();
  const certificates = new Map<string, StudentCertificateDto>();

  const toUserDto = (u: StoredUserRecord): UserIdentityDto => ({
    id: u.id,
    email: u.email,
    fullName: u.fullName,
    isPlatformActive: u.isPlatformActive,
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
  });

  const toMembershipDto = (id: string): SchoolMembershipDto => {
    const m = memberships.get(id)!;
    const school = m.schoolId ? schools.get(m.schoolId) : null;
    return {
      id: m.id,
      userId: m.userId,
      schoolId: m.schoolId,
      schoolName: school?.name ?? null,
      schoolCode: school?.code ?? null,
      scope: m.scope,
      roleKeys: [...m.roleKeys],
      status: m.status,
      createdAt: m.createdAt,
      updatedAt: m.updatedAt,
    };
  };

  const toMembershipWithUserDto = (id: string): SchoolMembershipWithUserDto => {
    const base = toMembershipDto(id);
    const u = users.get(base.userId)!;
    return { ...base, userEmail: u.email, userFullName: u.fullName };
  };

  const authRepo: AuthRepository = {
    async countPlatformSuperAdmins() {
      let c = 0;
      for (const m of memberships.values()) {
        if (m.scope === 'platform' && m.status === 'active' && m.roleKeys.includes('platform_super_admin')) c++;
      }
      return c;
    },
    async createPlatformSuperAdmin(input) {
      const now = new Date().toISOString();
      const userId = crypto.randomUUID();
      const u: StoredUserRecord = {
        id: userId,
        email: input.email,
        fullName: input.fullName,
        passwordHash: input.passwordHash,
        isPlatformActive: true,
        createdAt: now,
        updatedAt: now,
      };
      users.set(userId, u);
      const mid = crypto.randomUUID();
      memberships.set(mid, {
        id: mid,
        userId,
        schoolId: null,
        scope: 'platform',
        roleKeys: ['platform_super_admin'],
        status: 'active',
        createdAt: now,
        updatedAt: now,
      });
      return { user: toUserDto(u), membership: toMembershipDto(mid) };
    },
    async findUserByEmail(email) {
      for (const u of users.values()) if (u.email === email) return u;
      return null;
    },
    async findUserById(userId) {
      const u = users.get(userId);
      return u ? toUserDto(u) : null;
    },
    async updateUserAvatar(userId, avatarObjectKey) {
      const u = users.get(userId);
      if (!u) throw new Error('USER_NOT_FOUND');
      u.avatarObjectKey = avatarObjectKey;
      u.avatarUrl = avatarObjectKey ? `/api/v1/media/users/${userId}/avatar` : null;
      u.updatedAt = new Date().toISOString();
      return toUserDto(u);
    },
    async listMembershipsForUser(userId) {
      return Array.from(memberships.values())
        .filter((m) => m.userId === userId)
        .map((m) => toMembershipDto(m.id));
    },
    async createSession(input) {
      const s: StoredSessionRecord = {
        id: crypto.randomUUID(),
        userId: input.userId,
        tokenHash: input.tokenHash,
        activeMembershipId: input.activeMembershipId,
        expiresAt: input.expiresAt.toISOString(),
        revokedAt: null,
      };
      sessions.set(s.id, s);
      return s;
    },
    async findActiveSessionByTokenHash(tokenHash) {
      for (const s of sessions.values()) {
        if (s.tokenHash === tokenHash && !s.revokedAt && Date.parse(s.expiresAt) > Date.now()) return s;
      }
      return null;
    },
    async updateSessionActiveMembership(sessionId, membershipId) {
      const s = sessions.get(sessionId);
      if (s) s.activeMembershipId = membershipId;
    },
    async revokeSessionByTokenHash(tokenHash) {
      for (const s of sessions.values()) {
        if (s.tokenHash === tokenHash && !s.revokedAt) s.revokedAt = new Date().toISOString();
      }
    },
  };

  const schoolRepo: SchoolRepository = {
    async listSchools() {
      return Array.from(schools.values());
    },
    async findSchoolById(schoolId) {
      return schools.get(schoolId) ?? null;
    },
    async findSchoolByCode(code) {
      for (const s of schools.values()) if (s.code === code) return s;
      return null;
    },
    async createSchool(input) {
      const now = new Date().toISOString();
      const id = crypto.randomUUID();
      const s: SchoolRecordDto = {
        id,
        code: input.code,
        name: input.name,
        region: input.region,
        logoObjectKey: input.logoObjectKey ?? null,
        logoUrl: input.logoObjectKey ? `/api/v1/media/schools/${id}/logo` : null,
        contactEmail: input.contactEmail,
        phone: input.phone ?? null,
        address: input.address ?? null,
        proprietorName: input.proprietorName ?? null,
        proprietorPhone: input.proprietorPhone ?? null,
        proprietorEmail: input.proprietorEmail ?? null,
        status: 'pending_activation',
        createdAt: now,
        updatedAt: now,
      };
      schools.set(s.id, s);
      return s;
    },
    async updateSchoolStatus(schoolId, status) {
      const s = schools.get(schoolId)!;
      const updated = { ...s, status, updatedAt: new Date().toISOString() };
      schools.set(schoolId, updated);
      return updated;
    },
    async updateSchoolDetails(schoolId, input) {
      const s = schools.get(schoolId)!;
      const updated: SchoolRecordDto = {
        ...s,
        name: input.name,
        code: input.code ?? s.code,
        region: input.region,
        contactEmail: input.contactEmail,
        phone: input.phone ?? null,
        address: input.address ?? null,
        proprietorName: input.proprietorName ?? null,
        proprietorPhone: input.proprietorPhone ?? null,
        proprietorEmail: input.proprietorEmail ?? null,
        updatedAt: new Date().toISOString(),
      };
      schools.set(schoolId, updated);
      return updated;
    },
    async updateSchoolLogo(schoolId, logoObjectKey) {
      const s = schools.get(schoolId)!;
      const updated: SchoolRecordDto = {
        ...s,
        logoObjectKey,
        logoUrl: logoObjectKey ? `/api/v1/media/schools/${schoolId}/logo` : null,
        updatedAt: new Date().toISOString(),
      };
      schools.set(schoolId, updated);
      return updated;
    },
    async updateSchoolSettings(schoolId, input) {
      const s = schools.get(schoolId)!;
      const updated = { ...s, ...input, updatedAt: new Date().toISOString() };
      schools.set(schoolId, updated);
      return updated;
    },
    async getCommandCentreSummary() {
      const all = Array.from(schools.values());
      return {
        totals: {
          totalSchools: all.length,
          activeSchools: all.filter((s) => s.status === 'active').length,
          pendingSchools: all.filter((s) => s.status === 'pending_activation').length,
          suspendedSchools: all.filter((s) => s.status === 'suspended').length,
          totalStudents: 0,
          totalTeachersAndStaff: 0,
          subscriptionRevenueGhs: 0,
          outstandingPaymentsGhs: 0,
          approachingDueCount: 0,
          overdueCount: 0,
        },
        schools: all.map((s) => ({
          id: s.id,
          code: s.code,
          name: s.name,
          region: s.region,
          logoObjectKey: s.logoObjectKey ?? null,
          logoUrl: s.logoUrl ?? null,
          proprietorName: s.proprietorName ?? null,
          proprietorPhone: s.proprietorPhone ?? null,
          proprietorEmail: s.proprietorEmail ?? null,
          contactEmail: s.contactEmail,
          phone: s.phone,
          enrolledStudents: 0,
          teachersAndStaff: 0,
          subscriptionStatus: 'none' as const,
          subscriptionPlanName: null,
          subscriptionDueDate: null,
          subscriptionAmountGhs: 0,
          schoolStatus: s.status,
          createdAt: s.createdAt,
        })),
        notifications: [],
      };
    },
    async getSchoolProfile(schoolId) {
      const school = schools.get(schoolId);
      if (!school) return null;
      return {
        school,
        stats: {
          enrolledStudents: 0,
          teachersCount: 0,
          staffCount: 0,
          totalMembers: 0,
        },
        currentSubscription: null,
        subscriptionHistory: [],
        sms: {
          creditBalance: 0,
          senderId: null,
          unitCostGhs: 0,
          totalTopUpsGhs: 0,
          totalDispatches: 0,
          recentDispatchCount: 0,
        },
        recentAuditLogs: audits.filter((a) => a.schoolId === schoolId).slice(0, 20),
      };
    },
    async listSchoolMemberships(schoolId) {
      return Array.from(memberships.values())
        .filter((m) => m.scope === 'school' && m.schoolId === schoolId)
        .map((m) => toMembershipWithUserDto(m.id));
    },
    async findSchoolMembershipById(schoolId, membershipId) {
      const m = memberships.get(membershipId);
      return m && m.scope === 'school' && m.schoolId === schoolId ? toMembershipWithUserDto(m.id) : null;
    },
    async createOrAttachSchoolMembership(input) {
      let existingUser = Array.from(users.values()).find((u) => u.email === input.email);
      const now = new Date().toISOString();
      if (!existingUser) {
        existingUser = {
          id: crypto.randomUUID(),
          email: input.email,
          fullName: input.fullName,
          passwordHash: input.passwordHash,
          isPlatformActive: true,
          createdAt: now,
          updatedAt: now,
        };
        users.set(existingUser.id, existingUser);
      }
      const id = crypto.randomUUID();
      memberships.set(id, {
        id,
        userId: existingUser.id,
        schoolId: input.schoolId,
        scope: 'school',
        roleKeys: [...input.roleKeys],
        status: input.status,
        createdAt: now,
        updatedAt: now,
      });
      return toMembershipWithUserDto(id);
    },
    async updateSchoolMembershipStatus(schoolId, membershipId, status) {
      const m = memberships.get(membershipId)!;
      if (m.schoolId !== schoolId) throw new Error('MEMBERSHIP_NOT_FOUND');
      m.status = status;
      m.updatedAt = new Date().toISOString();
      return toMembershipWithUserDto(m.id);
    },
  };

  const auditRepo: AuditRepository = {
    async append(event: AuditEventInput) {
      const entry: AuditLogDto = {
        id: crypto.randomUUID(),
        actorUserId: event.actorUserId,
        actorEmail: users.get(event.actorUserId)?.email ?? null,
        schoolId: event.schoolId,
        action: event.action,
        resourceType: event.resourceType,
        resourceId: event.resourceId ?? null,
        metadata: sanitizeAuditMetadata(event.metadata),
        requestId: event.requestId ?? null,
        createdAt: new Date().toISOString(),
      };
      audits.unshift(entry);
      return entry;
    },
    async listPlatformLogs(limit = 50) {
      return audits.slice(0, limit);
    },
    async listSchoolLogs(schoolId, limit = 50) {
      return audits.filter((a) => a.schoolId === schoolId).slice(0, limit);
    },
  };

  const peopleRepo: PeopleRepository = {
    async listTeachers(schoolId) {
      return Array.from(teachers.values()).filter((t) => t.schoolId === schoolId);
    },
    async createTeacher(schoolId, input) {
      const t: TeacherProfileDto = {
        id: crypto.randomUUID(),
        schoolId,
        userId: input.userId ?? null,
        staffCode: input.staffCode,
        fullName: input.fullName,
        email: input.email ?? null,
        phone: input.phone ?? null,
        qualification: input.qualification ?? null,
        photoObjectKey: null,
        status: 'active',
        createdAt: new Date().toISOString(),
      };
      teachers.set(t.id, t);
      return t;
    },
    async listStudents(schoolId) {
      return Array.from(students.values()).filter((s) => s.schoolId === schoolId);
    },
    async createStudent(schoolId, input) {
      const s: StudentDto = {
        id: crypto.randomUUID(),
        schoolId,
        admissionNumber: input.admissionNumber,
        firstName: input.firstName,
        lastName: input.lastName,
        fullName: `${input.firstName} ${input.lastName}`,
        gender: input.gender,
        dateOfBirth: input.dateOfBirth ?? null,
        classId: input.classId,
        house: null,
        photoObjectKey: null,
        status: 'active',
        createdAt: new Date().toISOString(),
      };
      students.set(s.id, s);
      return s;
    },
    async listGuardians(schoolId) {
      return Array.from(guardians.values()).filter((g) => g.schoolId === schoolId);
    },
    async createGuardian(schoolId, input) {
      const g: GuardianDto = {
        id: crypto.randomUUID(),
        schoolId,
        userId: input.userId ?? null,
        fullName: input.fullName,
        phone: input.phone,
        email: input.email ?? null,
        occupation: null,
        createdAt: new Date().toISOString(),
      };
      guardians.set(g.id, g);
      return g;
    },
    async linkStudentGuardian(schoolId, input) {
      const l: StudentGuardianLinkDto = {
        id: crypto.randomUUID(),
        schoolId,
        studentId: input.studentId,
        guardianId: input.guardianId,
        relationship: input.relationship,
        isPrimary: Boolean(input.isPrimary),
        createdAt: new Date().toISOString(),
      };
      guardianLinks.set(l.id, l);
      return l;
    },
    async listGuardianLinks(schoolId) {
      return Array.from(guardianLinks.values()).filter((l) => l.schoolId === schoolId);
    },
    async listWardsForGuardianUser(schoolId, userId) {
      const gIds = new Set(
        Array.from(guardians.values())
          .filter((g) => g.schoolId === schoolId && g.userId === userId)
          .map((g) => g.id),
      );
      const sIds = new Set(
        Array.from(guardianLinks.values())
          .filter((l) => l.schoolId === schoolId && gIds.has(l.guardianId))
          .map((l) => l.studentId),
      );
      return Array.from(students.values()).filter((s) => s.schoolId === schoolId && sIds.has(s.id));
    },
  };

  const communicationsRepo: CommunicationsRepository = {
    async listNotices(schoolId, filter) {
      return Array.from(notices.values()).filter((n) => {
        if (n.schoolId !== schoolId) return false;
        if (filter?.publishedOnly && n.status !== 'published') return false;
        if (filter?.audiences) {
          const audMatch = filter.audiences.includes(n.audience);
          const clsMatch =
            n.audience === 'class' &&
            Boolean(n.targetClassId && filter.classIds?.includes(n.targetClassId));
          if (!audMatch && !clsMatch) return false;
        }
        return true;
      });
    },
    async createNotice(schoolId, input) {
      const now = new Date().toISOString();
      const n: NoticeDto = {
        id: crypto.randomUUID(),
        schoolId,
        title: input.title,
        body: input.body,
        category: input.category,
        audience: input.audience,
        targetClassId: input.targetClassId ?? null,
        status: input.publishNow ? 'published' : 'draft',
        publishedAt: input.publishNow ? now : null,
        createdByUserId: input.createdByUserId,
        createdAt: now,
      };
      notices.set(n.id, n);
      return n;
    },
    async updateNoticeStatus(schoolId, noticeId, status) {
      const existing = notices.get(noticeId);
      if (!existing || existing.schoolId !== schoolId) throw new Error('NOTICE_NOT_FOUND');
      const updated: NoticeDto = {
        ...existing,
        status,
        publishedAt: status === 'published' ? existing.publishedAt ?? new Date().toISOString() : existing.publishedAt,
      };
      notices.set(noticeId, updated);
      return updated;
    },
  };

  const smsRepo: SmsRepository = {
    async listAllWallets() {
      return Array.from(wallets.values());
    },
    async getOrCreateWallet(schoolId) {
      const existing = wallets.get(schoolId);
      if (existing) return existing;
      const school = schools.get(schoolId);
      const created: SmsWalletDto = {
        id: crypto.randomUUID(),
        schoolId,
        schoolName: school?.name,
        schoolCode: school?.code,
        senderId: null,
        creditBalance: 0,
        unitCostGhs: 0.05,
        updatedAt: new Date().toISOString(),
      };
      wallets.set(schoolId, created);
      return created;
    },
    async topUpWallet(input) {
      const w = await smsRepo.getOrCreateWallet(input.schoolId);
      const updated: SmsWalletDto = {
        ...w,
        creditBalance: w.creditBalance + input.credits,
        senderId: input.senderId ?? w.senderId,
        unitCostGhs: input.unitCostGhs ?? w.unitCostGhs,
        updatedAt: new Date().toISOString(),
      };
      wallets.set(input.schoolId, updated);
      const tx: SmsTransactionDto = {
        id: crypto.randomUUID(),
        schoolId: input.schoolId,
        walletId: w.id,
        type: 'top_up',
        credits: input.credits,
        amountGhs: roundMoney(input.amountGhs),
        reference: input.reference ?? null,
        notes: input.notes ?? null,
        recordedByUserId: input.recordedByUserId,
        createdAt: new Date().toISOString(),
      };
      smsTxs.set(tx.id, tx);
      return { wallet: updated, transaction: tx };
    },
    async listTransactions(schoolId) {
      return Array.from(smsTxs.values()).filter((t) => t.schoolId === schoolId);
    },
    async listDispatchLogs(schoolId) {
      return Array.from(smsLogs.values()).filter((l) => l.schoolId === schoolId);
    },
    async getMonthlyBillingRecords(schoolId) {
      const school = schools.get(schoolId);
      return computeMonthlySmsBilling(
        schoolId,
        Array.from(smsTxs.values()).filter((t) => t.schoolId === schoolId),
        Array.from(smsLogs.values()).filter((l) => l.schoolId === schoolId),
        school ? { schoolName: school.name, schoolCode: school.code } : undefined,
      );
    },
    async listPlatformMonthlyBillingRecords() {
      const sids = new Set<string>([
        ...wallets.keys(),
        ...Array.from(smsTxs.values()).map((t) => t.schoolId),
        ...Array.from(smsLogs.values()).map((l) => l.schoolId),
      ]);
      const out = [];
      for (const sid of sids) {
        const school = schools.get(sid);
        out.push(
          ...computeMonthlySmsBilling(
            sid,
            Array.from(smsTxs.values()).filter((t) => t.schoolId === sid),
            Array.from(smsLogs.values()).filter((l) => l.schoolId === sid),
            school ? { schoolName: school.name, schoolCode: school.code } : undefined,
          ),
        );
      }
      return out;
    },
    async reserveDispatch(schoolId, input) {
      if (input.idempotencyKey) {
        for (const existing of smsLogs.values()) {
          if (existing.schoolId === schoolId && existing.idempotencyKey === input.idempotencyKey) {
            const current = await smsRepo.getOrCreateWallet(schoolId);
            return { wallet: current, log: existing, deduplicated: true };
          }
        }
      }
      const w = await smsRepo.getOrCreateWallet(schoolId);
      const needed = input.recipientCount * input.segments;
      if (w.creditBalance < needed) throw new Error('INSUFFICIENT_SMS_CREDITS');
      const totalCost = roundMoney(needed * w.unitCostGhs);
      const updated: SmsWalletDto = {
        ...w,
        creditBalance: w.creditBalance - needed,
        updatedAt: new Date().toISOString(),
      };
      wallets.set(schoolId, updated);
      const now = new Date().toISOString();
      const tx: SmsTransactionDto = {
        id: crypto.randomUUID(),
        schoolId,
        walletId: w.id,
        type: 'usage_debit',
        credits: -needed,
        amountGhs: totalCost,
        reference: null,
        idempotencyKey: input.idempotencyKey ? `debit:${input.idempotencyKey}` : null,
        notes: `SMS batch (${input.audience})`,
        recordedByUserId: input.createdByUserId,
        createdAt: now,
      };
      smsTxs.set(tx.id, tx);
      const log: SmsDispatchLogDto = {
        id: crypto.randomUUID(),
        schoolId,
        walletId: w.id,
        idempotencyKey: input.idempotencyKey ?? null,
        audience: input.audience,
        recipientCount: input.recipientCount,
        segments: input.segments,
        creditsUsed: needed,
        unitCostGhs: w.unitCostGhs,
        totalCostGhs: totalCost,
        messagePreview: input.messagePreview,
        senderId: updated.senderId,
        status: 'queued',
        providerName: input.providerName,
        providerMessageId: null,
        providerErrorCode: null,
        providerNote: 'Credits reserved; dispatch queued.',
        providerMetadata: null,
        reconciledAt: null,
        createdByUserId: input.createdByUserId,
        createdAt: now,
        updatedAt: now,
      };
      smsLogs.set(log.id, log);
      return { wallet: updated, log, deduplicated: false };
    },
    async finalizeDispatch(schoolId, input) {
      const existing = smsLogs.get(input.dispatchId);
      if (!existing || existing.schoolId !== schoolId) throw new Error('DISPATCH_NOT_FOUND');
      const now = new Date().toISOString();
      const updatedLog: SmsDispatchLogDto = {
        ...existing,
        status: input.status,
        providerName: input.providerName,
        providerMessageId: input.providerMessageId ?? null,
        providerErrorCode: input.providerErrorCode ?? null,
        providerNote: input.providerNote,
        providerMetadata: input.metadata ?? null,
        updatedAt: now,
      };
      smsLogs.set(existing.id, updatedLog);
      let wallet = await smsRepo.getOrCreateWallet(schoolId);
      if (input.refundCredits && input.status === 'failed' && existing.creditsUsed > 0) {
        const refundKey = `refund:${existing.id}`;
        const hasRefund = Array.from(smsTxs.values()).some(
          (t) => t.schoolId === schoolId && t.idempotencyKey === refundKey,
        );
        if (!hasRefund) {
          wallet = {
            ...wallet,
            creditBalance: wallet.creditBalance + existing.creditsUsed,
            updatedAt: now,
          };
          wallets.set(schoolId, wallet);
          const refundTx: SmsTransactionDto = {
            id: crypto.randomUUID(),
            schoolId,
            walletId: wallet.id,
            type: 'refund',
            credits: existing.creditsUsed,
            amountGhs: existing.totalCostGhs,
            reference: input.providerErrorCode ?? 'DISPATCH_FAILED',
            idempotencyKey: refundKey,
            notes: `Automatic refund for failed SMS batch (${existing.id.slice(0, 8)})`,
            recordedByUserId: input.actorUserId,
            createdAt: now,
          };
          smsTxs.set(refundTx.id, refundTx);
        }
      }
      return { wallet, log: updatedLog };
    },
    async reconcileWebhookStatus(input) {
      const existing = Array.from(smsLogs.values()).find(
        (l) => l.providerName === input.providerName && l.providerMessageId === input.providerMessageId,
      );
      if (!existing) return null;
      const now = new Date().toISOString();
      const updated: SmsDispatchLogDto = {
        ...existing,
        status: input.status,
        providerNote: input.providerNote ?? existing.providerNote,
        providerMetadata: { ...(existing.providerMetadata ?? {}), ...(input.metadata ?? {}) },
        reconciledAt: now,
        updatedAt: now,
      };
      smsLogs.set(existing.id, updated);
      return updated;
    },
    async recordDispatch(schoolId, input) {
      const reserved = await smsRepo.reserveDispatch(schoolId, {
        audience: input.audience,
        recipientCount: input.recipientCount,
        segments: input.segments,
        messagePreview: input.messagePreview,
        providerName: input.providerName,
        idempotencyKey: input.idempotencyKey,
        createdByUserId: input.createdByUserId,
      });
      if (reserved.deduplicated) return reserved;
      const finalized = await smsRepo.finalizeDispatch(schoolId, {
        dispatchId: reserved.log.id,
        status: input.status,
        providerName: input.providerName,
        providerNote: input.providerNote,
        refundCredits: input.status === 'failed',
        actorUserId: input.createdByUserId,
      });
      return { ...finalized, deduplicated: false };
    },
  };

  const certificatesRepo: CertificatesRepository = {
    async listAwards(schoolId) {
      return Array.from(awards.values()).filter((a) => a.schoolId === schoolId);
    },
    async createAward(schoolId, input) {
      const a: AwardDefinitionDto = {
        id: crypto.randomUUID(),
        schoolId,
        name: input.name,
        category: input.category,
        description: input.description ?? null,
        createdAt: new Date().toISOString(),
      };
      awards.set(a.id, a);
      return a;
    },
    async listCertificates(schoolId, filter) {
      if (filter?.studentIds && filter.studentIds.length === 0) return [];
      return Array.from(certificates.values()).filter((c) => {
        if (c.schoolId !== schoolId) return false;
        if (filter?.studentId && c.studentId !== filter.studentId) return false;
        if (filter?.studentIds && !filter.studentIds.includes(c.studentId)) return false;
        if (filter?.issuedOnly && c.status !== 'issued') return false;
        return true;
      });
    },
    async issueCertificate(schoolId, input) {
      const st = students.get(input.studentId);
      const c: StudentCertificateDto = {
        id: crypto.randomUUID(),
        schoolId,
        schoolName: schools.get(schoolId)?.name,
        studentId: input.studentId,
        studentName: st?.fullName,
        admissionNumber: st?.admissionNumber,
        termId: input.termId,
        termName: 'term_1',
        academicYearLabel: '2026/2027',
        awardId: input.awardId ?? null,
        awardName: input.awardId ? awards.get(input.awardId)?.name ?? null : null,
        certificateNumber: `CERT-2026-${Math.floor(100000 + Math.random() * 900000)}`,
        title: input.title,
        category: input.category,
        citation: input.citation ?? null,
        status: 'issued',
        issuedAt: new Date().toISOString(),
        issuedByUserId: input.issuedByUserId,
        revokedAt: null,
        revocationReason: null,
      };
      certificates.set(c.id, c);
      return c;
    },
    async revokeCertificate(schoolId, certificateId, _actorUserId, reason) {
      const existing = certificates.get(certificateId);
      if (!existing || existing.schoolId !== schoolId) throw new Error('CERTIFICATE_NOT_FOUND');
      if (existing.status === 'revoked') throw new Error('ALREADY_REVOKED');
      const updated: StudentCertificateDto = {
        ...existing,
        status: 'revoked',
        revokedAt: new Date().toISOString(),
        revocationReason: reason,
      };
      certificates.set(certificateId, updated);
      return updated;
    },
  };

  return {
    audits,
    students,
    guardians,
    guardianLinks,
    authRepo,
    schoolRepo,
    auditRepo,
    peopleRepo,
    communicationsRepo,
    smsRepo,
    certificatesRepo,
  };
}

describe('Phase 6 — Communications, SMS Billing & Certificates', () => {
  let server: http.Server;
  let baseUrl: string;
  let repos: ReturnType<typeof createPhase6InMemoryRepos>;

  let adminToken = '';
  let schoolAId = '';
  let schoolBId = '';
  let headAToken = '';
  let headBToken = '';
  let teacherToken = '';
  let parentToken = '';
  let wardId = '';
  let otherStudentId = '';
  const class1Id = crypto.randomUUID();
  const class2Id = crypto.randomUUID();
  const termId = crypto.randomUUID();

  before(async () => {
    repos = createPhase6InMemoryRepos();
    const app = createApiApp(
      {
        nodeEnv: 'test',
        port: 0,
        appUrl: 'http://localhost',
        corsAllowedOrigin: 'http://localhost:3000',
        databaseConfigured: true,
        databaseConnectionStatus: 'not_checked',
        authConfigured: true,
        storageProvider: 'local',
        storageLocalDir: './var/uploads',
        smsConfigured: false,
        smsProvider: null,
      },
      {
        authRepo: repos.authRepo,
        schoolRepo: repos.schoolRepo,
        auditRepo: repos.auditRepo,
        peopleRepo: repos.peopleRepo,
        communicationsRepo: repos.communicationsRepo,
        smsRepo: repos.smsRepo,
        certificatesRepo: repos.certificatesRepo,
        storage: new InMemoryPhotoStorageAdapter(),
      },
    );

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Bind failed');
    baseUrl = `http://127.0.0.1:${addr.port}`;

    const boot = await fetch(`${baseUrl}/api/v1/auth/bootstrap-admin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Super Admin',
        email: 'super@eduvo.example.gh',
        password: 'SuperPassword123',
      }),
    });
    adminToken = ((await boot.json()) as { token: string }).token;

    const createSchool = async (name: string, code: string) => {
      const r = await fetch(`${baseUrl}/api/v1/schools`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          name,
          code,
          region: 'Greater Accra',
          contactEmail: `${code.toLowerCase()}@example.gh`,
          logoDataUrl: TEST_PNG_DATA_URL,
        }),
      });
      return ((await r.json()) as { data: SchoolRecordDto }).data.id;
    };
    schoolAId = await createSchool('Accra School A', 'ASA-01');
    schoolBId = await createSchool('Accra School B', 'ASB-02');

    const addAndLogin = async (schoolId: string, fullName: string, email: string, role: RoleKey) => {
      const m = await fetch(`${baseUrl}/api/v1/schools/${schoolId}/memberships`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ fullName, email, roleKeys: [role], temporaryPassword: 'TestPassword123' }),
      });
      const userId = ((await m.json()) as { data: SchoolMembershipWithUserDto }).data.userId;
      const login = await fetch(`${baseUrl}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'TestPassword123' }),
      });
      return { token: ((await login.json()) as { token: string }).token, userId };
    };

    headAToken = (await addAndLogin(schoolAId, 'Head A', 'heada@eduvo.gh', 'headteacher')).token;
    headBToken = (await addAndLogin(schoolBId, 'Head B', 'headb@eduvo.gh', 'headteacher')).token;
    teacherToken = (await addAndLogin(schoolAId, 'Teacher A', 'teach@eduvo.gh', 'teacher')).token;
    const parent = await addAndLogin(schoolAId, 'Parent A', 'parent@eduvo.gh', 'parent_guardian');
    parentToken = parent.token;

    // Seed two students + guardian link for Parent A -> wardId (in class1Id)
    const st1 = await repos.peopleRepo.createStudent(schoolAId, {
      admissionNumber: 'ADM-101',
      firstName: 'Kofi',
      lastName: 'Mensah',
      gender: 'male',
      classId: class1Id,
    });
    const st2 = await repos.peopleRepo.createStudent(schoolAId, {
      admissionNumber: 'ADM-102',
      firstName: 'Ama',
      lastName: 'Owusu',
      gender: 'female',
      classId: class2Id,
    });
    wardId = st1.id;
    otherStudentId = st2.id;
    const g = await repos.peopleRepo.createGuardian(schoolAId, {
      fullName: 'Parent A',
      phone: '+233 24 111 2222',
      userId: parent.userId,
    });
    await repos.peopleRepo.linkStudentGuardian(schoolAId, {
      studentId: wardId,
      guardianId: g.id,
      relationship: 'Parent',
      isPrimary: true,
    });
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it('scopes published notices by audience and class across teachers, parents, and tenants', async () => {
    // Draft (hidden from teacher & parent)
    await fetch(`${baseUrl}/api/v1/communications`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${headAToken}` },
      body: JSON.stringify({
        title: 'Internal Draft',
        body: 'Should remain invisible until published.',
        category: 'general',
        audience: 'all',
        publishNow: false,
      }),
    });

    // Published notice for parents
    const nParent = await fetch(`${baseUrl}/api/v1/communications`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${headAToken}` },
      body: JSON.stringify({
        title: 'PTA Meeting',
        body: 'Term 1 PTA meeting holds on Friday at 9:00 AM.',
        category: 'announcement',
        audience: 'parents',
        publishNow: true,
      }),
    });
    assert.equal(nParent.status, 201);

    // Published notice for ward's class (class1Id)
    await fetch(`${baseUrl}/api/v1/communications`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${headAToken}` },
      body: JSON.stringify({
        title: 'Class 1 Exam Notice',
        body: 'Bring mathematical sets for Friday paper.',
        category: 'exam_notice',
        audience: 'class',
        targetClassId: class1Id,
        publishNow: true,
      }),
    });

    // Published notice for teachers only
    await fetch(`${baseUrl}/api/v1/communications`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${headAToken}` },
      body: JSON.stringify({
        title: 'Staff Briefing',
        body: 'Score entry closes on Thursday.',
        category: 'exam_notice',
        audience: 'teachers',
        publishNow: true,
      }),
    });

    // Teacher sees only Staff Briefing (not draft, not parent/class)
    const tList = await fetch(`${baseUrl}/api/v1/communications`, {
      headers: { Authorization: `Bearer ${teacherToken}` },
    });
    assert.equal(tList.status, 200);
    const tTitles = ((await tList.json()) as { data: NoticeDto[] }).data.map((n) => n.title);
    assert.deepEqual(tTitles, ['Staff Briefing']);

    // Parent sees PTA Meeting + Class 1 Exam Notice
    const pList = await fetch(`${baseUrl}/api/v1/communications/my-notices`, {
      headers: { Authorization: `Bearer ${parentToken}` },
    });
    assert.equal(pList.status, 200);
    const pTitles = ((await pList.json()) as { data: NoticeDto[] }).data.map((n) => n.title).sort();
    assert.deepEqual(pTitles, ['Class 1 Exam Notice', 'PTA Meeting']);

    // School B sees zero notices from School A
    const bList = await fetch(`${baseUrl}/api/v1/communications`, {
      headers: { Authorization: `Bearer ${headBToken}` },
    });
    assert.equal(((await bList.json()) as { data: NoticeDto[] }).data.length, 0);
  });

  it('tracks SMS credit top-ups, deducts metered dispatches honestly, and blocks overdraft', async () => {
    // Non-admin cannot top up
    const denied = await fetch(`${baseUrl}/api/v1/sms/top-up`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${headAToken}` },
      body: JSON.stringify({ schoolId: schoolAId, credits: 100, amountGhs: 5 }),
    });
    assert.equal(denied.status, 403);

    // Super Admin tops up 100 credits
    const top = await fetch(`${baseUrl}/api/v1/sms/top-up`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        schoolId: schoolAId,
        credits: 100,
        amountGhs: 5,
        senderId: 'EDUVOSCH',
        unitCostGhs: 0.05,
        reference: 'MM-SMS-01',
      }),
    });
    assert.equal(top.status, 201);
    const topData = (await top.json()) as { data: { wallet: SmsWalletDto } };
    assert.equal(topData.data.wallet.creditBalance, 100);
    assert.equal(topData.data.wallet.senderId, 'EDUVOSCH');

    // School dispatches 40 recipients × 1 segment (honestly queued_no_gateway)
    const dispatch = await fetch(`${baseUrl}/api/v1/sms/dispatch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${headAToken}` },
      body: JSON.stringify({
        audience: 'parents',
        recipientCount: 40,
        message: 'Reminder: End-of-term examinations begin next Monday.',
      }),
    });
    assert.equal(dispatch.status, 201);
    const dData = (await dispatch.json()) as {
      data: { wallet: SmsWalletDto; log: SmsDispatchLogDto };
    };
    assert.equal(dData.data.log.creditsUsed, 40);
    assert.equal(dData.data.log.status, 'queued_no_gateway');
    assert.equal(dData.data.wallet.creditBalance, 60);

    // Overdraft blocked (80 > 60)
    const overdraft = await fetch(`${baseUrl}/api/v1/sms/dispatch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${headAToken}` },
      body: JSON.stringify({
        audience: 'parents',
        recipientCount: 80,
        message: 'This batch should fail due to insufficient credits.',
      }),
    });
    assert.equal(overdraft.status, 409);
    assert.equal(
      ((await overdraft.json()) as { error: { code: string } }).error.code,
      'INSUFFICIENT_SMS_CREDITS',
    );
  });

  it('issues verifiable certificates, isolates parent access to wards, and revokes non-destructively', async () => {
    const aw = await fetch(`${baseUrl}/api/v1/certificates/awards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${headAToken}` },
      body: JSON.stringify({
        name: 'Overall Best Student',
        category: 'academic_excellence',
        description: 'Highest term aggregate average.',
      }),
    });
    assert.equal(aw.status, 201);
    const awardId = ((await aw.json()) as { data: AwardDefinitionDto }).data.id;

    // Issue for ward + another student
    const c1 = await fetch(`${baseUrl}/api/v1/certificates`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${headAToken}` },
      body: JSON.stringify({
        studentId: wardId,
        termId,
        awardId,
        title: 'Certificate of Academic Excellence',
        category: 'academic_excellence',
      }),
    });
    assert.equal(c1.status, 201);
    const cert1 = ((await c1.json()) as { data: StudentCertificateDto }).data;
    assert.match(cert1.certificateNumber, /^CERT-2026-\d{6}$/);

    await fetch(`${baseUrl}/api/v1/certificates`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${headAToken}` },
      body: JSON.stringify({
        studentId: otherStudentId,
        termId,
        title: 'Most Improved Student',
        category: 'most_improved',
      }),
    });

    // Parent sees strictly their own ward's issued certificate
    const pCerts = await fetch(`${baseUrl}/api/v1/certificates/my-certificates`, {
      headers: { Authorization: `Bearer ${parentToken}` },
    });
    assert.equal(pCerts.status, 200);
    const pRows = ((await pCerts.json()) as { data: StudentCertificateDto[] }).data;
    assert.equal(pRows.length, 1);
    assert.equal(pRows[0].studentId, wardId);

    // Revoke non-destructively -> hidden from parent, retained for admin
    const rev = await fetch(`${baseUrl}/api/v1/certificates/${cert1.id}/revoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${headAToken}` },
      body: JSON.stringify({ reason: 'Rechecking final aggregate tally.' }),
    });
    assert.equal(rev.status, 200);
    assert.equal(((await rev.json()) as { data: StudentCertificateDto }).data.status, 'revoked');

    const pAfter = await fetch(`${baseUrl}/api/v1/certificates/my-certificates`, {
      headers: { Authorization: `Bearer ${parentToken}` },
    });
    assert.equal(((await pAfter.json()) as { data: StudentCertificateDto[] }).data.length, 0);

    // School B cannot view School A certificates
    const bCerts = await fetch(`${baseUrl}/api/v1/certificates`, {
      headers: { Authorization: `Bearer ${headBToken}` },
    });
    assert.equal(((await bCerts.json()) as { data: StudentCertificateDto[] }).data.length, 0);

    // Audit trail captures Phase 6 mutations
    assert.ok(repos.audits.some((a) => a.action === 'communications.notice.created'));
    assert.ok(repos.audits.some((a) => a.action === 'sms.wallet.topped_up'));
    assert.ok(repos.audits.some((a) => a.action === 'sms.batch.dispatched'));
    assert.ok(repos.audits.some((a) => a.action === 'certificates.revoked'));
  });
});
