import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DOMAIN_MODULES, PORTALS, ROLES } from '../src/shared/constants.ts';
import {
  isValidEmail,
  isValidSchoolCode,
  isValidUuid,
  validateSchoolDraft,
} from '../src/shared/validation.ts';
import { isValidMysqlUrl, parseAllowedCorsOrigin } from '../src/server/config/env.ts';
import { resolveTenantContext } from '../src/server/middleware/tenantContext.ts';
import type { RequestWithAuth } from '../src/server/middleware/requireAuth.ts';
import { canAccessPortal, hasRoleInMembership } from '../src/server/modules/rbac/index.ts';
import { buildTenantPhotoKey } from '../src/server/modules/storage/index.ts';
import type { Response } from 'express';

const SCHOOL_A = '11111111-1111-4111-8111-111111111111';
const SCHOOL_B = '22222222-2222-4222-8222-222222222222';

describe('Product scope guard', () => {
  it('contains no attendance references in portals, roles, or module registry', () => {
    const serialized = JSON.stringify({ PORTALS, ROLES, DOMAIN_MODULES }).toLowerCase();
    assert.equal(serialized.includes('attendance'), false);
  });

  it('preserves examination and report card modules in scope', () => {
    const ids = DOMAIN_MODULES.map((m) => m.id);
    assert.equal(ids.includes('exams-results'), true);
    assert.equal(ids.includes('report-cards'), true);
  });
});

describe('Server environment validators', () => {
  it('accepts valid MySQL URLs and rejects invalid schemes', () => {
    assert.equal(isValidMysqlUrl('mysql://root:secret@localhost:3306/eduvo_dev'), true);
    assert.equal(isValidMysqlUrl('mysql://eduvo:pass@127.0.0.1:3306/db'), true);
    assert.equal(isValidMysqlUrl('postgresql://user:pass@localhost:5432/db'), false);
    assert.equal(isValidMysqlUrl('not-a-url'), false);
    assert.equal(isValidMysqlUrl(null), false);
  });

  it('rejects wildcard CORS origins and accepts explicit HTTP/HTTPS origins', () => {
    assert.equal(parseAllowedCorsOrigin('*'), null);
    assert.equal(parseAllowedCorsOrigin('https://eduvo.example.com/some/path'), 'https://eduvo.example.com');
    assert.equal(parseAllowedCorsOrigin('http://localhost:3000'), 'http://localhost:3000');
    assert.equal(parseAllowedCorsOrigin('ftp://invalid.local'), null);
  });
});

describe('Shared input validation', () => {
  it('validates UUIDs, emails, and school codes safely', () => {
    assert.equal(isValidUuid(SCHOOL_A), true);
    assert.equal(isValidUuid('not-a-uuid'), false);
    assert.equal(isValidEmail('admin@school.edu.gh'), true);
    assert.equal(isValidEmail('invalid-email'), false);
    assert.equal(isValidSchoolCode('ACC-001'), true);
    assert.equal(isValidSchoolCode('a'), false);
  });

  it('rejects incomplete school onboarding drafts and returns field errors', () => {
    const result = validateSchoolDraft({
      name: 'A',
      code: '!',
      region: '',
      contactEmail: 'wrong',
    });
    assert.equal(result.ok, false);
    assert.ok(result.errors.name);
    assert.ok(result.errors.code);
    assert.ok(result.errors.region);
    assert.ok(result.errors.contactEmail);
  });

  it('normalizes valid school onboarding drafts', () => {
    const result = validateSchoolDraft({
      name: '  Example Basic School  ',
      code: 'ebs-01',
      region: 'Greater Accra',
      contactEmail: 'ADMIN@EXAMPLE.EDU.GH',
    });
    assert.equal(result.ok, true);
    assert.deepEqual(result.value, {
      name: 'Example Basic School',
      code: 'EBS-01',
      region: 'Greater Accra',
      contactEmail: 'admin@example.edu.gh',
    });
  });
});

describe('Tenant isolation guard', () => {
  function runGuard(req: Partial<RequestWithAuth> & { headers?: Record<string, string> }) {
    let capturedError: unknown = null;
    const mockReq = {
      header: (name: string) => (req.headers ?? {})[name.toLowerCase()],
      query: req.query ?? {},
      auth: req.auth,
    } as RequestWithAuth;

    resolveTenantContext(mockReq, {} as Response, (err?: unknown) => {
      capturedError = err ?? null;
    });

    return { req: mockReq, error: capturedError as { statusCode?: number; code?: string } | null };
  }

  it('fails closed when no active school membership exists', () => {
    const { error } = runGuard({ auth: undefined });
    assert.equal(error?.statusCode, 403);
    assert.equal(error?.code, 'TENANT_MEMBERSHIP_REQUIRED');
  });

  function makeMockAuth(
    schoolId: string,
    roleKeys: Array<'headteacher' | 'teacher' | 'parent_guardian'>,
  ) {
    const activeMembership = {
      id: 'mem-1',
      userId: 'user-1',
      schoolId,
      scope: 'school' as const,
      roleKeys,
      status: 'active' as const,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    };
    return {
      userId: 'user-1',
      email: 'staff@example.edu.gh',
      fullName: 'Staff Member',
      sessionId: 'sess-1',
      rawToken: 'tok-test',
      memberships: [activeMembership],
      activeMembership,
      permissions: [],
      resolved: {
        sessionId: 'sess-1',
        tokenHash: 'mock-token-hash',
        user: {
          id: 'user-1',
          email: 'staff@example.edu.gh',
          fullName: 'Staff Member',
          isPlatformActive: true,
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
        },
        activeMembership,
        memberships: [activeMembership],
        permissions: [],
        expiresAt: '2099-01-01T00:00:00Z',
      },
    };
  }

  it('rejects browser header attempting to override school_id', () => {
    const { error } = runGuard({
      headers: { 'x-school-id': SCHOOL_B },
      auth: makeMockAuth(SCHOOL_A, ['headteacher']),
    });

    assert.equal(error?.statusCode, 403);
    assert.equal(error?.code, 'TENANT_MISMATCH');
  });

  it('rejects browser query parameter attempting to override school_id', () => {
    const { error } = runGuard({
      query: { school_id: SCHOOL_B },
      auth: makeMockAuth(SCHOOL_A, ['teacher']),
    });

    assert.equal(error?.statusCode, 403);
    assert.equal(error?.code, 'TENANT_MISMATCH');
  });

  it('sets server-derived tenantContext when membership matches', () => {
    const { req, error } = runGuard({
      headers: { 'x-school-id': SCHOOL_A },
      auth: makeMockAuth(SCHOOL_A, ['teacher', 'parent_guardian']),
    });

    assert.equal(error, null);
    assert.equal(req.tenantContext?.schoolId, SCHOOL_A);
    assert.deepEqual(req.tenantContext?.roles, ['teacher', 'parent_guardian']);
  });
});

describe('RBAC and storage key helpers', () => {
  it('supports multi-role active memberships and rejects revoked memberships', () => {
    const active = {
      id: 'mem-1',
      userId: 'u-1',
      schoolId: SCHOOL_A,
      scope: 'school' as const,
      roleKeys: ['teacher' as const, 'parent_guardian' as const],
      status: 'active' as const,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    };
    const revoked = { ...active, status: 'revoked' as const };

    assert.equal(hasRoleInMembership(active, 'teacher'), true);
    assert.equal(hasRoleInMembership(active, 'parent_guardian'), true);
    assert.equal(hasRoleInMembership(active, 'accountant'), false);
    assert.equal(canAccessPortal(revoked, ['teacher']), false);
  });

  it('builds tenant-isolated photo object keys', () => {
    assert.equal(
      buildTenantPhotoKey(SCHOOL_A, 'student', 'stu-42', 'jpg'),
      `schools/${SCHOOL_A}/students/stu-42.jpg`,
    );
  });
});
