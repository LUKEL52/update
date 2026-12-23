import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { createApiApp } from '../src/server/app.ts';
import type { AcademicsRepository } from '../src/server/modules/academics/repository.ts';
import { sanitizeAuditMetadata, type AuditEventInput } from '../src/server/modules/audit/index.ts';
import type { AuditRepository } from '../src/server/modules/audit/repository.ts';
import type {
  AuthRepository,
  StoredSessionRecord,
  StoredUserRecord,
} from '../src/server/modules/auth/repository.ts';
import type { ExamsRepository } from '../src/server/modules/exams/repository.ts';
import type { FinanceRepository } from '../src/server/modules/finance/repository.ts';
import type { PeopleRepository } from '../src/server/modules/people/repository.ts';
import type { SchoolRepository } from '../src/server/modules/schools/repository.ts';
import { buildTenantPhotoKey } from '../src/server/modules/storage/index.ts';
import { InMemoryPhotoStorageAdapter } from '../src/server/modules/storage/localAdapter.ts';
import type { SubscriptionsRepository } from '../src/server/modules/subscriptions/repository.ts';

const TEST_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
import type {
  AcademicTermDto,
  AcademicYearDto,
  ClassSubjectAssignmentDto,
  ExamDto,
  ExamScoreDto,
  FeeItemDto,
  FeePaymentDto,
  GuardianDto,
  InvoiceStatus,
  ReportCardDto,
  SchoolClassDto,
  SchoolSubscriptionDto,
  StudentDto,
  StudentFeeInvoiceDto,
  StudentGuardianLinkDto,
  SubjectDto,
  SubscriptionPlanDto,
  TeacherProfileDto,
} from '../src/shared/domainTypes.ts';
import { DEFAULT_GHANA_GRADING_SCALE, roundMoney } from '../src/shared/domainValidation.ts';
import type {
  AuditLogDto,
  MembershipStatus,
  RoleKey,
  SchoolMembershipDto,
  SchoolMembershipWithUserDto,
  SchoolRecordDto,
  UserIdentityDto,
} from '../src/shared/types.ts';

function createFullInMemoryRepos() {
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

  // Phase 3
  const years = new Map<string, AcademicYearDto>();
  const terms = new Map<string, AcademicTermDto>();
  const classes = new Map<string, SchoolClassDto>();
  const subjects = new Map<string, SubjectDto>();
  const teachers = new Map<string, TeacherProfileDto>();
  const assignments = new Map<string, ClassSubjectAssignmentDto>();
  const students = new Map<string, StudentDto>();
  const guardians = new Map<string, GuardianDto>();
  const guardianLinks = new Map<string, StudentGuardianLinkDto>();

  // Phase 4
  const exams = new Map<string, ExamDto>();
  const scores = new Map<string, ExamScoreDto>();
  const remarks = new Map<
    string,
    { classTeacherRemark: string | null; headteacherRemark: string | null; nextTermBegins: string | null }
  >();

  // Phase 5
  const feeItems = new Map<string, FeeItemDto>();
  const invoices = new Map<string, StudentFeeInvoiceDto>();
  const payments = new Map<string, FeePaymentDto>();
  const plans = new Map<string, SubscriptionPlanDto>();
  const subscriptions = new Map<string, SchoolSubscriptionDto>();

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
      const user: StoredUserRecord = {
        id: userId,
        email: input.email,
        fullName: input.fullName,
        passwordHash: input.passwordHash,
        isPlatformActive: true,
        createdAt: now,
        updatedAt: now,
      };
      users.set(userId, user);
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
      return { user: toUserDto(user), membership: toMembershipDto(mid) };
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
      const existing = schools.get(schoolId)!;
      const updated = { ...existing, status, updatedAt: new Date().toISOString() };
      schools.set(schoolId, updated);
      return updated;
    },
    async updateSchoolDetails(schoolId, input) {
      const existing = schools.get(schoolId)!;
      const updated: SchoolRecordDto = {
        ...existing,
        name: input.name,
        code: input.code ?? existing.code,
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
      const existing = schools.get(schoolId)!;
      const updated: SchoolRecordDto = {
        ...existing,
        logoObjectKey,
        logoUrl: logoObjectKey ? `/api/v1/media/schools/${schoolId}/logo` : null,
        updatedAt: new Date().toISOString(),
      };
      schools.set(schoolId, updated);
      return updated;
    },
    async updateSchoolSettings(schoolId, input) {
      const existing = schools.get(schoolId)!;
      const updated: SchoolRecordDto = {
        ...existing,
        name: input.name,
        region: input.region,
        contactEmail: input.contactEmail,
        phone: input.phone ?? null,
        address: input.address ?? null,
        updatedAt: new Date().toISOString(),
      };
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
      if (!m || m.scope !== 'school' || m.schoolId !== schoolId) return null;
      return toMembershipWithUserDto(m.id);
    },
    async createOrAttachSchoolMembership(input) {
      let existingUser: StoredUserRecord | null = null;
      for (const u of users.values()) if (u.email === input.email) existingUser = u;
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

  const academicsRepo: AcademicsRepository = {
    async listYears(schoolId) {
      return Array.from(years.values()).filter((y) => y.schoolId === schoolId);
    },
    async createYear(schoolId, input) {
      const y: AcademicYearDto = {
        id: crypto.randomUUID(),
        schoolId,
        label: input.label,
        startDate: input.startDate,
        endDate: input.endDate,
        isCurrent: Boolean(input.isCurrent),
        createdAt: new Date().toISOString(),
      };
      years.set(y.id, y);
      return y;
    },
    async listTerms(schoolId) {
      return Array.from(terms.values()).filter((t) => t.schoolId === schoolId);
    },
    async createTerm(schoolId, input) {
      const y = years.get(input.academicYearId);
      if (!y || y.schoolId !== schoolId) throw new Error('ACADEMIC_YEAR_NOT_FOUND');
      const t: AcademicTermDto = {
        id: crypto.randomUUID(),
        schoolId,
        academicYearId: input.academicYearId,
        academicYearLabel: y.label,
        name: input.name,
        startDate: input.startDate,
        endDate: input.endDate,
        isCurrent: Boolean(input.isCurrent),
        createdAt: new Date().toISOString(),
      };
      terms.set(t.id, t);
      return t;
    },
    async listClasses(schoolId) {
      return Array.from(classes.values()).filter((c) => c.schoolId === schoolId);
    },
    async createClass(schoolId, input) {
      const c: SchoolClassDto = {
        id: crypto.randomUUID(),
        schoolId,
        name: input.name,
        level: input.level,
        stream: input.stream ?? null,
        capacity: input.capacity ?? null,
        createdAt: new Date().toISOString(),
      };
      classes.set(c.id, c);
      return c;
    },
    async listSubjects(schoolId) {
      return Array.from(subjects.values()).filter((s) => s.schoolId === schoolId);
    },
    async createSubject(schoolId, input) {
      const s: SubjectDto = {
        id: crypto.randomUUID(),
        schoolId,
        code: input.code,
        name: input.name,
        isCore: input.isCore ?? true,
        createdAt: new Date().toISOString(),
      };
      subjects.set(s.id, s);
      return s;
    },
    async listAssignments(schoolId, filter) {
      return Array.from(assignments.values()).filter((a) => {
        if (a.schoolId !== schoolId) return false;
        if (filter?.teacherUserId) {
          const teacher = teachers.get(a.teacherId);
          return teacher?.userId === filter.teacherUserId;
        }
        return true;
      });
    },
    async createAssignment(schoolId, input) {
      const c = classes.get(input.classId);
      const s = subjects.get(input.subjectId);
      const t = teachers.get(input.teacherId);
      if (!c || c.schoolId !== schoolId || !s || s.schoolId !== schoolId || !t || t.schoolId !== schoolId) {
        throw new Error('TENANT_FK_MISMATCH');
      }
      const a: ClassSubjectAssignmentDto = {
        id: crypto.randomUUID(),
        schoolId,
        classId: input.classId,
        className: c.name,
        subjectId: input.subjectId,
        subjectName: s.name,
        subjectCode: s.code,
        teacherId: input.teacherId,
        teacherName: t.fullName,
        createdAt: new Date().toISOString(),
      };
      assignments.set(a.id, a);
      return a;
    },
  };

  const peopleRepo: PeopleRepository = {
    async listTeachers(schoolId) {
      return Array.from(teachers.values()).filter((t) => t.schoolId === schoolId);
    },
    async createTeacher(schoolId, input) {
      const id = crypto.randomUUID();
      const t: TeacherProfileDto = {
        id,
        schoolId,
        userId: input.userId ?? null,
        staffCode: input.staffCode,
        fullName: input.fullName,
        email: input.email ?? null,
        phone: input.phone ?? null,
        qualification: input.qualification ?? null,
        photoObjectKey: buildTenantPhotoKey(schoolId, 'teacher', id, 'jpg'),
        status: input.status ?? 'active',
        createdAt: new Date().toISOString(),
      };
      teachers.set(id, t);
      return t;
    },
    async listStudents(schoolId, filter) {
      return Array.from(students.values()).filter(
        (s) => s.schoolId === schoolId && (!filter?.classId || s.classId === filter.classId),
      );
    },
    async createStudent(schoolId, input) {
      const cls = classes.get(input.classId);
      if (!cls || cls.schoolId !== schoolId) throw new Error('CLASS_NOT_FOUND');
      const id = crypto.randomUUID();
      const st: StudentDto = {
        id,
        schoolId,
        admissionNumber: input.admissionNumber,
        firstName: input.firstName,
        lastName: input.lastName,
        fullName: `${input.firstName} ${input.lastName}`,
        gender: input.gender,
        dateOfBirth: input.dateOfBirth ?? null,
        classId: input.classId,
        className: cls.name,
        house: input.house ?? null,
        photoObjectKey: buildTenantPhotoKey(schoolId, 'student', id, 'jpg'),
        status: input.status ?? 'active',
        createdAt: new Date().toISOString(),
      };
      students.set(id, st);
      return st;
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
        occupation: input.occupation ?? null,
        createdAt: new Date().toISOString(),
      };
      guardians.set(g.id, g);
      return g;
    },
    async linkStudentGuardian(schoolId, input) {
      const st = students.get(input.studentId);
      const g = guardians.get(input.guardianId);
      if (!st || st.schoolId !== schoolId || !g || g.schoolId !== schoolId) {
        throw new Error('TENANT_FK_MISMATCH');
      }
      const link: StudentGuardianLinkDto = {
        id: crypto.randomUUID(),
        schoolId,
        studentId: st.id,
        studentName: `${st.firstName} ${st.lastName}`,
        guardianId: g.id,
        guardianName: g.fullName,
        guardianPhone: g.phone,
        relationship: input.relationship,
        isPrimary: Boolean(input.isPrimary),
        createdAt: new Date().toISOString(),
      };
      guardianLinks.set(link.id, link);
      return link;
    },
    async listGuardianLinks(schoolId) {
      return Array.from(guardianLinks.values()).filter((l) => l.schoolId === schoolId);
    },
    async listWardsForGuardianUser(schoolId, userId) {
      const myGuardianIds = new Set(
        Array.from(guardians.values())
          .filter((g) => g.schoolId === schoolId && g.userId === userId)
          .map((g) => g.id),
      );
      const wardIds = new Set(
        Array.from(guardianLinks.values())
          .filter((l) => l.schoolId === schoolId && myGuardianIds.has(l.guardianId))
          .map((l) => l.studentId),
      );
      return Array.from(students.values()).filter((s) => s.schoolId === schoolId && wardIds.has(s.id));
    },
  };

  const examsRepo: ExamsRepository = {
    async listGradingBands(schoolId) {
      return DEFAULT_GHANA_GRADING_SCALE.map((b, i) => ({
        id: `default-${i + 1}`,
        schoolId,
        ...b,
      }));
    },
    async listExams(schoolId, filter) {
      return Array.from(exams.values()).filter(
        (e) =>
          e.schoolId === schoolId &&
          (!filter?.termId || e.termId === filter.termId) &&
          (!filter?.classId || e.classId === filter.classId),
      );
    },
    async findExamById(schoolId, examId) {
      const e = exams.get(examId);
      return e && e.schoolId === schoolId ? e : null;
    },
    async createExam(schoolId, input) {
      const t = terms.get(input.termId)!;
      const c = classes.get(input.classId)!;
      const s = subjects.get(input.subjectId)!;
      const e: ExamDto = {
        id: crypto.randomUUID(),
        schoolId,
        termId: input.termId,
        termName: t.name,
        classId: input.classId,
        className: c.name,
        subjectId: input.subjectId,
        subjectName: s.name,
        subjectCode: s.code,
        title: input.title,
        caMaxScore: input.caMaxScore,
        examMaxScore: input.examMaxScore,
        status: 'draft',
        publishedAt: null,
        createdAt: new Date().toISOString(),
      };
      exams.set(e.id, e);
      return e;
    },
    async updateExamStatus(schoolId, examId, status) {
      const e = exams.get(examId);
      if (!e || e.schoolId !== schoolId) throw new Error('EXAM_NOT_FOUND');
      const updated: ExamDto = {
        ...e,
        status,
        publishedAt: status === 'published' ? new Date().toISOString() : e.publishedAt,
      };
      exams.set(examId, updated);
      return updated;
    },
    async isTeacherAssignedToClassSubject(schoolId, userId, classId, subjectId) {
      return Array.from(assignments.values()).some((a) => {
        if (a.schoolId !== schoolId || a.classId !== classId || a.subjectId !== subjectId) return false;
        const teacher = teachers.get(a.teacherId);
        return teacher?.userId === userId;
      });
    },
    async listScores(schoolId, examId) {
      return Array.from(scores.values()).filter((s) => s.schoolId === schoolId && s.examId === examId);
    },
    async upsertScore(schoolId, input) {
      const key = `${input.examId}:${input.studentId}`;
      const existing = scores.get(key);
      const st = students.get(input.studentId)!;
      const s: ExamScoreDto = {
        id: existing?.id ?? crypto.randomUUID(),
        schoolId,
        examId: input.examId,
        studentId: input.studentId,
        studentName: `${st.firstName} ${st.lastName}`,
        admissionNumber: st.admissionNumber,
        caScore: input.caScore,
        examScore: input.examScore,
        totalScore: input.totalScore,
        gradeLabel: input.gradeLabel,
        remark: input.remark,
        enteredByUserId: input.enteredByUserId,
        updatedAt: new Date().toISOString(),
      };
      scores.set(key, s);
      return s;
    },
    async saveReportCardRemark(schoolId, input) {
      const key = `${schoolId}:${input.termId}:${input.studentId}`;
      const prev = remarks.get(key) ?? {
        classTeacherRemark: null,
        headteacherRemark: null,
        nextTermBegins: null,
      };
      remarks.set(key, {
        classTeacherRemark: input.classTeacherRemark ?? prev.classTeacherRemark,
        headteacherRemark: input.headteacherRemark ?? prev.headteacherRemark,
        nextTermBegins: input.nextTermBegins ?? prev.nextTermBegins,
      });
    },
    async buildReportCard(schoolId, studentId, termId, publishedOnly) {
      const st = students.get(studentId);
      const term = terms.get(termId);
      const school = schools.get(schoolId);
      if (!st || st.schoolId !== schoolId || !term || term.schoolId !== schoolId || !school) return null;
      const cls = classes.get(st.classId)!;
      const matchingExams = Array.from(exams.values()).filter(
        (e) =>
          e.schoolId === schoolId &&
          e.termId === termId &&
          e.classId === st.classId &&
          (!publishedOnly || e.status === 'published'),
      );
      const lines = matchingExams
        .map((e) => {
          const sc = scores.get(`${e.id}:${st.id}`);
          if (!sc) return null;
          return {
            examId: e.id,
            subjectName: e.subjectName ?? '',
            subjectCode: e.subjectCode ?? '',
            caScore: sc.caScore,
            examScore: sc.examScore,
            totalScore: sc.totalScore,
            maxPossible: roundMoney(e.caMaxScore + e.examMaxScore),
            gradeLabel: sc.gradeLabel,
            remark: sc.remark,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      const classmates = Array.from(students.values()).filter(
        (c) => c.schoolId === schoolId && c.classId === st.classId,
      );
      const totals = classmates.map((c) => {
        const sum = matchingExams.reduce((acc, e) => acc + (scores.get(`${e.id}:${c.id}`)?.totalScore ?? 0), 0);
        return { id: c.id, total: roundMoney(sum) };
      });
      totals.sort((a, b) => b.total - a.total);
      const rank = totals.findIndex((t) => t.id === st.id) + 1;
      const totalScore = roundMoney(lines.reduce((acc, l) => acc + l.totalScore, 0));
      const averageScore = lines.length > 0 ? roundMoney(totalScore / lines.length) : 0;
      const r = remarks.get(`${schoolId}:${termId}:${studentId}`);

      const card: ReportCardDto = {
        studentId: st.id,
        admissionNumber: st.admissionNumber,
        studentName: `${st.firstName} ${st.lastName}`,
        classId: cls.id,
        className: cls.name,
        schoolName: school.name,
        termId: term.id,
        termName: term.name,
        academicYearLabel: term.academicYearLabel ?? '',
        subjects: lines,
        totalScore,
        averageScore,
        classPosition: lines.length > 0 ? rank : null,
        classSize: classmates.length,
        classTeacherRemark: r?.classTeacherRemark ?? null,
        headteacherRemark: r?.headteacherRemark ?? null,
        nextTermBegins: r?.nextTermBegins ?? null,
      };
      return card;
    },
  };

  const financeRepo: FinanceRepository = {
    async listFeeItems(schoolId, termId) {
      return Array.from(feeItems.values()).filter(
        (i) => i.schoolId === schoolId && (!termId || i.termId === termId),
      );
    },
    async createFeeItem(schoolId, input) {
      const term = terms.get(input.termId)!;
      const item: FeeItemDto = {
        id: crypto.randomUUID(),
        schoolId,
        termId: input.termId,
        termName: term.name,
        classId: input.classId ?? null,
        className: input.classId ? classes.get(input.classId)?.name ?? null : null,
        name: input.name,
        amountGhs: roundMoney(input.amountGhs),
        isMandatory: input.isMandatory ?? true,
        createdAt: new Date().toISOString(),
      };
      feeItems.set(item.id, item);
      return item;
    },
    async listInvoices(schoolId, filter) {
      if (filter?.studentIds && filter.studentIds.length === 0) return [];
      return Array.from(invoices.values()).filter((inv) => {
        if (inv.schoolId !== schoolId) return false;
        if (filter?.termId && inv.termId !== filter.termId) return false;
        if (filter?.studentId && inv.studentId !== filter.studentId) return false;
        if (filter?.studentIds && !filter.studentIds.includes(inv.studentId)) return false;
        return true;
      });
    },
    async generateInvoicesForTerm(schoolId, termId, dueDate) {
      const mandatory = Array.from(feeItems.values()).filter(
        (i) => i.schoolId === schoolId && i.termId === termId && i.isMandatory,
      );
      if (mandatory.length === 0) throw new Error('NO_FEE_ITEMS');
      const term = terms.get(termId)!;
      const activeStudents = Array.from(students.values()).filter((s) => s.schoolId === schoolId);
      const created: StudentFeeInvoiceDto[] = [];
      for (const st of activeStudents) {
        const total = roundMoney(
          mandatory
            .filter((i) => !i.classId || i.classId === st.classId)
            .reduce((sum, i) => sum + i.amountGhs, 0),
        );
        const inv: StudentFeeInvoiceDto = {
          id: crypto.randomUUID(),
          schoolId,
          termId,
          termName: term.name,
          studentId: st.id,
          studentName: `${st.firstName} ${st.lastName}`,
          admissionNumber: st.admissionNumber,
          invoiceNumber: `INV-2026-${Math.floor(100000 + Math.random() * 900000)}`,
          totalAmountGhs: total,
          paidAmountGhs: 0,
          balanceGhs: total,
          status: 'unpaid',
          dueDate: dueDate ?? null,
          createdAt: new Date().toISOString(),
        };
        invoices.set(inv.id, inv);
        created.push(inv);
      }
      return created;
    },
    async listPayments(schoolId, invoiceId) {
      return Array.from(payments.values()).filter(
        (p) => p.schoolId === schoolId && (!invoiceId || p.invoiceId === invoiceId),
      );
    },
    async recordPayment(schoolId, input) {
      const inv = invoices.get(input.invoiceId);
      if (!inv || inv.schoolId !== schoolId) throw new Error('INVOICE_NOT_FOUND');
      if (inv.status === 'void') throw new Error('INVOICE_VOID');
      const remaining = roundMoney(inv.totalAmountGhs - inv.paidAmountGhs);
      if (input.amountGhs > remaining) throw new Error('OVERPAYMENT');
      const newPaid = roundMoney(inv.paidAmountGhs + input.amountGhs);
      const newBalance = roundMoney(inv.totalAmountGhs - newPaid);
      const newStatus: InvoiceStatus = newBalance <= 0 ? 'paid' : 'partial';
      invoices.set(inv.id, {
        ...inv,
        paidAmountGhs: newPaid,
        balanceGhs: newBalance,
        status: newStatus,
      });
      const payment: FeePaymentDto = {
        id: crypto.randomUUID(),
        schoolId,
        invoiceId: inv.id,
        invoiceNumber: inv.invoiceNumber,
        studentName: inv.studentName,
        receiptNumber: `RCP-2026-${Math.floor(100000 + Math.random() * 900000)}`,
        amountGhs: roundMoney(input.amountGhs),
        method: input.method,
        reference: input.reference ?? null,
        paidAt: new Date().toISOString(),
        recordedByUserId: input.recordedByUserId,
        reversedAt: null,
        reversalReason: null,
      };
      payments.set(payment.id, payment);
      return payment;
    },
    async reversePayment(schoolId, paymentId, _actorUserId, reason) {
      const p = payments.get(paymentId);
      if (!p || p.schoolId !== schoolId) throw new Error('PAYMENT_NOT_FOUND');
      if (p.reversedAt) throw new Error('ALREADY_REVERSED');
      const reversed: FeePaymentDto = {
        ...p,
        reversedAt: new Date().toISOString(),
        reversalReason: reason,
      };
      payments.set(paymentId, reversed);
      const inv = invoices.get(p.invoiceId)!;
      const newPaid = roundMoney(Math.max(0, inv.paidAmountGhs - p.amountGhs));
      const newBalance = roundMoney(inv.totalAmountGhs - newPaid);
      const newStatus: InvoiceStatus = newPaid <= 0 ? 'unpaid' : newBalance <= 0 ? 'paid' : 'partial';
      invoices.set(inv.id, {
        ...inv,
        paidAmountGhs: newPaid,
        balanceGhs: newBalance,
        status: newStatus,
      });
      return reversed;
    },
  };

  const subscriptionsRepo: SubscriptionsRepository = {
    async listPlans() {
      return Array.from(plans.values());
    },
    async createPlan(input) {
      const p: SubscriptionPlanDto = {
        id: crypto.randomUUID(),
        code: input.code,
        name: input.name,
        billingCycle: input.billingCycle,
        priceGhs: roundMoney(input.priceGhs),
        maxStudents: input.maxStudents,
        maxStaff: input.maxStaff,
        isActive: true,
        createdAt: new Date().toISOString(),
      };
      plans.set(p.id, p);
      return p;
    },
    async listAllSchoolSubscriptions() {
      return Array.from(subscriptions.values());
    },
    async listSchoolSubscriptions(schoolId) {
      return Array.from(subscriptions.values()).filter((s) => s.schoolId === schoolId);
    },
    async assignSubscription(input) {
      const plan = plans.get(input.planId);
      const school = schools.get(input.schoolId);
      if (!plan) throw new Error('PLAN_NOT_FOUND');
      const sub: SchoolSubscriptionDto = {
        id: crypto.randomUUID(),
        schoolId: input.schoolId,
        schoolName: school?.name,
        schoolCode: school?.code,
        planId: plan.id,
        planName: plan.name,
        planCode: plan.code,
        billingCycle: plan.billingCycle,
        status: input.status,
        startDate: input.startDate,
        endDate: input.endDate,
        amountGhs: roundMoney(input.amountGhs ?? plan.priceGhs),
        notes: input.notes ?? null,
        createdAt: new Date().toISOString(),
      };
      subscriptions.set(sub.id, sub);
      return sub;
    },
    async updateSubscriptionStatus(subscriptionId, status) {
      const sub = subscriptions.get(subscriptionId)!;
      const updated = { ...sub, status };
      subscriptions.set(subscriptionId, updated);
      return updated;
    },
  };

  return {
    audits,
    authRepo,
    schoolRepo,
    auditRepo,
    academicsRepo,
    peopleRepo,
    examsRepo,
    financeRepo,
    subscriptionsRepo,
  };
}

describe('Phases 3–5 End-to-End API Workflows', () => {
  let server: http.Server;
  let baseUrl: string;
  let repos: ReturnType<typeof createFullInMemoryRepos>;

  let adminToken = '';
  let schoolAId = '';
  let schoolBId = '';
  let headAToken = '';
  let acctAToken = '';
  let assignedTeacherToken = '';
  let assignedTeacherUserId = '';
  let unassignedTeacherToken = '';
  let parentToken = '';
  let parentUserId = '';
  let headBToken = '';

  let yearId = '';
  let termId = '';
  let classId = '';
  let subjectId = '';
  let teacherAId = '';
  let student1Id = '';
  let student2Id = '';
  let guardianId = '';
  let examId = '';

  before(async () => {
    repos = createFullInMemoryRepos();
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
      },
      {
        authRepo: repos.authRepo,
        schoolRepo: repos.schoolRepo,
        auditRepo: repos.auditRepo,
        academicsRepo: repos.academicsRepo,
        peopleRepo: repos.peopleRepo,
        examsRepo: repos.examsRepo,
        financeRepo: repos.financeRepo,
        subscriptionsRepo: repos.subscriptionsRepo,
        storage: new InMemoryPhotoStorageAdapter(),
      },
    );

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Bind failed');
    baseUrl = `http://127.0.0.1:${addr.port}`;

    // Bootstrap Super Admin
    const boot = await fetch(`${baseUrl}/api/v1/auth/bootstrap-admin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Super Admin',
        email: 'admin@eduvo.example.gh',
        password: 'SuperPassword123',
      }),
    });
    adminToken = ((await boot.json()) as { token: string }).token;

    // Onboard School A & B
    const sa = await fetch(`${baseUrl}/api/v1/schools`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'Accra Demo Academy',
        code: 'ADA-01',
        region: 'Greater Accra',
        contactEmail: 'info@ada.example.edu.gh',
        logoDataUrl: TEST_PNG_DATA_URL,
      }),
    });
    schoolAId = ((await sa.json()) as { data: SchoolRecordDto }).data.id;

    const sb = await fetch(`${baseUrl}/api/v1/schools`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'Kumasi Demo School',
        code: 'KDS-02',
        region: 'Ashanti',
        contactEmail: 'info@kds.example.edu.gh',
        logoDataUrl: TEST_PNG_DATA_URL,
      }),
    });
    schoolBId = ((await sb.json()) as { data: SchoolRecordDto }).data.id;

    const addAndLogin = async (schoolId: string, fullName: string, email: string, role: RoleKey) => {
      const m = await fetch(`${baseUrl}/api/v1/schools/${schoolId}/memberships`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          fullName,
          email,
          roleKeys: [role],
          temporaryPassword: 'TestPassword123',
        }),
      });
      const mJson = (await m.json()) as { data: SchoolMembershipWithUserDto };
      const login = await fetch(`${baseUrl}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'TestPassword123' }),
      });
      const token = ((await login.json()) as { token: string }).token;
      return { token, userId: mJson.data.userId };
    };

    headAToken = (await addAndLogin(schoolAId, 'Head A', 'heada@example.gh', 'headteacher')).token;
    acctAToken = (await addAndLogin(schoolAId, 'Acct A', 'accta@example.gh', 'accountant')).token;
    const t1 = await addAndLogin(schoolAId, 'Assigned Teacher', 't1@example.gh', 'teacher');
    assignedTeacherToken = t1.token;
    assignedTeacherUserId = t1.userId;
    unassignedTeacherToken = (await addAndLogin(schoolAId, 'Other Teacher', 't2@example.gh', 'teacher')).token;
    const p1 = await addAndLogin(schoolAId, 'Parent One', 'p1@example.gh', 'parent_guardian');
    parentToken = p1.token;
    parentUserId = p1.userId;
    headBToken = (await addAndLogin(schoolBId, 'Head B', 'headb@example.gh', 'headteacher')).token;
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it('Phase 3: sets up academic structure, people, tenant photo keys, and enforces cross-school isolation', async () => {
    const yr = await fetch(`${baseUrl}/api/v1/classes/years`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${headAToken}` },
      body: JSON.stringify({
        label: '2026/2027',
        startDate: '2026-09-01',
        endDate: '2027-07-31',
        isCurrent: true,
      }),
    });
    assert.equal(yr.status, 201);
    yearId = ((await yr.json()) as { data: AcademicYearDto }).data.id;

    const tm = await fetch(`${baseUrl}/api/v1/classes/terms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${headAToken}` },
      body: JSON.stringify({
        academicYearId: yearId,
        name: 'term_1',
        startDate: '2026-09-01',
        endDate: '2026-12-18',
        isCurrent: true,
      }),
    });
    assert.equal(tm.status, 201);
    termId = ((await tm.json()) as { data: AcademicTermDto }).data.id;

    const cls = await fetch(`${baseUrl}/api/v1/classes/classes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${headAToken}` },
      body: JSON.stringify({ name: 'JHS 1A', level: 'JHS 1', stream: 'A', capacity: 35 }),
    });
    assert.equal(cls.status, 201);
    classId = ((await cls.json()) as { data: SchoolClassDto }).data.id;

    const subj = await fetch(`${baseUrl}/api/v1/classes/subjects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${headAToken}` },
      body: JSON.stringify({ code: 'MATH', name: 'Mathematics', isCore: true }),
    });
    assert.equal(subj.status, 201);
    subjectId = ((await subj.json()) as { data: SubjectDto }).data.id;

    const teacher = await fetch(`${baseUrl}/api/v1/teachers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${headAToken}` },
      body: JSON.stringify({
        staffCode: 'TCH-001',
        fullName: 'Assigned Teacher',
        email: 't1@example.gh',
        qualification: 'B.Ed Mathematics',
        userId: assignedTeacherUserId,
      }),
    });
    assert.equal(teacher.status, 201);
    const teacherJson = (await teacher.json()) as { data: TeacherProfileDto };
    teacherAId = teacherJson.data.id;
    assert.ok(teacherJson.data.photoObjectKey?.startsWith(`schools/${schoolAId}/teachers/`));

    const assign = await fetch(`${baseUrl}/api/v1/classes/assignments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${headAToken}` },
      body: JSON.stringify({ classId, subjectId, teacherId: teacherAId }),
    });
    assert.equal(assign.status, 201);

    const st1 = await fetch(`${baseUrl}/api/v1/students`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${headAToken}` },
      body: JSON.stringify({
        admissionNumber: 'ADM-001',
        firstName: 'Kofi',
        lastName: 'Sample',
        gender: 'male',
        classId,
      }),
    });
    assert.equal(st1.status, 201);
    const st1Data = ((await st1.json()) as { data: StudentDto }).data;
    student1Id = st1Data.id;
    assert.ok(st1Data.photoObjectKey?.startsWith(`schools/${schoolAId}/students/`));

    const st2 = await fetch(`${baseUrl}/api/v1/students`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${headAToken}` },
      body: JSON.stringify({
        admissionNumber: 'ADM-002',
        firstName: 'Ama',
        lastName: 'Sample',
        gender: 'female',
        classId,
      }),
    });
    assert.equal(st2.status, 201);
    student2Id = ((await st2.json()) as { data: StudentDto }).data.id;

    const g1 = await fetch(`${baseUrl}/api/v1/parents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${headAToken}` },
      body: JSON.stringify({
        fullName: 'Parent One',
        phone: '+233 24 000 0001',
        email: 'p1@example.gh',
        userId: parentUserId,
      }),
    });
    assert.equal(g1.status, 201);
    guardianId = ((await g1.json()) as { data: GuardianDto }).data.id;

    const link = await fetch(`${baseUrl}/api/v1/parents/links`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${headAToken}` },
      body: JSON.stringify({
        studentId: student1Id,
        guardianId,
        relationship: 'Mother',
        isPrimary: true,
      }),
    });
    assert.equal(link.status, 201);

    // School B cannot see School A students or classes
    const schoolBStudents = await fetch(`${baseUrl}/api/v1/students`, {
      headers: { Authorization: `Bearer ${headBToken}` },
    });
    assert.equal(schoolBStudents.status, 200);
    assert.equal(((await schoolBStudents.json()) as { data: StudentDto[] }).data.length, 0);

    const schoolBClasses = await fetch(`${baseUrl}/api/v1/classes/classes`, {
      headers: { Authorization: `Bearer ${headBToken}` },
    });
    assert.equal(schoolBClasses.status, 200);
    assert.equal(((await schoolBClasses.json()) as { data: SchoolClassDto[] }).data.length, 0);
  });

  it('Phase 4: enforces teacher assignment, server-side Ghana grading, published lock, and parent ward-only report cards', async () => {
    const createExam = await fetch(`${baseUrl}/api/v1/exams`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${headAToken}` },
      body: JSON.stringify({
        termId,
        classId,
        subjectId,
        title: 'Term 1 End-of-Term Mathematics',
        caMaxScore: 30,
        examMaxScore: 70,
      }),
    });
    assert.equal(createExam.status, 201);
    examId = ((await createExam.json()) as { data: ExamDto }).data.id;

    // Open exam for score entry
    const open = await fetch(`${baseUrl}/api/v1/exams/${examId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${headAToken}` },
      body: JSON.stringify({ status: 'open' }),
    });
    assert.equal(open.status, 200);

    // Unassigned teacher rejected
    const denied = await fetch(`${baseUrl}/api/v1/exams/${examId}/scores`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${unassignedTeacherToken}` },
      body: JSON.stringify({ studentId: student1Id, caScore: 25, examScore: 60 }),
    });
    assert.equal(denied.status, 403);
    assert.equal(((await denied.json()) as { error: { code: string } }).error.code, 'NOT_ASSIGNED_SUBJECT');

    // Assigned teacher enters scores for both students
    const sc1 = await fetch(`${baseUrl}/api/v1/exams/${examId}/scores`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${assignedTeacherToken}` },
      body: JSON.stringify({ studentId: student1Id, caScore: 26, examScore: 62 }),
    });
    assert.equal(sc1.status, 200);
    const sc1Data = ((await sc1.json()) as { data: ExamScoreDto }).data;
    assert.equal(sc1Data.totalScore, 88);
    assert.equal(sc1Data.gradeLabel, '1');
    assert.equal(sc1Data.remark, 'Highest');

    const sc2 = await fetch(`${baseUrl}/api/v1/exams/${examId}/scores`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${assignedTeacherToken}` },
      body: JSON.stringify({ studentId: student2Id, caScore: 20, examScore: 45 }),
    });
    assert.equal(sc2.status, 200);
    assert.equal(((await sc2.json()) as { data: ExamScoreDto }).data.totalScore, 65);

    // Remarks saved
    const rem = await fetch(`${baseUrl}/api/v1/report-cards/student/${student1Id}/term/${termId}/remarks`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${headAToken}` },
      body: JSON.stringify({
        classTeacherRemark: 'Consistently diligent in Mathematics.',
        headteacherRemark: 'Excellent performance.',
        nextTermBegins: '2027-01-11',
      }),
    });
    assert.equal(rem.status, 200);

    // Publish exam -> locks edits
    const pub = await fetch(`${baseUrl}/api/v1/exams/${examId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${headAToken}` },
      body: JSON.stringify({ status: 'published' }),
    });
    assert.equal(pub.status, 200);

    const lockedEdit = await fetch(`${baseUrl}/api/v1/exams/${examId}/scores`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${assignedTeacherToken}` },
      body: JSON.stringify({ studentId: student1Id, caScore: 30, examScore: 70 }),
    });
    assert.equal(lockedEdit.status, 409);
    assert.equal(((await lockedEdit.json()) as { error: { code: string } }).error.code, 'EXAM_PUBLISHED_LOCKED');

    // Parent can view linked ward's published report card
    const wardCard = await fetch(`${baseUrl}/api/v1/report-cards/student/${student1Id}/term/${termId}`, {
      headers: { Authorization: `Bearer ${parentToken}` },
    });
    assert.equal(wardCard.status, 200);
    const card = ((await wardCard.json()) as { data: ReportCardDto }).data;
    assert.equal(card.totalScore, 88);
    assert.equal(card.classPosition, 1);
    assert.equal(card.classSize, 2);
    assert.equal(card.headteacherRemark, 'Excellent performance.');

    // Parent cannot view unlinked student's report card
    const otherCard = await fetch(`${baseUrl}/api/v1/report-cards/student/${student2Id}/term/${termId}`, {
      headers: { Authorization: `Bearer ${parentToken}` },
    });
    assert.equal(otherCard.status, 403);
    assert.equal(((await otherCard.json()) as { error: { code: string } }).error.code, 'FORBIDDEN_WARD');
  });

  it('Phase 5: manages GHS fee items, term invoices, payments, overpayment rejection, non-destructive reversals, and SaaS subscriptions', async () => {
    const item = await fetch(`${baseUrl}/api/v1/fees/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${acctAToken}` },
      body: JSON.stringify({
        termId,
        name: 'Term 1 Tuition',
        amountGhs: 1200,
        isMandatory: true,
      }),
    });
    assert.equal(item.status, 201);

    const gen = await fetch(`${baseUrl}/api/v1/fees/invoices/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${acctAToken}` },
      body: JSON.stringify({ termId, dueDate: '2026-10-15' }),
    });
    assert.equal(gen.status, 201);
    const generated = ((await gen.json()) as { data: StudentFeeInvoiceDto[] }).data;
    assert.equal(generated.length, 2);
    const st1Invoice = generated.find((i) => i.studentId === student1Id)!;
    assert.equal(st1Invoice.totalAmountGhs, 1200);
    assert.equal(st1Invoice.status, 'unpaid');

    // Partial payment
    const pay1 = await fetch(`${baseUrl}/api/v1/fees/payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${acctAToken}` },
      body: JSON.stringify({
        invoiceId: st1Invoice.id,
        amountGhs: 500,
        method: 'mobile_money',
        reference: 'MM-REF-001',
      }),
    });
    assert.equal(pay1.status, 201);
    const pay1Data = ((await pay1.json()) as { data: FeePaymentDto }).data;
    assert.match(pay1Data.receiptNumber, /^RCP-2026-\d{6}$/);

    // Overpayment rejected
    const over = await fetch(`${baseUrl}/api/v1/fees/payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${acctAToken}` },
      body: JSON.stringify({
        invoiceId: st1Invoice.id,
        amountGhs: 800,
        method: 'cash',
      }),
    });
    assert.equal(over.status, 409);
    assert.equal(((await over.json()) as { error: { code: string } }).error.code, 'OVERPAYMENT');

    // Non-destructive reversal restores balance
    const rev = await fetch(`${baseUrl}/api/v1/fees/payments/${pay1Data.id}/reverse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${acctAToken}` },
      body: JSON.stringify({ reason: 'Duplicate mobile money confirmation' }),
    });
    assert.equal(rev.status, 200);
    assert.ok(((await rev.json()) as { data: FeePaymentDto }).data.reversedAt);

    // Full payment settles invoice
    const payFull = await fetch(`${baseUrl}/api/v1/fees/payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${acctAToken}` },
      body: JSON.stringify({
        invoiceId: st1Invoice.id,
        amountGhs: 1200,
        method: 'bank_transfer',
      }),
    });
    assert.equal(payFull.status, 201);

    // Parent sees only linked ward's invoice with paid status
    const parentInvs = await fetch(`${baseUrl}/api/v1/fees/my-invoices`, {
      headers: { Authorization: `Bearer ${parentToken}` },
    });
    assert.equal(parentInvs.status, 200);
    const parentRows = ((await parentInvs.json()) as { data: StudentFeeInvoiceDto[] }).data;
    assert.equal(parentRows.length, 1);
    assert.equal(parentRows[0].studentId, student1Id);
    assert.equal(parentRows[0].status, 'paid');
    assert.equal(parentRows[0].balanceGhs, 0);

    // SaaS subscriptions: Super Admin creates plan & assigns to School A
    const plan = await fetch(`${baseUrl}/api/v1/subscriptions/plans`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        code: 'STD-TERM',
        name: 'Standard Termly',
        billingCycle: 'termly',
        priceGhs: 1500,
        maxStudents: 500,
        maxStaff: 40,
      }),
    });
    assert.equal(plan.status, 201);
    const planId = ((await plan.json()) as { data: SubscriptionPlanDto }).data.id;

    const assignSub = await fetch(`${baseUrl}/api/v1/subscriptions/schools`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        schoolId: schoolAId,
        planId,
        status: 'active',
        startDate: '2026-09-01',
        endDate: '2026-12-31',
      }),
    });
    assert.equal(assignSub.status, 201);

    // School A leadership reads own subscription
    const mySub = await fetch(`${baseUrl}/api/v1/subscriptions/my-school`, {
      headers: { Authorization: `Bearer ${headAToken}` },
    });
    assert.equal(mySub.status, 200);
    const mySubRows = ((await mySub.json()) as { data: SchoolSubscriptionDto[] }).data;
    assert.equal(mySubRows.length, 1);
    assert.equal(mySubRows[0].planCode, 'STD-TERM');

    // Teacher cannot read subscription status
    const teacherSub = await fetch(`${baseUrl}/api/v1/subscriptions/my-school`, {
      headers: { Authorization: `Bearer ${assignedTeacherToken}` },
    });
    assert.equal(teacherSub.status, 403);

    // Audit trail captures mutations
    assert.ok(repos.audits.length >= 15);
  });
});
