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
import type { ExamsRepository } from '../src/server/modules/exams/repository.ts';
import type { FinanceRepository } from '../src/server/modules/finance/repository.ts';
import type { SchoolRepository } from '../src/server/modules/schools/repository.ts';
import { InMemoryPhotoStorageAdapter } from '../src/server/modules/storage/localAdapter.ts';
import { validateCreateSchoolMembership } from '../src/shared/validation.ts';

const TEST_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
import type {
  ExamDto,
  ExamScoreDto,
  FeeItemDto,
  FeePaymentDto,
  GradingScaleBandDto,
  StudentFeeInvoiceDto,
} from '../src/shared/domainTypes.ts';
import type { NoticeDto, StudentCertificateDto } from '../src/shared/phase6Types.ts';
import type {
  AuditLogDto,
  MembershipStatus,
  RoleKey,
  SchoolMembershipDto,
  SchoolMembershipWithUserDto,
  SchoolRecordDto,
  UserIdentityDto,
} from '../src/shared/types.ts';

function createSecurityRepos() {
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
  const validClasses = new Map<string, string>(); // classId -> schoolId
  const students = new Map<string, { schoolId: string; classId: string }>(); // studentId -> { schoolId, classId }
  const exams = new Map<string, ExamDto>();
  const feeItems = new Map<string, FeeItemDto>();
  const invoices = new Map<string, StudentFeeInvoiceDto>();
  const payments = new Map<string, FeePaymentDto>();
  const notices = new Map<string, NoticeDto>();
  const certificates = new Map<string, StudentCertificateDto>();
  const assignedTeachers = new Set<string>(); // `${schoolId}:${userId}:${classId}:${subjectId}`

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

  const financeRepo: FinanceRepository = {
    async listFeeItems(schoolId) {
      return Array.from(feeItems.values()).filter((i) => i.schoolId === schoolId);
    },
    async createFeeItem(schoolId, input) {
      if (input.classId && validClasses.get(input.classId) !== schoolId) {
        throw new Error('CLASS_NOT_FOUND');
      }
      const item: FeeItemDto = {
        id: crypto.randomUUID(),
        schoolId,
        termId: input.termId,
        classId: input.classId ?? null,
        name: input.name,
        amountGhs: input.amountGhs,
        isMandatory: input.isMandatory ?? true,
        createdAt: new Date().toISOString(),
      };
      feeItems.set(item.id, item);
      return item;
    },
    async listInvoices(schoolId) {
      return Array.from(invoices.values()).filter((i) => i.schoolId === schoolId);
    },
    async generateInvoicesForTerm() {
      return [];
    },
    async listPayments(schoolId) {
      return Array.from(payments.values()).filter((p) => p.schoolId === schoolId);
    },
    async recordPayment() {
      throw new Error('NOT_USED');
    },
    async reversePayment(schoolId, paymentId) {
      const p = payments.get(paymentId);
      if (!p || p.schoolId !== schoolId) throw new Error('PAYMENT_NOT_FOUND');
      return p;
    },
  };

  const examsRepo: ExamsRepository = {
    async listGradingBands(schoolId) {
      const b: GradingScaleBandDto = {
        id: crypto.randomUUID(),
        schoolId,
        label: 'A1',
        minScore: 80,
        maxScore: 100,
        gradePoint: 1,
        remark: 'Excellent',
      };
      return [b];
    },
    async listExams(schoolId) {
      return Array.from(exams.values()).filter((e) => e.schoolId === schoolId);
    },
    async findExamById(schoolId, examId) {
      const e = exams.get(examId);
      return e && e.schoolId === schoolId ? e : null;
    },
    async createExam(schoolId, input) {
      const e: ExamDto = {
        id: crypto.randomUUID(),
        schoolId,
        termId: input.termId,
        classId: input.classId,
        subjectId: input.subjectId,
        title: input.title,
        caMaxScore: input.caMaxScore,
        examMaxScore: input.examMaxScore,
        status: 'open',
        publishedAt: null,
        createdAt: new Date().toISOString(),
      };
      exams.set(e.id, e);
      return e;
    },
    async updateExamStatus(schoolId, examId, status) {
      const e = exams.get(examId);
      if (!e || e.schoolId !== schoolId) throw new Error('EXAM_NOT_FOUND');
      const updated = { ...e, status };
      exams.set(examId, updated);
      return updated;
    },
    async isTeacherAssignedToClassSubject(schoolId, userId, classId, subjectId) {
      return assignedTeachers.has(`${schoolId}:${userId}:${classId}:${subjectId}`);
    },
    async listScores() {
      return [];
    },
    async upsertScore(schoolId, input) {
      const exam = exams.get(input.examId);
      if (!exam || exam.schoolId !== schoolId) throw new Error('EXAM_NOT_FOUND');
      const student = students.get(input.studentId);
      if (!student || student.schoolId !== schoolId || student.classId !== exam.classId) {
        throw new Error('STUDENT_NOT_IN_CLASS');
      }
      const score: ExamScoreDto = {
        id: crypto.randomUUID(),
        schoolId,
        examId: input.examId,
        studentId: input.studentId,
        caScore: input.caScore,
        examScore: input.examScore,
        totalScore: input.totalScore,
        gradeLabel: input.gradeLabel,
        remark: input.remark,
        enteredByUserId: input.enteredByUserId,
        updatedAt: new Date().toISOString(),
      };
      return score;
    },
    async saveReportCardRemark() {},
    async buildReportCard() {
      return null;
    },
  };

  const communicationsRepo: CommunicationsRepository = {
    async listNotices(schoolId) {
      return Array.from(notices.values()).filter((n) => n.schoolId === schoolId);
    },
    async createNotice(schoolId, input) {
      const n: NoticeDto = {
        id: crypto.randomUUID(),
        schoolId,
        title: input.title,
        body: input.body,
        category: input.category,
        audience: input.audience,
        targetClassId: input.targetClassId ?? null,
        status: input.publishNow ? 'published' : 'draft',
        publishedAt: null,
        createdByUserId: input.createdByUserId,
        createdAt: new Date().toISOString(),
      };
      notices.set(n.id, n);
      return n;
    },
    async updateNoticeStatus(schoolId, noticeId, status) {
      const n = notices.get(noticeId);
      if (!n || n.schoolId !== schoolId) throw new Error('NOTICE_NOT_FOUND');
      const updated = { ...n, status };
      notices.set(noticeId, updated);
      return updated;
    },
  };

  const certificatesRepo: CertificatesRepository = {
    async listAwards() {
      return [];
    },
    async createAward() {
      throw new Error('NOT_USED');
    },
    async listCertificates(schoolId) {
      return Array.from(certificates.values()).filter((c) => c.schoolId === schoolId);
    },
    async issueCertificate(schoolId, input) {
      const c: StudentCertificateDto = {
        id: crypto.randomUUID(),
        schoolId,
        studentId: input.studentId,
        termId: input.termId,
        awardId: null,
        certificateNumber: 'CERT-2026-000001',
        title: input.title,
        category: input.category,
        citation: null,
        status: 'issued',
        issuedAt: new Date().toISOString(),
        issuedByUserId: input.issuedByUserId,
        revokedAt: null,
        revocationReason: null,
      };
      certificates.set(c.id, c);
      return c;
    },
    async revokeCertificate(schoolId, certId, _actorUserId, reason) {
      const c = certificates.get(certId);
      if (!c || c.schoolId !== schoolId) throw new Error('CERTIFICATE_NOT_FOUND');
      return { ...c, status: 'revoked', revocationReason: reason };
    },
  };

  return {
    audits,
    validClasses,
    students,
    exams,
    notices,
    certificates,
    payments,
    assignedTeachers,
    authRepo,
    schoolRepo,
    auditRepo,
    financeRepo,
    examsRepo,
    communicationsRepo,
    certificatesRepo,
  };
}

describe('Security Hardening — Audit Immutability, Metadata Redaction & Tenant Isolation', () => {
  it('redacts sensitive secrets from audit metadata and truncates oversized strings', () => {
    const clean = sanitizeAuditMetadata({
      actionDetail: 'created',
      password: 'PlainPassword123!',
      passwordHash: '$2b$10$hash',
      sessionToken: 'tok_abc',
      apiKey: 'sk_live_123',
      webhookSecret: 'whsec_123',
      authorization: 'Bearer xyz',
      cookie: 'eduvo_session=abc',
      privateKey: 'PEM',
      credits: 40,
      note: 'x'.repeat(400),
      active: true,
      empty: null,
    });
    assert.ok(clean);
    assert.equal(clean.actionDetail, 'created');
    assert.equal(clean.password, '[REDACTED]');
    assert.equal(clean.passwordHash, '[REDACTED]');
    assert.equal(clean.sessionToken, '[REDACTED]');
    assert.equal(clean.apiKey, '[REDACTED]');
    assert.equal(clean.webhookSecret, '[REDACTED]');
    assert.equal(clean.authorization, '[REDACTED]');
    assert.equal(clean.cookie, '[REDACTED]');
    assert.equal(clean.privateKey, '[REDACTED]');
    assert.equal(clean.credits, 40);
    assert.equal(clean.active, true);
    assert.equal(clean.empty, null);
    assert.equal(String(clean.note).length, 255);
  });

  it('rejects platform_super_admin escalation in school membership validation', () => {
    const mixed = validateCreateSchoolMembership({
      fullName: 'Evil User',
      email: 'evil@eduvo.gh',
      roleKeys: ['teacher', 'platform_super_admin'],
      temporaryPassword: 'TestPassword123',
    });
    assert.equal(mixed.ok, false);

    const direct = validateCreateSchoolMembership({
      fullName: 'Evil User',
      email: 'evil2@eduvo.gh',
      roleKeys: ['platform_super_admin'],
      temporaryPassword: 'TestPassword123',
    });
    assert.equal(direct.ok, false);
  });

  describe('HTTP audit immutability & multi-tenant boundary checks', () => {
    let server: http.Server;
    let baseUrl: string;
    let repos: ReturnType<typeof createSecurityRepos>;
    let adminToken = '';
    let headAToken = '';
    let headBToken = '';
    let accountantAToken = '';
    let teacherAToken = '';
    let schoolAId = '';
    let schoolBId = '';
    const classAId = crypto.randomUUID();
    const classBId = crypto.randomUUID();
    const subjectAId = crypto.randomUUID();
    const termAId = crypto.randomUUID();
    const studentInClassA = crypto.randomUUID();
    const studentInClassB = crypto.randomUUID();
    let examAId = '';
    let noticeAId = '';
    let certAId = '';

    before(async () => {
      repos = createSecurityRepos();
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
          financeRepo: repos.financeRepo,
          examsRepo: repos.examsRepo,
          communicationsRepo: repos.communicationsRepo,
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
          email: 'super@eduvo.gh',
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
      schoolAId = await createSchool('School A', 'SCA-01');
      schoolBId = await createSchool('School B', 'SCB-02');

      const addAndLogin = async (schoolId: string, email: string, role: RoleKey) => {
        await fetch(`${baseUrl}/api/v1/schools/${schoolId}/memberships`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
          body: JSON.stringify({
            fullName: email,
            email,
            roleKeys: [role],
            temporaryPassword: 'TestPassword123',
          }),
        });
        const l = await fetch(`${baseUrl}/api/v1/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password: 'TestPassword123' }),
        });
        return ((await l.json()) as { token: string }).token;
      };

      headAToken = await addAndLogin(schoolAId, 'heada@sec.gh', 'headteacher');
      headBToken = await addAndLogin(schoolBId, 'headb@sec.gh', 'headteacher');
      accountantAToken = await addAndLogin(schoolAId, 'acct@sec.gh', 'accountant');
      teacherAToken = await addAndLogin(schoolAId, 'teacha@sec.gh', 'teacher');

      repos.validClasses.set(classAId, schoolAId);
      repos.validClasses.set(classBId, schoolBId);
      repos.students.set(studentInClassA, { schoolId: schoolAId, classId: classAId });
      repos.students.set(studentInClassB, { schoolId: schoolBId, classId: classBId });

      const exam = await repos.examsRepo.createExam(schoolAId, {
        termId: termAId,
        classId: classAId,
        subjectId: subjectAId,
        title: 'Math Mid-Term',
        caMaxScore: 40,
        examMaxScore: 60,
      });
      examAId = exam.id;

      const notice = await repos.communicationsRepo.createNotice(schoolAId, {
        title: 'School A Notice',
        body: 'Private notice body',
        category: 'general',
        audience: 'all',
        createdByUserId: 'seed',
      });
      noticeAId = notice.id;

      const cert = await repos.certificatesRepo.issueCertificate(schoolAId, {
        studentId: studentInClassA,
        termId: termAId,
        title: 'Honor Roll',
        category: 'academic_excellence',
        issuedByUserId: 'seed',
      });
      certAId = cert.id;
    });

    after(async () => {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    });

    it('rejects all direct audit-log mutation methods with 405 AUDIT_LOG_IMMUTABLE', async () => {
      const dummyId = crypto.randomUUID();
      const targets: Array<{ method: string; path: string }> = [
        { method: 'POST', path: '/api/v1/audit-logs' },
        { method: 'POST', path: '/api/v1/audit-logs/platform' },
        { method: 'POST', path: '/api/v1/audit-logs/school' },
        { method: 'PUT', path: `/api/v1/audit-logs/${dummyId}` },
        { method: 'PATCH', path: `/api/v1/audit-logs/${dummyId}` },
        { method: 'DELETE', path: `/api/v1/audit-logs/${dummyId}` },
        { method: 'PUT', path: `/api/v1/audit-logs/platform/${dummyId}` },
        { method: 'PATCH', path: `/api/v1/audit-logs/platform/${dummyId}` },
        { method: 'DELETE', path: `/api/v1/audit-logs/platform/${dummyId}` },
        { method: 'PUT', path: `/api/v1/audit-logs/school/${dummyId}` },
        { method: 'PATCH', path: `/api/v1/audit-logs/school/${dummyId}` },
        { method: 'DELETE', path: `/api/v1/audit-logs/school/${dummyId}` },
      ];

      for (const token of [adminToken, headAToken]) {
        for (const t of targets) {
          const r = await fetch(`${baseUrl}${t.path}`, {
            method: t.method,
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: t.method === 'DELETE' ? undefined : JSON.stringify({ action: 'tamper' }),
          });
          assert.equal(r.status, 405, `${t.method} ${t.path} should return 405`);
          assert.equal(
            ((await r.json()) as { error: { code: string } }).error.code,
            'AUDIT_LOG_IMMUTABLE',
          );
        }
      }
    });

    it('separates platform and school audit logs strictly', async () => {
      const deniedPlatform = await fetch(`${baseUrl}/api/v1/audit-logs/platform`, {
        headers: { Authorization: `Bearer ${headAToken}` },
      });
      assert.equal(deniedPlatform.status, 403);

      await repos.auditRepo.append({
        actorUserId: 'seed',
        schoolId: schoolAId,
        action: 'school_a.secret_event',
        resourceType: 'notice',
        resourceId: noticeAId,
      });

      const bLogsRes = await fetch(`${baseUrl}/api/v1/audit-logs/school`, {
        headers: { Authorization: `Bearer ${headBToken}` },
      });
      assert.equal(bLogsRes.status, 200);
      const bLogs = ((await bLogsRes.json()) as { data: AuditLogDto[] }).data;
      assert.ok(bLogs.every((l) => l.schoolId === schoolBId));
      assert.ok(!bLogs.some((l) => l.action === 'school_a.secret_event'));
    });

    it('blocks tenant spoofing via header, query, body schoolId, and body school_id', async () => {
      const headerSpoof = await fetch(`${baseUrl}/api/v1/communications`, {
        headers: { Authorization: `Bearer ${headAToken}`, 'x-school-id': schoolBId },
      });
      assert.equal(headerSpoof.status, 403);
      assert.equal(((await headerSpoof.json()) as { error: { code: string } }).error.code, 'TENANT_MISMATCH');

      const querySpoof = await fetch(`${baseUrl}/api/v1/communications?schoolId=${schoolBId}`, {
        headers: { Authorization: `Bearer ${headAToken}` },
      });
      assert.equal(querySpoof.status, 403);
      assert.equal(((await querySpoof.json()) as { error: { code: string } }).error.code, 'TENANT_MISMATCH');

      const bodySpoof = await fetch(`${baseUrl}/api/v1/communications`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${headAToken}` },
        body: JSON.stringify({
          schoolId: schoolBId,
          title: 'Spoofed',
          body: 'Should fail',
          category: 'general',
          audience: 'all',
        }),
      });
      assert.equal(bodySpoof.status, 403);
      assert.equal(((await bodySpoof.json()) as { error: { code: string } }).error.code, 'TENANT_MISMATCH');

      const snakeSpoof = await fetch(`${baseUrl}/api/v1/communications`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${headAToken}` },
        body: JSON.stringify({
          school_id: schoolBId,
          title: 'Spoofed Snake',
          body: 'Should fail',
          category: 'general',
          audience: 'all',
        }),
      });
      assert.equal(snakeSpoof.status, 403);
      assert.equal(((await snakeSpoof.json()) as { error: { code: string } }).error.code, 'TENANT_MISMATCH');
    });

    it('blocks cross-school relation links and unassigned teacher score entry', async () => {
      // Cross-school FeeItem.classId
      const badFee = await fetch(`${baseUrl}/api/v1/fees/items`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accountantAToken}` },
        body: JSON.stringify({
          termId: termAId,
          classId: classBId,
          name: 'Cross-School Fee',
          amountGhs: 500,
        }),
      });
      assert.equal(badFee.status, 404);
      assert.equal(((await badFee.json()) as { error: { code: string } }).error.code, 'CLASS_NOT_FOUND');

      // Cross-school ExamScore student
      const badScore = await fetch(`${baseUrl}/api/v1/exams/${examAId}/scores`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${headAToken}` },
        body: JSON.stringify({
          studentId: studentInClassB,
          caScore: 30,
          examScore: 50,
        }),
      });
      assert.equal(badScore.status, 400);
      assert.equal(((await badScore.json()) as { error: { code: string } }).error.code, 'STUDENT_NOT_IN_CLASS');

      // Unassigned teacher blocked from entering score
      const unassignedScore = await fetch(`${baseUrl}/api/v1/exams/${examAId}/scores`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${teacherAToken}` },
        body: JSON.stringify({
          studentId: studentInClassA,
          caScore: 30,
          examScore: 50,
        }),
      });
      assert.equal(unassignedScore.status, 403);
      assert.equal(
        ((await unassignedScore.json()) as { error: { code: string } }).error.code,
        'NOT_ASSIGNED_SUBJECT',
      );

      // Cross-school notice update, certificate revoke, and payment reverse
      const badNotice = await fetch(`${baseUrl}/api/v1/communications/${noticeAId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${headBToken}` },
        body: JSON.stringify({ status: 'archived' }),
      });
      assert.equal(badNotice.status, 404);

      const badCert = await fetch(`${baseUrl}/api/v1/certificates/${certAId}/revoke`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${headBToken}` },
        body: JSON.stringify({ reason: 'Unauthorized attempt' }),
      });
      assert.equal(badCert.status, 404);

      // School membership escalation attempt rejected
      const badMember = await fetch(`${baseUrl}/api/v1/schools/${schoolAId}/memberships`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          fullName: 'Escalation Attempt',
          email: 'escalate@sec.gh',
          roleKeys: ['teacher', 'platform_super_admin'],
          temporaryPassword: 'TestPassword123',
        }),
      });
      assert.equal(badMember.status, 400);
    });
  });
});
