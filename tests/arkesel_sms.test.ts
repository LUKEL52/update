import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { createApiApp } from '../src/server/app.ts';
import type { ServerEnvConfig } from '../src/server/config/env.ts';
import type { AuditEventInput } from '../src/server/modules/audit/index.ts';
import type { AuditRepository } from '../src/server/modules/audit/repository.ts';
import type {
  AuthRepository,
  StoredSessionRecord,
  StoredUserRecord,
} from '../src/server/modules/auth/repository.ts';
import type { SchoolRepository } from '../src/server/modules/schools/repository.ts';
import {
  ARKESEL_SEND_URL,
  ARKESEL_TEMPLATE_SEND_URL,
  ArkeselSmsProviderAdapter,
  computeArkeselWebhookSignature,
  mapArkeselDeliveryStatus,
} from '../src/server/modules/sms/arkesel.ts';
import {
  canTransitionSmsStatus,
  sanitizeSmsProviderMetadata,
} from '../src/server/modules/sms/provider.ts';
import {
  computeMonthlySmsBilling,
  type SmsRepository,
} from '../src/server/modules/sms/repository.ts';
import { InMemoryPhotoStorageAdapter } from '../src/server/modules/storage/localAdapter.ts';
import { roundMoney } from '../src/shared/domainValidation.ts';
import type {
  SmsDispatchLogDto,
  SmsTransactionDto,
  SmsWalletDto,
} from '../src/shared/phase6Types.ts';
import {
  normalizeGhanaPhone,
  renderSmsTemplate,
  SMS_TEMPLATES,
  validateGhanaPhoneList,
  validateSmsDispatch,
} from '../src/shared/phase6Validation.ts';
import type {
  AuditLogDto,
  MembershipStatus,
  RoleKey,
  SchoolMembershipDto,
  SchoolMembershipWithUserDto,
  SchoolRecordDto,
  UserIdentityDto,
} from '../src/shared/types.ts';

const TEST_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const WEBHOOK_SECRET = 'arkesel_test_webhook_secret_123456789';
const API_KEY = 'arkesel_secret_api_key_do_not_leak';

describe('Arkesel SMS Validation & Templates', () => {
  it('normalizes valid Ghanaian phone numbers and rejects invalid ones', () => {
    assert.equal(normalizeGhanaPhone('0241234567'), '233241234567');
    assert.equal(normalizeGhanaPhone('+233 50 123 4567'), '233501234567');
    assert.equal(normalizeGhanaPhone('233-27-123-4567'), '233271234567');
    assert.equal(normalizeGhanaPhone('059 999 0001'), '233599990001');
    assert.equal(normalizeGhanaPhone('0121234567'), null);
    assert.equal(normalizeGhanaPhone('02412345'), null);
    assert.equal(normalizeGhanaPhone('+447700900077'), null);
    assert.equal(normalizeGhanaPhone('not-a-phone'), null);
  });

  it('deduplicates phone lists and reports invalid entries', () => {
    const res = validateGhanaPhoneList('0241234567, +233241234567\n0509876543; 0190000000');
    assert.deepEqual(res.valid, ['233241234567', '233509876543']);
    assert.deepEqual(res.invalid, ['0190000000']);
  });

  it('renders Arkesel-compatible %placeholder% SMS templates', () => {
    const tpl = SMS_TEMPLATES.find((t) => t.key === 'fee_reminder');
    assert.ok(tpl);
    const rendered = renderSmsTemplate(tpl.body, {
      school_name: 'Ridge Basic',
      term: 'Term 2',
      amount_ghs: '450.00',
      student_name: 'Ama Mensah',
    });
    assert.equal(
      rendered,
      'Ridge Basic: Reminder that Term 2 fees of GHS 450.00 remain due for Ama Mensah. Thank you.',
    );
  });

  it('overrides recipientCount from validated Ghanaian phone numbers and rejects bad lists', () => {
    const ok = validateSmsDispatch({
      audience: 'parents',
      recipientCount: 99,
      recipients: ['0241234567', '+233501234567'],
      message: 'School resumes Monday.',
    });
    assert.equal(ok.ok, true);
    assert.equal(ok.value?.recipientCount, 2);
    assert.deepEqual(ok.value?.recipients, ['233241234567', '233501234567']);

    const bad = validateSmsDispatch({
      audience: 'parents',
      recipients: '0241234567, 12345',
      message: 'School resumes Monday.',
    });
    assert.equal(bad.ok, false);
    assert.ok(bad.errors.recipients);
  });
});

describe('Arkesel SMS Provider Adapter', () => {
  it('sends standard/bulk SMS via official v2 endpoint and marks accepted_by_provider (never delivered)', async () => {
    let capturedUrl = '';
    let capturedHeaders: Record<string, string> = {};
    let capturedBody: Record<string, unknown> = {};

    const adapter = new ArkeselSmsProviderAdapter({
      apiKey: API_KEY,
      senderId: 'EDUVO',
      webhookSecret: WEBHOOK_SECRET,
      appUrl: 'https://app.eduvo.edu.gh',
      senderIdApproved: false,
      fetchImpl: (async (url, init) => {
        capturedUrl = String(url);
        capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
        capturedBody = JSON.parse(String(init?.body ?? '{}'));
        return new Response(
          JSON.stringify({
            status: 'success',
            data: [{ recipient: '233241234567', id: 'ark-msg-001' }],
            credits_used: 1,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }) as typeof fetch,
    });

    const result = await adapter.dispatch({
      dispatchId: 'd-1',
      schoolId: 's-1',
      audience: 'parents',
      recipientCount: 1,
      recipients: ['233241234567'],
      segments: 1,
      message: 'Hello from EDUVO',
      senderId: 'EDUVO',
      sandbox: true,
      timeoutMs: 5000,
    });

    assert.equal(capturedUrl, ARKESEL_SEND_URL);
    assert.equal(capturedHeaders['api-key'], API_KEY);
    assert.equal(capturedBody.sender, 'EDUVO');
    assert.equal(capturedBody.sandbox, true);
    assert.equal(capturedBody.callback_url, 'https://app.eduvo.edu.gh/api/v1/sms/webhooks/arkesel');
    assert.equal(result.status, 'accepted_by_provider');
    assert.equal(result.providerMessageId, 'ark-msg-001');
    assert.equal(result.refundCredits, false);
    assert.ok(!result.providerNote.includes(API_KEY));
    assert.ok(!JSON.stringify(result.metadata).includes(API_KEY));
  });

  it('blocks non-sandbox live dispatch when sender ID is awaiting approval without calling fetch', async () => {
    let fetchCalled = false;
    const adapter = new ArkeselSmsProviderAdapter({
      apiKey: API_KEY,
      senderId: 'EDUVO',
      senderIdApproved: false,
      fetchImpl: (async () => {
        fetchCalled = true;
        return new Response(JSON.stringify({ status: 'success', data: [{ id: 'nope' }] }), {
          status: 200,
        });
      }) as typeof fetch,
    });

    const result = await adapter.dispatch({
      dispatchId: 'd-blocked',
      schoolId: 's-1',
      audience: 'parents',
      recipientCount: 1,
      recipients: ['233241234567'],
      segments: 1,
      message: 'Should be blocked',
      senderId: 'EDUVO',
      sandbox: false,
      timeoutMs: 5000,
    });

    assert.equal(fetchCalled, false);
    assert.equal(result.status, 'failed');
    assert.equal(result.providerErrorCode, 'sender_not_approved');
    assert.equal(result.providerMessageId, null);
    assert.equal(result.refundCredits, true);
    assert.match(result.providerNote, /awaits Arkesel approval/i);
  });

  it('uses template endpoint when templateRecipients are provided with approved sender ID', async () => {
    let capturedUrl = '';
    const adapter = new ArkeselSmsProviderAdapter({
      apiKey: API_KEY,
      senderId: 'EDUVO',
      appUrl: 'http://localhost:3000',
      senderIdApproved: true,
      fetchImpl: (async (url, init) => {
        capturedUrl = String(url);
        const body = JSON.parse(String(init?.body ?? '{}'));
        assert.equal(body.callback_url, undefined);
        return new Response(
          JSON.stringify({ status: 'success', data: [{ recipient: '233241234567', id: 'tpl-1' }] }),
          { status: 200 },
        );
      }) as typeof fetch,
    });

    const result = await adapter.dispatch({
      dispatchId: 'd-2',
      schoolId: 's-1',
      audience: 'parents',
      recipientCount: 1,
      templateRecipients: [{ phone_number: '233241234567', name: 'Ama' }],
      segments: 1,
      message: 'Hi %name%',
      senderId: 'EDUVO',
      timeoutMs: 5000,
    });

    assert.equal(capturedUrl, ARKESEL_TEMPLATE_SEND_URL);
    assert.equal(result.status, 'accepted_by_provider');
  });

  it('handles unconfigured key, missing recipients, 401, 429, 400, and timeout safely', async () => {
    const noKey = new ArkeselSmsProviderAdapter({ apiKey: '' });
    const noKeyRes = await noKey.dispatch({
      dispatchId: 'd-nk',
      schoolId: 's-1',
      audience: 'parents',
      recipientCount: 1,
      recipients: ['233241234567'],
      segments: 1,
      message: 'Test',
      senderId: 'EDUVO',
      timeoutMs: 5000,
    });
    assert.equal(noKeyRes.status, 'queued_no_gateway');
    assert.equal(noKeyRes.refundCredits, false);

    const noRecip = new ArkeselSmsProviderAdapter({ apiKey: API_KEY });
    const noRecipRes = await noRecip.dispatch({
      dispatchId: 'd-nr',
      schoolId: 's-1',
      audience: 'parents',
      recipientCount: 5,
      segments: 1,
      message: 'Batch count only',
      senderId: 'EDUVO',
      timeoutMs: 5000,
    });
    assert.equal(noRecipRes.status, 'queued');
    assert.equal(noRecipRes.refundCredits, false);

    const authErr = new ArkeselSmsProviderAdapter({
      apiKey: API_KEY,
      senderIdApproved: true,
      fetchImpl: (async () =>
        new Response(JSON.stringify({ message: 'Invalid API key' }), { status: 401 })) as typeof fetch,
    });
    const authRes = await authErr.dispatch({
      dispatchId: 'd-401',
      schoolId: 's-1',
      audience: 'parents',
      recipientCount: 1,
      recipients: ['233241234567'],
      segments: 1,
      message: 'Test',
      senderId: 'EDUVO',
      timeoutMs: 5000,
    });
    assert.equal(authRes.status, 'failed');
    assert.equal(authRes.providerErrorCode, 'invalid_credentials');
    assert.equal(authRes.refundCredits, true);

    const rateErr = new ArkeselSmsProviderAdapter({
      apiKey: API_KEY,
      senderIdApproved: true,
      fetchImpl: (async () => new Response('{}', { status: 429 })) as typeof fetch,
    });
    const rateRes = await rateErr.dispatch({
      dispatchId: 'd-429',
      schoolId: 's-1',
      audience: 'parents',
      recipientCount: 1,
      recipients: ['233241234567'],
      segments: 1,
      message: 'Test',
      senderId: 'EDUVO',
      timeoutMs: 5000,
    });
    assert.equal(rateRes.status, 'failed');
    assert.equal(rateRes.providerErrorCode, 'rate_limited');
    assert.equal(rateRes.refundCredits, true);

    const senderRejected = new ArkeselSmsProviderAdapter({
      apiKey: API_KEY,
      senderIdApproved: true,
      fetchImpl: (async () =>
        new Response(JSON.stringify({ message: 'Sender ID not approved' }), {
          status: 400,
        })) as typeof fetch,
    });
    const rejRes = await senderRejected.dispatch({
      dispatchId: 'd-400',
      schoolId: 's-1',
      audience: 'parents',
      recipientCount: 1,
      recipients: ['233241234567'],
      segments: 1,
      message: 'Test',
      senderId: 'EDUVO',
      timeoutMs: 5000,
    });
    assert.equal(rejRes.status, 'failed');
    assert.equal(rejRes.refundCredits, true);
    assert.match(rejRes.providerNote, /Sender ID not approved/i);

    const timeoutErr = new ArkeselSmsProviderAdapter({
      apiKey: API_KEY,
      senderIdApproved: true,
      fetchImpl: (async () => {
        const err = new Error('The operation was aborted.');
        err.name = 'AbortError';
        throw err;
      }) as typeof fetch,
    });
    const timeoutRes = await timeoutErr.dispatch({
      dispatchId: 'd-to',
      schoolId: 's-1',
      audience: 'parents',
      recipientCount: 1,
      recipients: ['233241234567'],
      segments: 1,
      message: 'Test',
      senderId: 'EDUVO',
      timeoutMs: 1000,
    });
    assert.equal(timeoutRes.status, 'unknown_pending');
    assert.equal(timeoutRes.providerErrorCode, 'timeout');
    assert.equal(timeoutRes.refundCredits, false);
  });

  it('verifies canonical Arkesel HMAC-SHA256 webhooks with replay window and maps statuses', () => {
    const adapter = new ArkeselSmsProviderAdapter({
      apiKey: API_KEY,
      webhookSecret: WEBHOOK_SECRET,
    });

    const payload = { status: 'DELIVERED', sms_id: 'ark-msg-999' };
    const nowTs = String(Math.floor(Date.now() / 1000));
    const sig = computeArkeselWebhookSignature(WEBHOOK_SECRET, nowTs, payload);

    assert.equal(
      adapter.verifyWebhook(
        {
          'x-arkesel-webhook-timestamp': nowTs,
          'x-arkesel-webhook-signature': sig,
        },
        Buffer.from(JSON.stringify(payload)),
      ).ok,
      true,
    );

    const staleTs = String(Math.floor(Date.now() / 1000) - 600);
    const staleSig = computeArkeselWebhookSignature(WEBHOOK_SECRET, staleTs, payload);
    assert.equal(
      adapter.verifyWebhook(
        {
          'x-arkesel-webhook-timestamp': staleTs,
          'x-arkesel-webhook-signature': staleSig,
        },
        Buffer.from(JSON.stringify(payload)),
      ).ok,
      false,
    );

    assert.equal(
      adapter.verifyWebhook(
        {
          'x-arkesel-webhook-timestamp': nowTs,
          'x-arkesel-webhook-signature': sig,
        },
        Buffer.from(JSON.stringify({ status: 'FAILED', sms_id: 'ark-msg-999' })),
      ).ok,
      false,
    );

    const noSecret = new ArkeselSmsProviderAdapter({ apiKey: API_KEY, webhookSecret: '' });
    assert.equal(
      noSecret.verifyWebhook(
        { 'x-arkesel-webhook-timestamp': nowTs, 'x-arkesel-webhook-signature': sig },
        Buffer.from(JSON.stringify(payload)),
      ).ok,
      false,
    );

    assert.equal(mapArkeselDeliveryStatus('DELIVERED'), 'delivered');
    assert.equal(mapArkeselDeliveryStatus('SUBMITTED'), 'sent');
    assert.equal(mapArkeselDeliveryStatus('QUEUED'), 'accepted_by_provider');
    assert.equal(mapArkeselDeliveryStatus('NOT_DELIVERED'), 'failed');
    assert.equal(mapArkeselDeliveryStatus('EXPIRED'), 'failed');
    assert.equal(mapArkeselDeliveryStatus('PROHIBITED'), 'failed');
  });
});

describe('Monthly SMS Billing Computation', () => {
  it('computes net credits, GHS usage cost, refunds, and top-ups per month accurately', () => {
    const txs: SmsTransactionDto[] = [
      {
        id: 't1',
        schoolId: 's1',
        walletId: 'w1',
        type: 'top_up',
        credits: 100,
        amountGhs: 5,
        reference: 'REF-1',
        notes: null,
        recordedByUserId: 'u1',
        createdAt: '2026-11-10T10:00:00.000Z',
      },
      {
        id: 't2',
        schoolId: 's1',
        walletId: 'w1',
        type: 'usage_debit',
        credits: -10,
        amountGhs: 0.5,
        reference: null,
        notes: null,
        recordedByUserId: 'u1',
        createdAt: '2026-11-11T10:00:00.000Z',
      },
      {
        id: 't3',
        schoolId: 's1',
        walletId: 'w1',
        type: 'refund',
        credits: 4,
        amountGhs: 0.2,
        reference: 'REJECTED',
        notes: null,
        recordedByUserId: 'u1',
        createdAt: '2026-11-11T10:00:05.000Z',
      },
    ];
    const logs: SmsDispatchLogDto[] = [
      {
        id: 'l1',
        schoolId: 's1',
        walletId: 'w1',
        audience: 'parents',
        recipientCount: 6,
        segments: 1,
        creditsUsed: 6,
        unitCostGhs: 0.05,
        totalCostGhs: 0.3,
        messagePreview: 'Hello',
        senderId: 'EDUVO',
        status: 'delivered',
        providerName: 'arkesel',
        providerNote: null,
        createdByUserId: 'u1',
        createdAt: '2026-11-11T10:00:00.000Z',
      },
      {
        id: 'l2',
        schoolId: 's1',
        walletId: 'w1',
        audience: 'parents',
        recipientCount: 4,
        segments: 1,
        creditsUsed: 4,
        unitCostGhs: 0.05,
        totalCostGhs: 0.2,
        messagePreview: 'Fail',
        senderId: 'EDUVO',
        status: 'failed',
        providerName: 'arkesel',
        providerNote: null,
        createdByUserId: 'u1',
        createdAt: '2026-11-11T10:00:02.000Z',
      },
    ];

    const records = computeMonthlySmsBilling('s1', txs, logs, { schoolName: 'Demo School' });
    assert.equal(records.length, 1);
    assert.equal(records[0].month, '2026-11');
    assert.equal(records[0].topUpCredits, 100);
    assert.equal(records[0].topUpAmountGhs, 5);
    assert.equal(records[0].creditsDebited, 10);
    assert.equal(records[0].creditsRefunded, 4);
    assert.equal(records[0].netCreditsUsed, 6);
    assert.equal(records[0].totalCostGhs, 0.3);
    assert.equal(records[0].deliveredCount, 1);
    assert.equal(records[0].failedCount, 1);
  });
});

describe('Arkesel SMS End-to-End HTTP Routes', () => {
  let server: http.Server;
  let baseUrl = '';
  let superToken = '';
  let schoolAdminToken = '';
  let schoolId = '';

  const users = new Map<string, StoredUserRecord>();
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
  const schools = new Map<string, SchoolRecordDto>();
  const wallets = new Map<string, SmsWalletDto>();
  const txs = new Map<string, SmsTransactionDto>();
  const logs = new Map<string, SmsDispatchLogDto>();
  const audits: AuditLogDto[] = [];

  const toUserDto = (u: StoredUserRecord): UserIdentityDto => ({
    id: u.id,
    email: u.email,
    fullName: u.fullName,
    avatarObjectKey: u.avatarObjectKey ?? null,
    avatarUrl: u.avatarUrl ?? null,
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
      schoolLogoUrl: school?.logoUrl ?? null,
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

  async function req(
    method: string,
    path: string,
    opts: { token?: string; body?: unknown; headers?: Record<string, string> } = {},
  ) {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        Accept: 'application/json',
        ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
        ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(opts.headers ?? {}),
      },
      ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
    });
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : null };
  }

  before(async () => {
    const storage = new InMemoryPhotoStorageAdapter();
    const authRepo: AuthRepository = {
      async countPlatformSuperAdmins() {
        let count = 0;
        for (const m of memberships.values()) {
          if (m.scope === 'platform' && m.status === 'active' && m.roleKeys.includes('platform_super_admin')) {
            count++;
          }
        }
        return count;
      },
      async createPlatformSuperAdmin(input) {
        const now = new Date().toISOString();
        const userId = crypto.randomUUID();
        const u: StoredUserRecord = {
          id: userId,
          email: input.email.toLowerCase(),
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
        for (const u of users.values()) {
          if (u.email === email.toLowerCase()) return u;
        }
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
        const rec: StoredSessionRecord = {
          id: crypto.randomUUID(),
          userId: input.userId,
          tokenHash: input.tokenHash,
          activeMembershipId: input.activeMembershipId,
          expiresAt: input.expiresAt.toISOString(),
          revokedAt: null,
        };
        sessions.set(rec.id, rec);
        return rec;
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
      async findSchoolById(id) {
        return schools.get(id) ?? null;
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
          status: 'active',
          createdAt: now,
          updatedAt: now,
        };
        schools.set(id, s);
        return s;
      },
      async updateSchoolStatus(id, status) {
        const s = schools.get(id)!;
        const updated = { ...s, status, updatedAt: new Date().toISOString() };
        schools.set(id, updated);
        return updated;
      },
      async updateSchoolDetails(id, input) {
        const s = schools.get(id)!;
        const updated: SchoolRecordDto = { ...s, ...input, updatedAt: new Date().toISOString() };
        schools.set(id, updated);
        return updated;
      },
      async updateSchoolLogo(id, logoObjectKey) {
        const s = schools.get(id)!;
        const updated: SchoolRecordDto = {
          ...s,
          logoObjectKey,
          logoUrl: logoObjectKey ? `/api/v1/media/schools/${id}/logo` : null,
          updatedAt: new Date().toISOString(),
        };
        schools.set(id, updated);
        return updated;
      },
      async updateSchoolSettings(id, input) {
        const s = schools.get(id)!;
        const updated = { ...s, ...input, updatedAt: new Date().toISOString() };
        schools.set(id, updated);
        return updated;
      },
      async getCommandCentreSummary() {
        throw new Error('not needed');
      },
      async getSchoolProfile() {
        return null;
      },
      async listSchoolMemberships(sid) {
        return Array.from(memberships.values())
          .filter((m) => m.scope === 'school' && m.schoolId === sid)
          .map((m) => toMembershipWithUserDto(m.id));
      },
      async findSchoolMembershipById(sid, mid) {
        const m = memberships.get(mid);
        return m && m.scope === 'school' && m.schoolId === sid ? toMembershipWithUserDto(m.id) : null;
      },
      async createOrAttachSchoolMembership(input) {
        let user = Array.from(users.values()).find((u) => u.email === input.email.toLowerCase());
        const now = new Date().toISOString();
        if (!user) {
          user = {
            id: crypto.randomUUID(),
            email: input.email.toLowerCase(),
            fullName: input.fullName,
            passwordHash: input.passwordHash,
            isPlatformActive: true,
            createdAt: now,
            updatedAt: now,
          };
          users.set(user.id, user);
        }
        const mid = crypto.randomUUID();
        memberships.set(mid, {
          id: mid,
          userId: user.id,
          schoolId: input.schoolId,
          scope: 'school',
          roleKeys: [...input.roleKeys],
          status: input.status,
          createdAt: now,
          updatedAt: now,
        });
        return toMembershipWithUserDto(mid);
      },
      async updateSchoolMembershipStatus(_sid, mid, status) {
        const m = memberships.get(mid)!;
        m.status = status;
        m.updatedAt = new Date().toISOString();
        return toMembershipWithUserDto(mid);
      },
    };

    const auditRepo: AuditRepository = {
      async append(ev: AuditEventInput) {
        const dto: AuditLogDto = {
          id: crypto.randomUUID(),
          schoolId: ev.schoolId ?? null,
          actorUserId: ev.actorUserId,
          actorEmail: users.get(ev.actorUserId)?.email ?? null,
          action: ev.action,
          resourceType: ev.resourceType,
          resourceId: ev.resourceId ?? null,
          metadata: (ev.metadata ?? null) as AuditLogDto['metadata'],
          requestId: ev.requestId ?? null,
          createdAt: new Date().toISOString(),
        };
        audits.unshift(dto);
        return dto;
      },
      async listPlatformLogs(limit = 50) {
        return audits.slice(0, limit);
      },
      async listSchoolLogs(sid, limit = 50) {
        return audits.filter((a) => a.schoolId === sid).slice(0, limit);
      },
    };

    const smsRepo: SmsRepository = {
      async listAllWallets() {
        return Array.from(wallets.values());
      },
      async getOrCreateWallet(sid) {
        const existing = wallets.get(sid);
        if (existing) return { ...existing };
        const school = schools.get(sid);
        const w: SmsWalletDto = {
          id: crypto.randomUUID(),
          schoolId: sid,
          schoolName: school?.name,
          schoolCode: school?.code,
          senderId: 'EDUVO',
          creditBalance: 0,
          unitCostGhs: 0.05,
          updatedAt: new Date().toISOString(),
        };
        wallets.set(sid, w);
        return { ...w };
      },
      async topUpWallet(input) {
        const w = await smsRepo.getOrCreateWallet(input.schoolId);
        const updated = {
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
        txs.set(tx.id, tx);
        return { wallet: { ...updated }, transaction: tx };
      },
      async listTransactions(sid) {
        return Array.from(txs.values()).filter((t) => t.schoolId === sid);
      },
      async listDispatchLogs(sid) {
        return Array.from(logs.values()).filter((l) => l.schoolId === sid);
      },
      async getMonthlyBillingRecords(sid) {
        const s = schools.get(sid);
        return computeMonthlySmsBilling(
          sid,
          Array.from(txs.values()).filter((t) => t.schoolId === sid),
          Array.from(logs.values()).filter((l) => l.schoolId === sid),
          s ? { schoolName: s.name, schoolCode: s.code } : undefined,
        );
      },
      async listPlatformMonthlyBillingRecords() {
        const out = [];
        for (const s of schools.values()) {
          out.push(
            ...computeMonthlySmsBilling(
              s.id,
              Array.from(txs.values()).filter((t) => t.schoolId === s.id),
              Array.from(logs.values()).filter((l) => l.schoolId === s.id),
              { schoolName: s.name, schoolCode: s.code },
            ),
          );
        }
        return out;
      },
      async reserveDispatch(sid, input) {
        if (input.idempotencyKey) {
          const dup = Array.from(logs.values()).find(
            (l) => l.schoolId === sid && l.idempotencyKey === input.idempotencyKey,
          );
          if (dup) {
            return { wallet: await smsRepo.getOrCreateWallet(sid), log: { ...dup }, deduplicated: true };
          }
        }
        const w = await smsRepo.getOrCreateWallet(sid);
        const creditsNeeded = input.recipientCount * input.segments;
        if (w.creditBalance < creditsNeeded) throw new Error('INSUFFICIENT_SMS_CREDITS');
        const updatedWallet = { ...w, creditBalance: w.creditBalance - creditsNeeded };
        wallets.set(sid, updatedWallet);
        const totalCostGhs = roundMoney(creditsNeeded * w.unitCostGhs);
        const now = new Date().toISOString();
        const tx: SmsTransactionDto = {
          id: crypto.randomUUID(),
          schoolId: sid,
          walletId: w.id,
          type: 'usage_debit',
          credits: -creditsNeeded,
          amountGhs: totalCostGhs,
          reference: null,
          idempotencyKey: input.idempotencyKey ?? null,
          notes: 'SMS batch debit',
          recordedByUserId: input.createdByUserId,
          createdAt: now,
        };
        txs.set(tx.id, tx);
        const log: SmsDispatchLogDto = {
          id: crypto.randomUUID(),
          schoolId: sid,
          walletId: w.id,
          idempotencyKey: input.idempotencyKey ?? null,
          audience: input.audience,
          recipientCount: input.recipientCount,
          segments: input.segments,
          creditsUsed: creditsNeeded,
          unitCostGhs: w.unitCostGhs,
          totalCostGhs,
          messagePreview: input.messagePreview,
          senderId: w.senderId,
          status: 'queued',
          providerName: input.providerName,
          providerNote: 'Queued',
          createdByUserId: input.createdByUserId,
          createdAt: now,
          updatedAt: now,
        };
        logs.set(log.id, log);
        return { wallet: updatedWallet, log, deduplicated: false };
      },
      async finalizeDispatch(sid, input) {
        const log = logs.get(input.dispatchId)!;
        const updated: SmsDispatchLogDto = {
          ...log,
          status: input.status,
          providerName: input.providerName,
          providerMessageId: input.providerMessageId ?? null,
          providerErrorCode: input.providerErrorCode ?? null,
          providerNote: input.providerNote,
          providerMetadata: sanitizeSmsProviderMetadata(input.metadata ?? null),
        };
        logs.set(log.id, updated);
        const w = await smsRepo.getOrCreateWallet(sid);
        if (input.refundCredits && input.status === 'failed') {
          const refunded = { ...w, creditBalance: w.creditBalance + log.creditsUsed };
          wallets.set(sid, refunded);
          return { wallet: refunded, log: updated };
        }
        return { wallet: w, log: updated };
      },
      async reconcileWebhookStatus(input) {
        const existing = Array.from(logs.values()).find(
          (l) => l.providerName === input.providerName && l.providerMessageId === input.providerMessageId,
        );
        if (!existing) return null;
        if (input.eventId && existing.providerMetadata?.lastWebhookEventId === input.eventId) {
          return { ...existing };
        }
        if (!canTransitionSmsStatus(existing.status, input.status)) {
          return { ...existing };
        }
        const updated: SmsDispatchLogDto = {
          ...existing,
          status: input.status,
          providerNote: input.providerNote ?? existing.providerNote,
          providerMetadata: sanitizeSmsProviderMetadata({
            ...(existing.providerMetadata ?? {}),
            ...(input.metadata ?? {}),
            ...(input.eventId ? { lastWebhookEventId: input.eventId } : {}),
          }),
          reconciledAt: new Date().toISOString(),
        };
        logs.set(existing.id, updated);
        return { ...updated };
      },
      async recordDispatch(sid, input) {
        const r = await smsRepo.reserveDispatch(sid, input);
        if (r.deduplicated) return r;
        return smsRepo.finalizeDispatch(sid, {
          dispatchId: r.log.id,
          status: input.status,
          providerName: input.providerName,
          providerNote: input.providerNote,
          refundCredits: input.status === 'failed',
          actorUserId: input.createdByUserId,
        });
      },
    };

    const arkesel = new ArkeselSmsProviderAdapter({
      apiKey: API_KEY,
      senderId: 'EDUVO',
      webhookSecret: WEBHOOK_SECRET,
      appUrl: 'https://app.eduvo.edu.gh',
      senderIdApproved: false,
      fetchImpl: (async () =>
        new Response(
          JSON.stringify({
            status: 'success',
            data: [{ recipient: '233241234567', id: 'ark-live-123' }],
            credits_used: 1,
          }),
          { status: 200 },
        )) as typeof fetch,
    });

    const env: ServerEnvConfig = {
      nodeEnv: 'test',
      port: 0,
      appUrl: 'https://app.eduvo.edu.gh',
      corsAllowedOrigin: null,
      databaseConfigured: true,
      databaseConnectionStatus: 'not_checked',
      authConfigured: true,
      storageProvider: 'local',
      storageLocalDir: './tmp-test',
      smsProvider: 'arkesel',
      smsConfigured: true,
      smsSenderId: 'EDUVO',
      smsWebhookSecret: WEBHOOK_SECRET,
      smsWebhookConfigured: true,
      smsTimeoutMs: 5000,
    };

    const app = createApiApp(env, {
      authRepo,
      schoolRepo,
      auditRepo,
      smsRepo,
      smsProvider: arkesel,
      storage,
    });
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    const boot = await req('POST', '/api/v1/auth/bootstrap-admin', {
      body: {
        fullName: 'Platform Owner',
        email: 'owner@eduvo.test',
        password: 'StrongPassword#2026',
      },
    });
    assert.equal(boot.status, 201);
    superToken = boot.json.token;

    const sch = await req('POST', '/api/v1/schools', {
      token: superToken,
      body: {
        name: 'Accra Model School',
        code: 'AMS01',
        region: 'Greater Accra',
        contactEmail: 'admin@ams.test',
        phone: '0241234567',
        address: '12 Independence Ave, Accra',
        logoDataUrl: TEST_PNG_DATA_URL,
        proprietorName: 'Kwame Mensah',
        proprietorPhone: '0241234567',
        proprietorEmail: 'prop@ams.test',
      },
    });
    assert.equal(sch.status, 201);
    schoolId = sch.json.data.id;

    const admin = await req('POST', `/api/v1/schools/${schoolId}/memberships`, {
      token: superToken,
      body: {
        fullName: 'Head Teacher',
        email: 'head@ams.test',
        temporaryPassword: 'StrongPassword#2026',
        roleKeys: ['headteacher'],
      },
    });
    assert.equal(admin.status, 201);

    const login = await req('POST', '/api/v1/auth/login', {
      body: { email: 'head@ams.test', password: 'StrongPassword#2026' },
    });
    assert.equal(login.status, 200);
    schoolAdminToken = login.json.token;

    const topup = await req('POST', '/api/v1/sms/top-up', {
      token: superToken,
      body: { schoolId, credits: 50, amountGhs: 2.5, senderId: 'EDUVO' },
    });
    assert.equal(topup.status, 201);
  });

  after(() => {
    server.close();
  });

  it('exposes SMS templates, honest Arkesel readiness status, and enforces platform billing RBAC', async () => {
    const tpls = await req('GET', '/api/v1/sms/templates', { token: schoolAdminToken });
    assert.equal(tpls.status, 200);
    assert.ok(tpls.json.data.length >= 4);

    const walletRes = await req('GET', '/api/v1/sms/my-wallet', { token: schoolAdminToken });
    assert.equal(walletRes.status, 200);
    assert.equal(walletRes.json.data.gatewayStatus.readiness, 'awaiting_sender_approval');
    assert.equal(walletRes.json.data.gatewayStatus.senderId, 'EDUVO');
    assert.equal(walletRes.json.data.gatewayStatus.senderIdApproved, false);

    const forbidden = await req('GET', '/api/v1/sms/monthly-billing/platform', {
      token: schoolAdminToken,
    });
    assert.equal(forbidden.status, 403);

    const allowed = await req('GET', '/api/v1/sms/monthly-billing/platform', {
      token: superToken,
    });
    assert.equal(allowed.status, 200);
    assert.equal(allowed.json.data.length, 1);
  });

  it('blocks live dispatch before sender approval, allows sandbox, deduplicates retries, and reconciles signed webhooks', async () => {
    const badPhone = await req('POST', '/api/v1/sms/dispatch', {
      token: schoolAdminToken,
      body: {
        audience: 'parents',
        recipients: ['0100000000'],
        message: 'Test message',
      },
    });
    assert.equal(badPhone.status, 400);

    // Non-sandbox live dispatch MUST be blocked with 403 while sender ID awaits approval
    const blockedLive = await req('POST', '/api/v1/sms/dispatch', {
      token: schoolAdminToken,
      body: {
        audience: 'parents',
        recipients: ['0241234567'],
        message: 'Live attempt while pending approval',
        sandbox: false,
        idempotencyKey: 'arkesel-live-blocked-0001',
      },
    });
    assert.equal(blockedLive.status, 403);
    assert.equal(blockedLive.json.error.code, 'SENDER_ID_PENDING_APPROVAL');

    // Wallet credits must remain untouched at 50
    const walletAfterBlock = await req('GET', '/api/v1/sms/my-wallet', { token: schoolAdminToken });
    assert.equal(walletAfterBlock.status, 200);
    assert.equal(walletAfterBlock.json.data.wallet.creditBalance, 50);

    // Sandbox dispatch remains available while EDUVO awaits approval
    const first = await req('POST', '/api/v1/sms/dispatch', {
      token: schoolAdminToken,
      body: {
        audience: 'parents',
        recipients: ['0241234567'],
        message: 'Fees reminder for Term 1',
        sandbox: true,
        idempotencyKey: 'arkesel-batch-0001',
      },
    });
    assert.equal(first.status, 201);
    assert.equal(first.json.data.log.status, 'accepted_by_provider');
    assert.equal(first.json.data.wallet.creditBalance, 49);

    // Retry with identical idempotency key must NOT deduct twice
    const retry = await req('POST', '/api/v1/sms/dispatch', {
      token: schoolAdminToken,
      body: {
        audience: 'parents',
        recipients: ['0241234567'],
        message: 'Fees reminder for Term 1',
        sandbox: true,
        idempotencyKey: 'arkesel-batch-0001',
      },
    });
    assert.equal(retry.status, 200);
    assert.equal(retry.json.data.deduplicated, true);
    assert.equal(retry.json.data.wallet.creditBalance, 49);

    // Unsigned webhook rejected
    const payload = { status: 'DELIVERED', sms_id: 'ark-live-123' };
    const badHook = await req('POST', '/api/v1/sms/webhooks/arkesel', { body: payload });
    assert.equal(badHook.status, 401);

    // Stale webhook timestamp rejected (replay protection)
    const staleTs = String(Math.floor(Date.now() / 1000) - 600);
    const staleSig = computeArkeselWebhookSignature(WEBHOOK_SECRET, staleTs, payload);
    const staleHook = await req('POST', '/api/v1/sms/webhooks/arkesel', {
      body: payload,
      headers: {
        'X-Arkesel-Webhook-Timestamp': staleTs,
        'X-Arkesel-Webhook-Signature': staleSig,
        'X-Arkesel-Webhook-Id': 'evt-ark-stale',
      },
    });
    assert.equal(staleHook.status, 401);

    // Valid signed webhook transitions accepted_by_provider -> delivered
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = computeArkeselWebhookSignature(WEBHOOK_SECRET, ts, payload);
    const goodHook = await req('POST', '/api/v1/sms/webhooks/arkesel', {
      body: payload,
      headers: {
        'X-Arkesel-Webhook-Timestamp': ts,
        'X-Arkesel-Webhook-Signature': sig,
        'X-Arkesel-Webhook-Id': 'evt-ark-001',
      },
    });
    assert.equal(goodHook.status, 200);
    assert.equal(goodHook.json.data.status, 'delivered');

    // Duplicate event ID ignored cleanly by replay cache
    const dupHook = await req('POST', '/api/v1/sms/webhooks/arkesel', {
      body: payload,
      headers: {
        'X-Arkesel-Webhook-Timestamp': ts,
        'X-Arkesel-Webhook-Signature': sig,
        'X-Arkesel-Webhook-Id': 'evt-ark-001',
      },
    });
    assert.equal(dupHook.status, 200);
    assert.equal(dupHook.json.data.deduplicated, true);

    // Out-of-order earlier status (SUBMITTED -> sent) must NOT regress delivered
    const regressPayload = { status: 'SUBMITTED', sms_id: 'ark-live-123' };
    const regressSig = computeArkeselWebhookSignature(WEBHOOK_SECRET, ts, regressPayload);
    const regressHook = await req('POST', '/api/v1/sms/webhooks/arkesel', {
      body: regressPayload,
      headers: {
        'X-Arkesel-Webhook-Timestamp': ts,
        'X-Arkesel-Webhook-Signature': regressSig,
        'X-Arkesel-Webhook-Id': 'evt-ark-002',
      },
    });
    assert.equal(regressHook.status, 200);
    assert.equal(regressHook.json.data.status, 'delivered');

    // Interleaved replay of evt-ark-001 after evt-ark-002 still deduplicated
    const interleavedReplay = await req('POST', '/api/v1/sms/webhooks/arkesel', {
      body: payload,
      headers: {
        'X-Arkesel-Webhook-Timestamp': ts,
        'X-Arkesel-Webhook-Signature': sig,
        'X-Arkesel-Webhook-Id': 'evt-ark-001',
      },
    });
    assert.equal(interleavedReplay.status, 200);
    assert.equal(interleavedReplay.json.data.deduplicated, true);

    const monthly = await req('GET', '/api/v1/sms/monthly-billing', { token: schoolAdminToken });
    assert.equal(monthly.status, 200);
    assert.equal(monthly.json.data.length, 1);
    assert.equal(monthly.json.data[0].deliveredCount, 1);
    assert.equal(monthly.json.data[0].netCreditsUsed, 1);
  });
});
