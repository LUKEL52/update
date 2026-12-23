import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApiApp } from '../src/server/app.ts';
import type { AuditEventInput } from '../src/server/modules/audit/index.ts';
import type { AuditRepository } from '../src/server/modules/audit/repository.ts';
import type {
  AuthRepository,
  StoredSessionRecord,
  StoredUserRecord,
} from '../src/server/modules/auth/repository.ts';
import type { SchoolRepository } from '../src/server/modules/schools/repository.ts';
import {
  buildTenantPhotoKey,
  buildUserAvatarKey,
  sniffImageMimeFromBytes,
  validateAndDecodeImageDataUrl,
} from '../src/server/modules/storage/index.ts';
import {
  InMemoryPhotoStorageAdapter,
  LocalDiskPhotoStorageAdapter,
} from '../src/server/modules/storage/localAdapter.ts';
import type {
  AuditLogDto,
  CommandCentreSummaryDto,
  MembershipStatus,
  RoleKey,
  SchoolMembershipDto,
  SchoolMembershipWithUserDto,
  SchoolProfileDto,
  SchoolRecordDto,
  UserIdentityDto,
} from '../src/shared/types.ts';
import {
  MAX_IMAGE_UPLOAD_BYTES,
  getSchoolInitials,
  getUserAvatarInitial,
  validateSchoolDraft,
} from '../src/shared/validation.ts';

// Valid 1x1 PNG
const VALID_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

// Minimal valid JPEG header (>= 12 bytes with FF D8 FF prefix)
const VALID_JPEG_BYTES = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
]);
const VALID_JPEG_DATA_URL = `data:image/jpeg;base64,${VALID_JPEG_BYTES.toString('base64')}`;

// Minimal valid WebP header (RIFF....WEBP)
const VALID_WEBP_BYTES = Buffer.from('RIFF\x1a\x00\x00\x00WEBPVP8 \x0e\x00\x00\x00', 'binary');
const VALID_WEBP_DATA_URL = `data:image/webp;base64,${VALID_WEBP_BYTES.toString('base64')}`;

function createEnhancementsStore() {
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

  const toUserDto = (u: StoredUserRecord): UserIdentityDto => ({
    id: u.id,
    email: u.email,
    fullName: u.fullName,
    avatarObjectKey: u.avatarObjectKey ?? null,
    avatarUrl: u.avatarObjectKey ? `/api/v1/media/users/${u.id}/avatar` : null,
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
      schoolLogoObjectKey: school?.logoObjectKey ?? null,
      schoolLogoUrl: school?.logoObjectKey ? `/api/v1/media/schools/${school.id}/logo` : null,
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
    return {
      ...base,
      userEmail: u.email,
      userFullName: u.fullName,
      userAvatarObjectKey: u.avatarObjectKey ?? null,
      userAvatarUrl: u.avatarObjectKey ? `/api/v1/media/users/${u.id}/avatar` : null,
    };
  };

  const authRepo: AuthRepository = {
    async countPlatformSuperAdmins() {
      let c = 0;
      for (const m of memberships.values()) {
        if (m.scope === 'platform' && m.status === 'active' && m.roleKeys.includes('platform_super_admin')) {
          c += 1;
        }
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
        avatarObjectKey: null,
        avatarUrl: null,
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
        if (s.tokenHash === tokenHash && !s.revokedAt && Date.parse(s.expiresAt) > Date.now()) {
          return s;
        }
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
      schools.set(id, s);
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
    async getCommandCentreSummary(): Promise<CommandCentreSummaryDto> {
      const all = Array.from(schools.values());
      const activeSchools = all.filter((s) => s.status === 'active').length;
      const pendingSchools = all.filter((s) => s.status === 'pending_activation').length;
      const suspendedSchools = all.filter((s) => s.status === 'suspended').length;
      return {
        totals: {
          totalSchools: all.length,
          activeSchools,
          pendingSchools,
          suspendedSchools,
          totalStudents: 0,
          totalTeachersAndStaff: Array.from(memberships.values()).filter(
            (m) => m.scope === 'school' && m.status === 'active' && !m.roleKeys.includes('parent_guardian'),
          ).length,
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
          teachersAndStaff: Array.from(memberships.values()).filter(
            (m) => m.schoolId === s.id && m.status === 'active' && !m.roleKeys.includes('parent_guardian'),
          ).length,
          subscriptionStatus: 'none',
          subscriptionPlanName: null,
          subscriptionDueDate: null,
          subscriptionAmountGhs: 0,
          schoolStatus: s.status,
          createdAt: s.createdAt,
        })),
        notifications: all
          .filter((s) => s.status === 'pending_activation')
          .map((s) => ({
            id: `pending-${s.id}`,
            severity: 'info' as const,
            title: `${s.name} awaiting activation`,
            message: `Registered with code ${s.code}.`,
            schoolId: s.id,
            schoolName: s.name,
            createdAt: s.createdAt,
          })),
      };
    },
    async getSchoolProfile(schoolId): Promise<SchoolProfileDto | null> {
      const school = schools.get(schoolId);
      if (!school) return null;
      const schoolMembers = Array.from(memberships.values()).filter(
        (m) => m.scope === 'school' && m.schoolId === schoolId && m.status === 'active',
      );
      const teachersCount = schoolMembers.filter((m) => m.roleKeys.includes('teacher')).length;
      const staffCount = schoolMembers.filter(
        (m) => !m.roleKeys.includes('teacher') && !m.roleKeys.includes('parent_guardian'),
      ).length;
      return {
        school,
        stats: {
          enrolledStudents: 0,
          teachersCount,
          staffCount,
          totalMembers: schoolMembers.length,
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
          avatarObjectKey: null,
          avatarUrl: null,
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
      const actor = users.get(event.actorUserId);
      const entry: AuditLogDto = {
        id: crypto.randomUUID(),
        actorUserId: event.actorUserId,
        actorEmail: actor?.email ?? null,
        schoolId: event.schoolId,
        action: event.action,
        resourceType: event.resourceType,
        resourceId: event.resourceId ?? null,
        metadata: null,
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

  return { users, schools, memberships, audits, authRepo, schoolRepo, auditRepo };
}

describe('Platform enhancements: validation, initials & storage security', () => {
  it('computes avatar initials and school initials cleanly', () => {
    assert.equal(getUserAvatarInitial('Lukel Mensah'), 'L');
    assert.equal(getUserAvatarInitial('  ama boateng'), 'A');
    assert.equal(getUserAvatarInitial(''), null);
    assert.equal(getUserAvatarInitial(null), null);
    assert.equal(getUserAvatarInitial('   '), null);

    assert.equal(getSchoolInitials('Accra Heritage Basic School'), 'AH');
    assert.equal(getSchoolInitials('Eduvo'), 'ED');
    assert.equal(getSchoolInitials(''), 'ED');
  });

  it('validates image magic bytes and rejects SVG, HTML, spoofed MIME, empty, and oversized uploads', () => {
    const png = validateAndDecodeImageDataUrl(VALID_PNG_DATA_URL);
    assert.equal(png.ok, true);
    if (png.ok) {
      assert.equal(png.value.contentType, 'image/png');
      assert.equal(png.value.extension, 'png');
    }

    const jpg = validateAndDecodeImageDataUrl(VALID_JPEG_DATA_URL);
    assert.equal(jpg.ok, true);
    if (jpg.ok) {
      assert.equal(jpg.value.contentType, 'image/jpeg');
      assert.equal(jpg.value.extension, 'jpg');
    }

    const webp = validateAndDecodeImageDataUrl(VALID_WEBP_DATA_URL);
    assert.equal(webp.ok, true);
    if (webp.ok) {
      assert.equal(webp.value.contentType, 'image/webp');
      assert.equal(webp.value.extension, 'webp');
    }

    // Reject SVG XSS payload
    const svg = `data:image/svg+xml;base64,${Buffer.from('<svg onload="alert(1)"></svg>').toString('base64')}`;
    const svgRes = validateAndDecodeImageDataUrl(svg);
    assert.equal(svgRes.ok, false);

    // Reject spoofed MIME (HTML disguised as PNG)
    const spoofed = `data:image/png;base64,${Buffer.from('<script>alert(1)</script>').toString('base64')}`;
    const spoofRes = validateAndDecodeImageDataUrl(spoofed);
    assert.equal(spoofRes.ok, false);
    if (!spoofRes.ok) assert.equal(spoofRes.code, 'INVALID_IMAGE_FORMAT');

    // Reject empty
    const emptyRes = validateAndDecodeImageDataUrl('');
    assert.equal(emptyRes.ok, false);
    if (!emptyRes.ok) assert.equal(emptyRes.code, 'IMAGE_EMPTY');

    // Reject oversized (>2 MB)
    const hugePng = Buffer.alloc(MAX_IMAGE_UPLOAD_BYTES + 10);
    hugePng[0] = 0x89;
    hugePng[1] = 0x50;
    hugePng[2] = 0x4e;
    hugePng[3] = 0x47;
    hugePng[4] = 0x0d;
    hugePng[5] = 0x0a;
    hugePng[6] = 0x1a;
    hugePng[7] = 0x0a;
    const hugeRes = validateAndDecodeImageDataUrl(`data:image/png;base64,${hugePng.toString('base64')}`);
    assert.equal(hugeRes.ok, false);
    if (!hugeRes.ok) assert.equal(hugeRes.code, 'IMAGE_TOO_LARGE');

    assert.equal(sniffImageMimeFromBytes(Buffer.from('GIF89a......')), null);
  });

  it('prevents path traversal in storage keys and LocalDiskPhotoStorageAdapter', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'eduvo-media-test-'));
    try {
      const adapter = new LocalDiskPhotoStorageAdapter(tmpDir);
      assert.equal(
        buildTenantPhotoKey('school-123', 'school_logo', 'school-123', 'png'),
        'schools/school-123/identity/logo.png',
      );
      assert.equal(buildUserAvatarKey('user-456', 'jpg'), 'users/user-456/avatar.jpg');

      // Sanitization strips traversal characters
      assert.equal(
        buildTenantPhotoKey('../etc/passwd', 'school_logo', '../../root', 'png'),
        'schools/etcpasswd/identity/logo.png',
      );

      // readPhoto rejects traversal keys
      assert.equal(await adapter.readPhoto('../../package.json'), null);
      assert.equal(await adapter.readPhoto('schools/../../etc/passwd.png'), null);
      assert.equal(await adapter.readPhoto('users/abc/avatar.svg'), null);

      const png = validateAndDecodeImageDataUrl(VALID_PNG_DATA_URL);
      assert.equal(png.ok, true);
      if (png.ok) {
        const stored = await adapter.uploadPhoto({
          schoolId: 'school-1',
          ownerType: 'school_logo',
          ownerId: 'school-1',
          contentType: png.value.contentType,
          sizeBytes: png.value.sizeBytes,
          buffer: png.value.buffer,
        });
        const readBack = await adapter.readPhoto(stored.objectKey);
        assert.ok(readBack);
        assert.equal(readBack.contentType, 'image/png');
        assert.equal(readBack.buffer.equals(png.value.buffer), true);
        await adapter.deletePhoto(stored.objectKey);
        assert.equal(await adapter.readPhoto(stored.objectKey), null);
      }
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('requires school logo and separate proprietor fields when requested in validateSchoolDraft', () => {
    const missing = validateSchoolDraft(
      {
        name: 'Test School',
        code: 'TST-01',
        region: 'Greater Accra',
        contactEmail: 'admin@test.edu.gh',
      },
      { requireLogo: true, requireProprietor: true },
    );
    assert.equal(missing.ok, false);
    assert.ok(missing.errors.logo);
    assert.ok(missing.errors.proprietorName);
    assert.ok(missing.errors.proprietorPhone);
    assert.ok(missing.errors.proprietorEmail);
  });
});

describe('Platform enhancements: avatars, logos, media isolation, command centre & school profile HTTP API', () => {
  let server: http.Server;
  let baseUrl: string;
  let repos: ReturnType<typeof createEnhancementsStore>;
  let adminToken = '';
  let headAToken = '';
  let headBToken = '';
  let headAUserId = '';
  let headBUserId = '';
  let schoolAId = '';
  let schoolBId = '';

  before(async () => {
    repos = createEnhancementsStore();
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

    const boot = await fetch(`${baseUrl}/api/v1/auth/bootstrap-admin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Lukel Mensah',
        email: 'super@eduvo.gh',
        password: 'SuperPassword123',
      }),
    });
    assert.equal(boot.status, 201);
    adminToken = ((await boot.json()) as { token: string }).token;
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it('enforces compulsory valid logo on school registration and stores separate proprietor contacts', async () => {
    // Missing logo -> 400
    const noLogo = await fetch(`${baseUrl}/api/v1/schools`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'No Logo School',
        code: 'NLO-01',
        region: 'Greater Accra',
        contactEmail: 'admin@nologo.edu.gh',
      }),
    });
    assert.equal(noLogo.status, 400);

    // Invalid SVG logo -> 400
    const badLogo = await fetch(`${baseUrl}/api/v1/schools`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'Bad Logo School',
        code: 'BLO-01',
        region: 'Greater Accra',
        contactEmail: 'admin@badlogo.edu.gh',
        logoDataUrl: `data:image/svg+xml;base64,${Buffer.from('<svg></svg>').toString('base64')}`,
      }),
    });
    assert.equal(badLogo.status, 400);

    // Valid School A with distinct proprietor contact
    const createA = await fetch(`${baseUrl}/api/v1/schools`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'Heritage Ridge Academy',
        code: 'HRA-01',
        region: 'Greater Accra',
        phone: '+233 30 222 1111',
        address: 'East Legon, Accra',
        contactEmail: 'office@hra.edu.gh',
        proprietorName: 'Ama Owusu',
        proprietorPhone: '+233 24 555 8888',
        proprietorEmail: 'ama.owusu@personal.gh',
        logoDataUrl: VALID_PNG_DATA_URL,
      }),
    });
    assert.equal(createA.status, 201);
    const schoolA = ((await createA.json()) as { data: SchoolRecordDto }).data;
    schoolAId = schoolA.id;
    assert.ok(schoolA.logoObjectKey);
    assert.equal(schoolA.proprietorName, 'Ama Owusu');
    assert.equal(schoolA.proprietorPhone, '+233 24 555 8888');
    assert.equal(schoolA.proprietorEmail, 'ama.owusu@personal.gh');
    assert.notEqual(schoolA.proprietorEmail, schoolA.contactEmail);

    // Duplicate school code -> 409
    const dupCode = await fetch(`${baseUrl}/api/v1/schools`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'Duplicate Code Academy',
        code: 'HRA-01',
        region: 'Ashanti',
        contactEmail: 'dup@hra.edu.gh',
        logoDataUrl: VALID_PNG_DATA_URL,
      }),
    });
    assert.equal(dupCode.status, 409);

    // Valid School B
    const createB = await fetch(`${baseUrl}/api/v1/schools`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'Kumasi Beacon School',
        code: 'KBS-02',
        region: 'Ashanti',
        contactEmail: 'office@kbs.edu.gh',
        logoDataUrl: VALID_JPEG_DATA_URL,
      }),
    });
    assert.equal(createB.status, 201);
    schoolBId = ((await createB.json()) as { data: SchoolRecordDto }).data.id;

    // Create headteachers for both schools
    const mA = await fetch(`${baseUrl}/api/v1/schools/${schoolAId}/memberships`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        fullName: 'Head Alpha',
        email: 'heada@hra.edu.gh',
        roleKeys: ['headteacher'],
        temporaryPassword: 'TestPassword123',
      }),
    });
    headAUserId = ((await mA.json()) as { data: SchoolMembershipWithUserDto }).data.userId;

    const mB = await fetch(`${baseUrl}/api/v1/schools/${schoolBId}/memberships`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        fullName: 'Head Beta',
        email: 'headb@kbs.edu.gh',
        roleKeys: ['headteacher'],
        temporaryPassword: 'TestPassword123',
      }),
    });
    headBUserId = ((await mB.json()) as { data: SchoolMembershipWithUserDto }).data.userId;

    headAToken = (
      (await (
        await fetch(`${baseUrl}/api/v1/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'heada@hra.edu.gh', password: 'TestPassword123' }),
        })
      ).json()) as { token: string }
    ).token;

    headBToken = (
      (await (
        await fetch(`${baseUrl}/api/v1/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'headb@kbs.edu.gh', password: 'TestPassword123' }),
        })
      ).json()) as { token: string }
    ).token;
  });

  it('supports self-only avatar upload/remove and blocks cross-school media access', async () => {
    // Reject invalid avatar upload
    const badAvatar = await fetch(`${baseUrl}/api/v1/auth/me/avatar`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${headAToken}` },
      body: JSON.stringify({
        imageDataUrl: `data:image/png;base64,${Buffer.from('not-a-png-file-at-all').toString('base64')}`,
      }),
    });
    assert.equal(badAvatar.status, 400);

    // Upload valid avatar for Head A
    const uploadA = await fetch(`${baseUrl}/api/v1/auth/me/avatar`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${headAToken}` },
      body: JSON.stringify({ imageDataUrl: VALID_PNG_DATA_URL }),
    });
    assert.equal(uploadA.status, 200);
    const updatedUser = ((await uploadA.json()) as { data: UserIdentityDto }).data;
    assert.ok(updatedUser.avatarObjectKey);
    assert.equal(updatedUser.avatarUrl, `/api/v1/media/users/${headAUserId}/avatar`);

    // Unauthenticated media request -> 401
    const unauth = await fetch(`${baseUrl}/api/v1/media/schools/${schoolAId}/logo`);
    assert.equal(unauth.status, 401);

    // Same-school user can read their school logo with nosniff + private cache
    const sameSchoolLogo = await fetch(`${baseUrl}/api/v1/media/schools/${schoolAId}/logo`, {
      headers: { Authorization: `Bearer ${headAToken}` },
    });
    assert.equal(sameSchoolLogo.status, 200);
    assert.equal(sameSchoolLogo.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(sameSchoolLogo.headers.get('cache-control'), 'private, max-age=300');
    assert.equal(sameSchoolLogo.headers.get('content-type'), 'image/png');

    // Cross-school user CANNOT read School A logo -> 403
    const crossLogo = await fetch(`${baseUrl}/api/v1/media/schools/${schoolAId}/logo`, {
      headers: { Authorization: `Bearer ${headBToken}` },
    });
    assert.equal(crossLogo.status, 403);

    // Cross-school user CANNOT read Head A avatar -> 403
    const crossAvatar = await fetch(`${baseUrl}/api/v1/media/users/${headAUserId}/avatar`, {
      headers: { Authorization: `Bearer ${headBToken}` },
    });
    assert.equal(crossAvatar.status, 403);

    // Self & Super Admin CAN read Head A avatar -> 200
    const selfAvatar = await fetch(`${baseUrl}/api/v1/media/users/${headAUserId}/avatar`, {
      headers: { Authorization: `Bearer ${headAToken}` },
    });
    assert.equal(selfAvatar.status, 200);

    const adminAvatar = await fetch(`${baseUrl}/api/v1/media/users/${headAUserId}/avatar`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(adminAvatar.status, 200);

    // Head A removes own avatar
    const delA = await fetch(`${baseUrl}/api/v1/auth/me/avatar`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${headAToken}` },
    });
    assert.equal(delA.status, 200);
    assert.equal(((await delA.json()) as { data: UserIdentityDto }).data.avatarObjectKey, null);

    // After deletion, fetching avatar returns 404
    const afterDel = await fetch(`${baseUrl}/api/v1/media/users/${headAUserId}/avatar`, {
      headers: { Authorization: `Bearer ${headAToken}` },
    });
    assert.equal(afterDel.status, 404);

    // Verify headBUserId has no cross-access bypass
    const missingB = await fetch(`${baseUrl}/api/v1/media/users/${headBUserId}/avatar`, {
      headers: { Authorization: `Bearer ${headAToken}` },
    });
    assert.equal(missingB.status, 403);
  });

  it('serves Command Centre, School Profile, and Super Admin school edit/logo endpoints with RBAC', async () => {
    // Non-admin cannot access command-centre or school profile
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/schools/command-centre`, {
          headers: { Authorization: `Bearer ${headAToken}` },
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/schools/${schoolAId}/profile`, {
          headers: { Authorization: `Bearer ${headAToken}` },
        })
      ).status,
      403,
    );

    // Super Admin gets Command Centre summary
    const ccRes = await fetch(`${baseUrl}/api/v1/schools/command-centre`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(ccRes.status, 200);
    const cc = ((await ccRes.json()) as { data: CommandCentreSummaryDto }).data;
    assert.equal(cc.totals.totalSchools, 2);
    assert.equal(cc.totals.pendingSchools, 2);
    assert.equal(cc.totals.totalTeachersAndStaff, 2);
    assert.equal(cc.schools.length, 2);
    assert.ok(cc.notifications.length >= 2);

    // Super Admin gets School Profile directly
    const profRes = await fetch(`${baseUrl}/api/v1/schools/${schoolAId}/profile`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(profRes.status, 200);
    const prof = ((await profRes.json()) as { data: SchoolProfileDto }).data;
    assert.equal(prof.school.code, 'HRA-01');
    assert.equal(prof.school.proprietorName, 'Ama Owusu');
    assert.equal(prof.stats.teachersCount, 0);
    assert.equal(prof.stats.staffCount, 1);
    assert.equal(prof.stats.totalMembers, 1);

    // Unknown school UUID -> 404
    const notFound = await fetch(`${baseUrl}/api/v1/schools/${crypto.randomUUID()}/profile`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(notFound.status, 404);

    // School Admin cannot edit platform school record or logo -> 403
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/schools/${schoolAId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${headAToken}` },
          body: JSON.stringify({
            name: 'Hack Attempt',
            region: 'Greater Accra',
            contactEmail: 'hack@hra.edu.gh',
          }),
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/schools/${schoolAId}/logo`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${headAToken}` },
          body: JSON.stringify({ logoDataUrl: VALID_WEBP_DATA_URL }),
        })
      ).status,
      403,
    );

    // Super Admin updates school details and replaces logo
    const patchRes = await fetch(`${baseUrl}/api/v1/schools/${schoolAId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'Heritage Ridge International',
        code: 'HRA-01',
        region: 'Greater Accra',
        contactEmail: 'office@hri.edu.gh',
        proprietorName: 'Dr. Ama Owusu',
        proprietorPhone: '+233 24 999 0000',
        proprietorEmail: 'dr.ama@personal.gh',
      }),
    });
    assert.equal(patchRes.status, 200);
    const patched = ((await patchRes.json()) as { data: SchoolRecordDto }).data;
    assert.equal(patched.name, 'Heritage Ridge International');
    assert.equal(patched.proprietorName, 'Dr. Ama Owusu');

    const replaceLogo = await fetch(`${baseUrl}/api/v1/schools/${schoolAId}/logo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ logoDataUrl: VALID_WEBP_DATA_URL }),
    });
    assert.equal(replaceLogo.status, 200);
    assert.ok(((await replaceLogo.json()) as { data: SchoolRecordDto }).data.logoObjectKey?.endsWith('.webp'));

    const delLogo = await fetch(`${baseUrl}/api/v1/schools/${schoolAId}/logo`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(delLogo.status, 200);
    assert.equal(((await delLogo.json()) as { data: SchoolRecordDto }).data.logoObjectKey, null);
  });
});
