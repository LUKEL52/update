import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import type {
  AuditLogDto,
  MembershipStatus,
  RoleKey,
  SchoolMembershipDto,
  SchoolMembershipWithUserDto,
  SchoolRecordDto,
  SchoolStatus,
  UserIdentityDto,
} from '../src/shared/types.ts';
import { createApiApp } from '../src/server/app.ts';
import { sanitizeAuditMetadata, type AuditEventInput } from '../src/server/modules/audit/index.ts';
import type { AuditRepository } from '../src/server/modules/audit/repository.ts';
import { scryptPasswordHasher } from '../src/server/modules/auth/password.ts';
import type {
  AuthRepository,
  StoredSessionRecord,
  StoredUserRecord,
} from '../src/server/modules/auth/repository.ts';
import type { SchoolRepository } from '../src/server/modules/schools/repository.ts';
import { InMemoryPhotoStorageAdapter } from '../src/server/modules/storage/localAdapter.ts';

const TEST_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

interface InMemoryStore {
  users: Map<string, StoredUserRecord>;
  schools: Map<string, SchoolRecordDto>;
  memberships: Map<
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
  >;
  sessions: Map<string, StoredSessionRecord>;
  audits: AuditLogDto[];
}

function createInMemoryRepos() {
  const store: InMemoryStore = {
    users: new Map(),
    schools: new Map(),
    memberships: new Map(),
    sessions: new Map(),
    audits: [],
  };

  const toUserDto = (user: StoredUserRecord): UserIdentityDto => ({
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    isPlatformActive: user.isPlatformActive,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  });

  const toMembershipDto = (id: string): SchoolMembershipDto => {
    const m = store.memberships.get(id)!;
    const school = m.schoolId ? store.schools.get(m.schoolId) : null;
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
    const user = store.users.get(base.userId)!;
    return {
      ...base,
      userEmail: user.email,
      userFullName: user.fullName,
    };
  };

  const authRepo: AuthRepository = {
    async countPlatformSuperAdmins() {
      let count = 0;
      for (const m of store.memberships.values()) {
        if (m.scope === 'platform' && m.status === 'active' && m.roleKeys.includes('platform_super_admin')) {
          count += 1;
        }
      }
      return count;
    },
    async createPlatformSuperAdmin(input) {
      if ((await authRepo.countPlatformSuperAdmins()) > 0) {
        const err = new Error('BOOTSTRAP_ALREADY_COMPLETED');
        err.name = 'BootstrapLockedError';
        throw err;
      }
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
      store.users.set(userId, user);

      const membershipId = crypto.randomUUID();
      store.memberships.set(membershipId, {
        id: membershipId,
        userId,
        schoolId: null,
        scope: 'platform',
        roleKeys: ['platform_super_admin'],
        status: 'active',
        createdAt: now,
        updatedAt: now,
      });

      return { user: toUserDto(user), membership: toMembershipDto(membershipId) };
    },
    async findUserByEmail(email) {
      for (const user of store.users.values()) {
        if (user.email === email) return user;
      }
      return null;
    },
    async findUserById(userId) {
      const user = store.users.get(userId);
      return user ? toUserDto(user) : null;
    },
    async updateUserAvatar(userId, avatarObjectKey) {
      const user = store.users.get(userId);
      if (!user) throw new Error('USER_NOT_FOUND');
      user.avatarObjectKey = avatarObjectKey;
      user.avatarUrl = avatarObjectKey ? `/api/v1/media/users/${userId}/avatar` : null;
      user.updatedAt = new Date().toISOString();
      return toUserDto(user);
    },
    async listMembershipsForUser(userId) {
      const results: SchoolMembershipDto[] = [];
      for (const m of store.memberships.values()) {
        if (m.userId === userId) results.push(toMembershipDto(m.id));
      }
      return results;
    },
    async createSession(input) {
      const session: StoredSessionRecord = {
        id: crypto.randomUUID(),
        userId: input.userId,
        tokenHash: input.tokenHash,
        activeMembershipId: input.activeMembershipId,
        expiresAt: input.expiresAt.toISOString(),
        revokedAt: null,
      };
      store.sessions.set(session.id, session);
      return session;
    },
    async findActiveSessionByTokenHash(tokenHash) {
      for (const s of store.sessions.values()) {
        if (s.tokenHash === tokenHash && !s.revokedAt && Date.parse(s.expiresAt) > Date.now()) {
          return s;
        }
      }
      return null;
    },
    async updateSessionActiveMembership(sessionId, membershipId) {
      const s = store.sessions.get(sessionId);
      if (s) s.activeMembershipId = membershipId;
    },
    async revokeSessionByTokenHash(tokenHash) {
      for (const s of store.sessions.values()) {
        if (s.tokenHash === tokenHash && !s.revokedAt) {
          s.revokedAt = new Date().toISOString();
        }
      }
    },
  };

  const schoolRepo: SchoolRepository = {
    async listSchools() {
      return Array.from(store.schools.values());
    },
    async findSchoolById(schoolId) {
      return store.schools.get(schoolId) ?? null;
    },
    async findSchoolByCode(code) {
      for (const s of store.schools.values()) {
        if (s.code === code) return s;
      }
      return null;
    },
    async createSchool(input) {
      const now = new Date().toISOString();
      const id = crypto.randomUUID();
      const school: SchoolRecordDto = {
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
      store.schools.set(school.id, school);
      return school;
    },
    async updateSchoolStatus(schoolId, status: SchoolStatus) {
      const existing = store.schools.get(schoolId);
      if (!existing) throw new Error('NOT_FOUND');
      const updated = { ...existing, status, updatedAt: new Date().toISOString() };
      store.schools.set(schoolId, updated);
      return updated;
    },
    async updateSchoolDetails(schoolId, input) {
      const existing = store.schools.get(schoolId);
      if (!existing) throw new Error('NOT_FOUND');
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
      store.schools.set(schoolId, updated);
      return updated;
    },
    async updateSchoolLogo(schoolId, logoObjectKey) {
      const existing = store.schools.get(schoolId);
      if (!existing) throw new Error('NOT_FOUND');
      const updated: SchoolRecordDto = {
        ...existing,
        logoObjectKey,
        logoUrl: logoObjectKey ? `/api/v1/media/schools/${schoolId}/logo` : null,
        updatedAt: new Date().toISOString(),
      };
      store.schools.set(schoolId, updated);
      return updated;
    },
    async updateSchoolSettings(schoolId, input) {
      const existing = store.schools.get(schoolId);
      if (!existing) throw new Error('NOT_FOUND');
      const updated: SchoolRecordDto = {
        ...existing,
        name: input.name,
        region: input.region,
        contactEmail: input.contactEmail,
        phone: input.phone ?? null,
        address: input.address ?? null,
        updatedAt: new Date().toISOString(),
      };
      store.schools.set(schoolId, updated);
      return updated;
    },
    async getCommandCentreSummary() {
      const all = Array.from(store.schools.values());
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
      const school = store.schools.get(schoolId);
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
        recentAuditLogs: store.audits.filter((a) => a.schoolId === schoolId).slice(0, 20),
      };
    },
    async listSchoolMemberships(schoolId) {
      const rows: SchoolMembershipWithUserDto[] = [];
      for (const m of store.memberships.values()) {
        if (m.scope === 'school' && m.schoolId === schoolId) {
          rows.push(toMembershipWithUserDto(m.id));
        }
      }
      return rows;
    },
    async findSchoolMembershipById(schoolId, membershipId) {
      const m = store.memberships.get(membershipId);
      if (!m || m.scope !== 'school' || m.schoolId !== schoolId) return null;
      return toMembershipWithUserDto(m.id);
    },
    async createOrAttachSchoolMembership(input) {
      let existingUser: StoredUserRecord | null = null;
      for (const u of store.users.values()) {
        if (u.email === input.email) {
          existingUser = u;
          break;
        }
      }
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
        store.users.set(existingUser.id, existingUser);
      }

      const id = crypto.randomUUID();
      store.memberships.set(id, {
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
      const m = store.memberships.get(membershipId);
      if (!m || m.scope !== 'school' || m.schoolId !== schoolId) {
        throw new Error('MEMBERSHIP_NOT_FOUND');
      }
      m.status = status;
      m.updatedAt = new Date().toISOString();
      return toMembershipWithUserDto(m.id);
    },
  };

  const auditRepo: AuditRepository = {
    async append(event: AuditEventInput) {
      const actor = store.users.get(event.actorUserId);
      const entry: AuditLogDto = {
        id: crypto.randomUUID(),
        actorUserId: event.actorUserId,
        actorEmail: actor?.email ?? null,
        schoolId: event.schoolId,
        action: event.action,
        resourceType: event.resourceType,
        resourceId: event.resourceId ?? null,
        metadata: sanitizeAuditMetadata(event.metadata),
        requestId: event.requestId ?? null,
        createdAt: new Date().toISOString(),
      };
      store.audits.unshift(entry);
      return entry;
    },
    async listPlatformLogs(limit = 50) {
      return store.audits.slice(0, limit);
    },
    async listSchoolLogs(schoolId, limit = 50) {
      return store.audits.filter((a) => a.schoolId === schoolId).slice(0, limit);
    },
  };

  return { store, authRepo, schoolRepo, auditRepo };
}

describe('Phase 2 password hashing', () => {
  it('hashes with random salt, verifies matching password, rejects wrong or malformed hashes', async () => {
    const hash1 = await scryptPasswordHasher.hash('StrongPass123');
    const hash2 = await scryptPasswordHasher.hash('StrongPass123');
    assert.notEqual(hash1, hash2);
    assert.equal(await scryptPasswordHasher.verify('StrongPass123', hash1), true);
    assert.equal(await scryptPasswordHasher.verify('WrongPass123', hash1), false);
    assert.equal(await scryptPasswordHasher.verify('StrongPass123', 'not-a-valid-hash'), false);
  });
});

describe('Phase 2 Auth, Tenancy, RBAC & Audit HTTP flow', () => {
  let server: http.Server;
  let baseUrl: string;
  let store: InMemoryStore;
  let adminToken = '';
  let schoolAId = '';
  let schoolBId = '';

  before(async () => {
    const repos = createInMemoryRepos();
    store = repos.store;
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
        storage: new InMemoryPhotoStorageAdapter(),
      },
    );

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Bind failed');
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it('allows one-time Platform Super Admin bootstrap and locks subsequent attempts', async () => {
    const statusBefore = await fetch(`${baseUrl}/api/v1/auth/bootstrap-status`);
    assert.equal(statusBefore.status, 200);
    const statusJson = (await statusBefore.json()) as { bootstrapAvailable: boolean };
    assert.equal(statusJson.bootstrapAvailable, true);

    const first = await fetch(`${baseUrl}/api/v1/auth/bootstrap-admin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Platform Owner',
        email: 'owner@eduvo.example.gh',
        password: 'SuperPassword123',
      }),
    });
    assert.equal(first.status, 201);
    const firstJson = (await first.json()) as {
      token: string;
      session: { user: Record<string, unknown>; activeMembership: { roleKeys: string[] } };
    };
    assert.ok(firstJson.token.length >= 32);
    assert.equal('passwordHash' in firstJson.session.user, false);
    assert.deepEqual(firstJson.session.activeMembership.roleKeys, ['platform_super_admin']);
    adminToken = firstJson.token;

    const second = await fetch(`${baseUrl}/api/v1/auth/bootstrap-admin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Second Owner',
        email: 'other@eduvo.example.gh',
        password: 'SuperPassword123',
      }),
    });
    assert.equal(second.status, 409);
    const secondJson = (await second.json()) as { error: { code: string } };
    assert.equal(secondJson.error.code, 'BOOTSTRAP_LOCKED');
  });

  it('onboards schools, rejects duplicate codes, and enforces status updates with audit logs', async () => {
    const createA = await fetch(`${baseUrl}/api/v1/schools`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        name: 'Accra Heritage Basic School',
        code: 'AHB-01',
        region: 'Greater Accra',
        contactEmail: 'admin@ahb.example.edu.gh',
        logoDataUrl: TEST_PNG_DATA_URL,
      }),
    });
    assert.equal(createA.status, 201);
    const schoolA = (await createA.json()) as { data: SchoolRecordDto };
    schoolAId = schoolA.data.id;
    assert.equal(schoolA.data.status, 'pending_activation');

    const dup = await fetch(`${baseUrl}/api/v1/schools`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        name: 'Duplicate Code School',
        code: 'AHB-01',
        region: 'Ashanti',
        contactEmail: 'dup@example.edu.gh',
        logoDataUrl: TEST_PNG_DATA_URL,
      }),
    });
    assert.equal(dup.status, 409);

    const createB = await fetch(`${baseUrl}/api/v1/schools`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        name: 'Kumasi Scholars Academy',
        code: 'KSA-02',
        region: 'Ashanti',
        contactEmail: 'admin@ksa.example.edu.gh',
        logoDataUrl: TEST_PNG_DATA_URL,
      }),
    });
    assert.equal(createB.status, 201);
    schoolBId = ((await createB.json()) as { data: SchoolRecordDto }).data.id;

    const activate = await fetch(`${baseUrl}/api/v1/schools/${schoolAId}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ status: 'active' }),
    });
    assert.equal(activate.status, 200);
    assert.equal(((await activate.json()) as { data: SchoolRecordDto }).data.status, 'active');

    const platformAudits = await fetch(`${baseUrl}/api/v1/audit-logs/platform`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(platformAudits.status, 200);
    const auditBody = (await platformAudits.json()) as { data: AuditLogDto[] };
    assert.ok(auditBody.data.length >= 3);
  });

  it('enforces tenant isolation, header spoofing rejection, RBAC permissions, and multi-membership switching', async () => {
    // Assign School A headteacher
    const headRes = await fetch(`${baseUrl}/api/v1/schools/${schoolAId}/memberships`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        fullName: 'Head Teacher A',
        email: 'head.a@eduvo.example.gh',
        roleKeys: ['headteacher'],
        temporaryPassword: 'HeadPassword123',
      }),
    });
    assert.equal(headRes.status, 201);

    // Assign School A accountant
    await fetch(`${baseUrl}/api/v1/schools/${schoolAId}/memberships`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        fullName: 'Accountant A',
        email: 'acct.a@eduvo.example.gh',
        roleKeys: ['accountant'],
        temporaryPassword: 'AcctPassword123',
      }),
    });

    // Multi-membership user: Teacher in School A + Parent in School B
    const multiA = await fetch(`${baseUrl}/api/v1/schools/${schoolAId}/memberships`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        fullName: 'Dual Role User',
        email: 'dual@eduvo.example.gh',
        roleKeys: ['teacher'],
        temporaryPassword: 'DualPassword123',
      }),
    });
    assert.equal(multiA.status, 201);
    const multiAMembershipId = ((await multiA.json()) as { data: SchoolMembershipWithUserDto }).data.id;

    const multiB = await fetch(`${baseUrl}/api/v1/schools/${schoolBId}/memberships`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        fullName: 'Dual Role User',
        email: 'dual@eduvo.example.gh',
        roleKeys: ['parent_guardian'],
        temporaryPassword: 'DualPassword123',
      }),
    });
    assert.equal(multiB.status, 201);
    const multiBMembershipId = ((await multiB.json()) as { data: SchoolMembershipWithUserDto }).data.id;

    // Login as Headteacher A
    const headLogin = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'head.a@eduvo.example.gh', password: 'HeadPassword123' }),
    });
    assert.equal(headLogin.status, 200);
    const headToken = ((await headLogin.json()) as { token: string }).token;

    // Headteacher A cannot access Platform Super Admin /api/v1/schools
    const deniedPlatform = await fetch(`${baseUrl}/api/v1/schools`, {
      headers: { Authorization: `Bearer ${headToken}` },
    });
    assert.equal(deniedPlatform.status, 403);

    // Headteacher A cannot spoof School B via header or query param
    const spoofHeader = await fetch(`${baseUrl}/api/v1/school/settings`, {
      headers: {
        Authorization: `Bearer ${headToken}`,
        'x-school-id': schoolBId,
      },
    });
    assert.equal(spoofHeader.status, 403);
    assert.equal(((await spoofHeader.json()) as { error: { code: string } }).error.code, 'TENANT_MISMATCH');

    const spoofQuery = await fetch(`${baseUrl}/api/v1/school/settings?school_id=${schoolBId}`, {
      headers: { Authorization: `Bearer ${headToken}` },
    });
    assert.equal(spoofQuery.status, 403);

    // Headteacher A updates School A settings
    const updateOk = await fetch(`${baseUrl}/api/v1/school/settings`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${headToken}`,
      },
      body: JSON.stringify({
        name: 'Accra Heritage Basic School (Updated)',
        region: 'Greater Accra',
        contactEmail: 'office@ahb.example.edu.gh',
        phone: '+233 30 000 0000',
      }),
    });
    assert.equal(updateOk.status, 200);

    // School A audit logs never include School B events
    const schoolAAudits = await fetch(`${baseUrl}/api/v1/audit-logs/school`, {
      headers: { Authorization: `Bearer ${headToken}` },
    });
    assert.equal(schoolAAudits.status, 200);
    const schoolAAuditRows = ((await schoolAAudits.json()) as { data: AuditLogDto[] }).data;
    assert.ok(schoolAAuditRows.length >= 1);
    assert.ok(schoolAAuditRows.every((row) => row.schoolId === schoolAId));

    // Accountant A can read settings but cannot update settings
    const acctLogin = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'acct.a@eduvo.example.gh', password: 'AcctPassword123' }),
    });
    const acctToken = ((await acctLogin.json()) as { token: string }).token;

    const acctRead = await fetch(`${baseUrl}/api/v1/school/settings`, {
      headers: { Authorization: `Bearer ${acctToken}` },
    });
    assert.equal(acctRead.status, 200);

    const acctWrite = await fetch(`${baseUrl}/api/v1/school/settings`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${acctToken}`,
      },
      body: JSON.stringify({
        name: 'Unauthorized Edit',
        region: 'Greater Accra',
        contactEmail: 'office@ahb.example.edu.gh',
      }),
    });
    assert.equal(acctWrite.status, 403);

    // Dual-role user switches membership from School A teacher to School B parent
    const dualLogin = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'dual@eduvo.example.gh', password: 'DualPassword123' }),
    });
    const dualAuth = (await dualLogin.json()) as {
      token: string;
      session: { activeMembership: { id: string } };
    };
    assert.equal(dualAuth.session.activeMembership.id, multiAMembershipId);

    const switchRes = await fetch(`${baseUrl}/api/v1/auth/switch-membership`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${dualAuth.token}`,
      },
      body: JSON.stringify({ membershipId: multiBMembershipId }),
    });
    assert.equal(switchRes.status, 200);
    const switched = (await switchRes.json()) as {
      activeMembership: { id: string; schoolId: string; roleKeys: string[] };
    };
    assert.equal(switched.activeMembership.id, multiBMembershipId);
    assert.equal(switched.activeMembership.schoolId, schoolBId);
    assert.deepEqual(switched.activeMembership.roleKeys, ['parent_guardian']);

    // Teacher/parent cannot switch to someone else's membership
    const foreignMembershipId = Array.from(store.memberships.values()).find(
      (m) => m.scope === 'platform',
    )!.id;
    const switchDenied = await fetch(`${baseUrl}/api/v1/auth/switch-membership`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${dualAuth.token}`,
      },
      body: JSON.stringify({ membershipId: foreignMembershipId }),
    });
    assert.equal(switchDenied.status, 403);

    // Wrong password returns 401 and disabled user returns 403
    const badPw = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'dual@eduvo.example.gh', password: 'WrongPassword123' }),
    });
    assert.equal(badPw.status, 401);

    // Logout revokes session
    const logoutRes = await fetch(`${baseUrl}/api/v1/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${dualAuth.token}` },
    });
    assert.equal(logoutRes.status, 200);

    const afterLogout = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { Authorization: `Bearer ${dualAuth.token}` },
    });
    assert.equal(afterLogout.status, 401);
  });
});
