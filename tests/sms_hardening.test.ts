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
  UnconfiguredSmsProviderAdapter,
  canTransitionSmsStatus,
  classifySmsDispatchError,
  resolveSmsProviderAdapter,
  sanitizeSmsProviderMetadata,
  verifyHmacSha256Webhook,
  type SmsDispatchRequest,
  type SmsDispatchResult,
  type SmsProviderAdapter,
} from '../src/server/modules/sms/provider.ts';
import {
  computeMonthlySmsBilling,
  type SmsRepository,
} from '../src/server/modules/sms/repository.ts';
import { InMemoryPhotoStorageAdapter } from '../src/server/modules/storage/localAdapter.ts';
import { roundMoney } from '../src/shared/domainValidation.ts';

const TEST_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
import type {
  SmsDispatchLogDto,
  SmsDispatchStatus,
  SmsTransactionDto,
  SmsWalletDto,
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

const TEST_WEBHOOK_SECRET = 'whsec_test_secret_value_for_hmac_verification_12345';

function makeTestEnv(overrides: Partial<ServerEnvConfig> = {}): ServerEnvConfig {
  return {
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
    smsWebhookSecret: TEST_WEBHOOK_SECRET,
    smsWebhookConfigured: true,
    smsTimeoutMs: 5000,
    ...overrides,
  };
}

function createAtomicInMemorySmsRepo(schools: Map<string, SchoolRecordDto>) {
  const wallets = new Map<string, SmsWalletDto>();
  const txs = new Map<string, SmsTransactionDto>();
  const logs = new Map<string, SmsDispatchLogDto>();
  let injectLedgerFailure = false;

  // Simulates InnoDB row-level write lock across async boundaries for concurrency testing.
  let lockChain = Promise.resolve();
  const withRowLock = async <T>(fn: () => Promise<T>): Promise<T> => {
    const prev = lockChain;
    let release!: () => void;
    lockChain = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  };

  const repo: SmsRepository = {
    async listAllWallets() {
      return Array.from(wallets.values());
    },
    async getOrCreateWallet(schoolId) {
      const existing = wallets.get(schoolId);
      if (existing) return { ...existing };
      const school = schools.get(schoolId);
      const created: SmsWalletDto = {
        id: crypto.randomUUID(),
        schoolId,
        schoolName: school?.name,
        schoolCode: school?.code,
        senderId: 'EDUVOSCH',
        creditBalance: 0,
        unitCostGhs: 0.05,
        updatedAt: new Date().toISOString(),
      };
      wallets.set(schoolId, created);
      return { ...created };
    },
    async topUpWallet(input) {
      return withRowLock(async () => {
        const w = await repo.getOrCreateWallet(input.schoolId);
        const now = new Date().toISOString();
        const updated: SmsWalletDto = {
          ...w,
          creditBalance: w.creditBalance + input.credits,
          senderId: input.senderId ?? w.senderId,
          unitCostGhs: input.unitCostGhs ?? w.unitCostGhs,
          updatedAt: now,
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
          idempotencyKey: null,
          notes: input.notes ?? null,
          recordedByUserId: input.recordedByUserId,
          createdAt: now,
        };
        txs.set(tx.id, tx);
        return { wallet: { ...updated }, transaction: tx };
      });
    },
    async listTransactions(schoolId) {
      return Array.from(txs.values()).filter((t) => t.schoolId === schoolId);
    },
    async listDispatchLogs(schoolId) {
      return Array.from(logs.values()).filter((l) => l.schoolId === schoolId);
    },
    async getMonthlyBillingRecords(schoolId) {
      const school = schools.get(schoolId);
      return computeMonthlySmsBilling(
        schoolId,
        Array.from(txs.values()).filter((t) => t.schoolId === schoolId),
        Array.from(logs.values()).filter((l) => l.schoolId === schoolId),
        school ? { schoolName: school.name, schoolCode: school.code } : undefined,
      );
    },
    async listPlatformMonthlyBillingRecords() {
      const sids = new Set<string>([
        ...wallets.keys(),
        ...Array.from(txs.values()).map((t) => t.schoolId),
        ...Array.from(logs.values()).map((l) => l.schoolId),
      ]);
      const out = [];
      for (const sid of sids) {
        const school = schools.get(sid);
        out.push(
          ...computeMonthlySmsBilling(
            sid,
            Array.from(txs.values()).filter((t) => t.schoolId === sid),
            Array.from(logs.values()).filter((l) => l.schoolId === sid),
            school ? { schoolName: school.name, schoolCode: school.code } : undefined,
          ),
        );
      }
      return out;
    },
    async reserveDispatch(schoolId, input) {
      // Yield to event loop so concurrent callers truly interleave before acquiring row lock.
      await Promise.resolve();
      return withRowLock(async () => {
        if (input.idempotencyKey) {
          const existing = Array.from(logs.values()).find(
            (l) => l.schoolId === schoolId && l.idempotencyKey === input.idempotencyKey,
          );
          if (existing) {
            const current = await repo.getOrCreateWallet(schoolId);
            return { wallet: current, log: { ...existing }, deduplicated: true };
          }
        }

        const w = await repo.getOrCreateWallet(schoolId);
        const creditsNeeded = input.recipientCount * input.segments;
        if (w.creditBalance < creditsNeeded) {
          throw new Error('INSUFFICIENT_SMS_CREDITS');
        }

        // Snapshot for simulated DB transaction rollback.
        const walletBefore = { ...w };
        const now = new Date().toISOString();
        const totalCost = roundMoney(creditsNeeded * w.unitCostGhs);
        const debitedWallet: SmsWalletDto = {
          ...w,
          creditBalance: w.creditBalance - creditsNeeded,
          updatedAt: now,
        };
        wallets.set(schoolId, debitedWallet);

        try {
          if (injectLedgerFailure) {
            throw new Error('SIMULATED_LEDGER_WRITE_FAILURE');
          }
          const tx: SmsTransactionDto = {
            id: crypto.randomUUID(),
            schoolId,
            walletId: w.id,
            type: 'usage_debit',
            credits: -creditsNeeded,
            amountGhs: totalCost,
            reference: null,
            idempotencyKey: input.idempotencyKey ? `debit:${input.idempotencyKey}` : null,
            notes: `SMS batch (${input.audience})`,
            recordedByUserId: input.createdByUserId,
            createdAt: now,
          };
          txs.set(tx.id, tx);

          const log: SmsDispatchLogDto = {
            id: crypto.randomUUID(),
            schoolId,
            walletId: w.id,
            idempotencyKey: input.idempotencyKey ?? null,
            audience: input.audience,
            recipientCount: input.recipientCount,
            segments: input.segments,
            creditsUsed: creditsNeeded,
            unitCostGhs: w.unitCostGhs,
            totalCostGhs: totalCost,
            messagePreview: input.messagePreview.slice(0, 320),
            senderId: debitedWallet.senderId,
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
          logs.set(log.id, log);

          return { wallet: { ...debitedWallet }, log: { ...log }, deduplicated: false };
        } catch (err) {
          // Roll back wallet debit on transaction failure.
          wallets.set(schoolId, walletBefore);
          throw err;
        }
      });
    },
    async finalizeDispatch(schoolId, input) {
      return withRowLock(async () => {
        const existing = logs.get(input.dispatchId);
        if (!existing || existing.schoolId !== schoolId) throw new Error('DISPATCH_NOT_FOUND');
        const now = new Date().toISOString();
        const safeMeta = sanitizeSmsProviderMetadata(input.metadata ?? null);
        const updatedLog: SmsDispatchLogDto = {
          ...existing,
          status: input.status,
          providerName: input.providerName,
          providerMessageId: input.providerMessageId ?? null,
          providerErrorCode: input.providerErrorCode ?? null,
          providerNote: input.providerNote,
          providerMetadata: safeMeta,
          updatedAt: now,
        };
        logs.set(existing.id, updatedLog);

        let wallet = await repo.getOrCreateWallet(schoolId);
        if (input.refundCredits && input.status === 'failed' && existing.creditsUsed > 0) {
          const refundKey = `refund:${existing.id}`;
          const alreadyRefunded = Array.from(txs.values()).some(
            (t) => t.schoolId === schoolId && t.idempotencyKey === refundKey,
          );
          if (!alreadyRefunded) {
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
              notes: `Automatic refund (${existing.id.slice(0, 8)})`,
              recordedByUserId: input.actorUserId,
              createdAt: now,
            };
            txs.set(refundTx.id, refundTx);
          }
        }
        return { wallet: { ...wallet }, log: { ...updatedLog } };
      });
    },
    async reconcileWebhookStatus(input) {
      return withRowLock(async () => {
        const existing = Array.from(logs.values()).find(
          (l) =>
            l.providerName === input.providerName &&
            l.providerMessageId === input.providerMessageId,
        );
        if (!existing) return null;
        if (input.eventId && existing.providerMetadata?.lastWebhookEventId === input.eventId) {
          return { ...existing };
        }
        if (!canTransitionSmsStatus(existing.status, input.status)) {
          return { ...existing };
        }
        const now = new Date().toISOString();
        const mergedMeta = sanitizeSmsProviderMetadata({
          ...(existing.providerMetadata ?? {}),
          ...(input.metadata ?? {}),
          ...(input.eventId ? { lastWebhookEventId: input.eventId } : {}),
        });
        const updated: SmsDispatchLogDto = {
          ...existing,
          status: input.status,
          providerNote: input.providerNote ?? existing.providerNote,
          providerMetadata: mergedMeta,
          reconciledAt: now,
          updatedAt: now,
        };
        logs.set(existing.id, updated);
        return { ...updated };
      });
    },
    async recordDispatch(schoolId, input) {
      const reserved = await repo.reserveDispatch(schoolId, {
        audience: input.audience,
        recipientCount: input.recipientCount,
        segments: input.segments,
        messagePreview: input.messagePreview,
        providerName: input.providerName,
        idempotencyKey: input.idempotencyKey,
        createdByUserId: input.createdByUserId,
      });
      if (reserved.deduplicated) return reserved;
      const finalized = await repo.finalizeDispatch(schoolId, {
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

  return {
    repo,
    wallets,
    txs,
    logs,
    setInjectLedgerFailure(val: boolean) {
      injectLedgerFailure = val;
    },
  };
}

function createHarnessRepos() {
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
        metadata: (event.metadata ?? null) as AuditLogDto['metadata'],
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

  return { schools, audits, authRepo, schoolRepo, auditRepo, sms: createAtomicInMemorySmsRepo(schools) };
}

describe('SMS Hardening — Provider Adapter, Webhooks, Idempotency & Concurrency', () => {
  it('never fakes sent status when SMS env vars point to an unverified provider', async () => {
    const envWithUnknownProvider = makeTestEnv({
      smsConfigured: true,
      smsProvider: 'some_unverified_carrier',
    });
    const adapter = resolveSmsProviderAdapter(envWithUnknownProvider);
    assert.ok(adapter instanceof UnconfiguredSmsProviderAdapter);
    assert.equal(adapter.isLiveDispatchEnabled, false);
    assert.equal(adapter.supportsDeliveryWebhooks, false);

    const result = await adapter.dispatch({
      dispatchId: crypto.randomUUID(),
      schoolId: crypto.randomUUID(),
      audience: 'parents',
      recipientCount: 10,
      segments: 1,
      message: 'Test message',
      senderId: 'EDUVOSCH',
      timeoutMs: 5000,
    });
    assert.equal(result.status, 'queued_no_gateway');
    assert.equal(result.providerErrorCode, 'unsupported_provider');
    assert.equal(result.providerMessageId, null);
    assert.equal(result.refundCredits, false);
  });

  it('classifies timeouts as unknown_pending (no refund) and definitive failures as failed (refund)', () => {
    const timeoutErr = new Error('The operation timed out');
    timeoutErr.name = 'AbortError';
    const tRes = classifySmsDispatchError('fake_provider', timeoutErr);
    assert.equal(tRes.status, 'unknown_pending');
    assert.equal(tRes.providerErrorCode, 'timeout');
    assert.equal(tRes.refundCredits, false);

    const authRes = classifySmsDispatchError('fake_provider', new Error('401 Unauthorized invalid api key'));
    assert.equal(authRes.status, 'failed');
    assert.equal(authRes.providerErrorCode, 'invalid_credentials');
    assert.equal(authRes.refundCredits, true);

    const rateRes = classifySmsDispatchError('fake_provider', new Error('429 Too Many Requests rate limit'));
    assert.equal(rateRes.status, 'failed');
    assert.equal(rateRes.providerErrorCode, 'rate_limited');
    assert.equal(rateRes.refundCredits, true);

    const netRes = classifySmsDispatchError('fake_provider', new Error('fetch failed ECONNREFUSED'));
    assert.equal(netRes.status, 'failed');
    assert.equal(netRes.providerErrorCode, 'network_error');
    assert.equal(netRes.refundCredits, true);

    const rejRes = classifySmsDispatchError('fake_provider', new Error('400 Bad sender ID'));
    assert.equal(rejRes.status, 'failed');
    assert.equal(rejRes.providerErrorCode, 'rejected');
    assert.equal(rejRes.refundCredits, true);
  });

  it('enforces monotonic SMS status precedence and strips secrets from provider metadata', () => {
    assert.equal(canTransitionSmsStatus('queued', 'accepted_by_provider'), true);
    assert.equal(canTransitionSmsStatus('accepted_by_provider', 'sent'), true);
    assert.equal(canTransitionSmsStatus('sent', 'delivered'), true);
    assert.equal(canTransitionSmsStatus('delivered', 'sent'), false);
    assert.equal(canTransitionSmsStatus('delivered', 'failed'), false);
    assert.equal(canTransitionSmsStatus('failed', 'accepted_by_provider'), false);
    assert.equal(canTransitionSmsStatus('unknown_pending', 'delivered'), true);

    const clean = sanitizeSmsProviderMetadata({
      gatewayRef: 'gw-123',
      httpStatus: 202,
      apiKey: 'should-be-stripped',
      authorization: 'Bearer secret',
      webhookSecret: 'nope',
      accepted: true,
    });
    assert.deepEqual(clean, { gatewayRef: 'gw-123', httpStatus: 202, accepted: true });
  });

  it('fails closed in HMAC webhook signature verification', () => {
    const body = Buffer.from(JSON.stringify({ messageId: 'm1', status: 'delivered' }), 'utf8');
    const validSig = crypto.createHmac('sha256', TEST_WEBHOOK_SECRET).update(body).digest('hex');

    assert.equal(verifyHmacSha256Webhook('', { 'x-eduvo-sms-signature': validSig }, body).ok, false);
    assert.equal(verifyHmacSha256Webhook(TEST_WEBHOOK_SECRET, {}, body).ok, false);
    assert.equal(
      verifyHmacSha256Webhook(TEST_WEBHOOK_SECRET, { 'x-eduvo-sms-signature': 'not-hex' }, body).ok,
      false,
    );
    assert.equal(
      verifyHmacSha256Webhook(TEST_WEBHOOK_SECRET, { 'x-eduvo-sms-signature': 'a'.repeat(64) }, body).ok,
      false,
    );
    assert.equal(
      verifyHmacSha256Webhook(TEST_WEBHOOK_SECRET, { 'x-eduvo-sms-signature': `sha256=${validSig}` }, body).ok,
      true,
    );
  });

  describe('Live HTTP dispatch, webhook reconciliation, idempotency & concurrency', () => {
    let server: http.Server;
    let baseUrl: string;
    let repos: ReturnType<typeof createHarnessRepos>;
    let adminToken = '';
    let headToken = '';
    let schoolId = '';
    let providerCalls = 0;
    let nextDispatchHandler: (req: SmsDispatchRequest) => Promise<SmsDispatchResult>;

    const fakeAdapter: SmsProviderAdapter = {
      name: 'test_adapter',
      isLiveDispatchEnabled: true,
      supportsDeliveryWebhooks: true,
      async dispatch(req) {
        providerCalls++;
        return nextDispatchHandler(req);
      },
      verifyWebhook(headers, rawBody) {
        return verifyHmacSha256Webhook(TEST_WEBHOOK_SECRET, headers, rawBody);
      },
      parseWebhookPayload(payload) {
        if (!payload || typeof payload !== 'object') return null;
        const p = payload as Record<string, unknown>;
        if (typeof p.providerMessageId !== 'string' || typeof p.status !== 'string') return null;
        return {
          providerMessageId: p.providerMessageId,
          status: p.status as SmsDispatchStatus,
          providerNote: typeof p.note === 'string' ? p.note : null,
          metadata: { callbackReceived: true, apiKey: 'must-strip' },
        };
      },
    };

    before(async () => {
      repos = createHarnessRepos();
      nextDispatchHandler = async (req) => ({
        status: 'accepted_by_provider',
        providerName: 'test_adapter',
        providerMessageId: `msg-${req.dispatchId.slice(0, 8)}`,
        providerErrorCode: null,
        providerNote: 'Accepted by provider queue; awaiting delivery receipt.',
        metadata: { httpStatus: 202, apiKey: 'must-be-stripped' },
        refundCredits: false,
      });

      const app = createApiApp(makeTestEnv(), {
        authRepo: repos.authRepo,
        schoolRepo: repos.schoolRepo,
        auditRepo: repos.auditRepo,
        smsRepo: repos.sms.repo,
        smsProvider: fakeAdapter,
        storage: new InMemoryPhotoStorageAdapter(),
      });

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

      const sRes = await fetch(`${baseUrl}/api/v1/schools`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          name: 'Hardening Academy',
          code: 'HRD-01',
          region: 'Greater Accra',
          contactEmail: 'hrd@example.gh',
          logoDataUrl: TEST_PNG_DATA_URL,
        }),
      });
      schoolId = ((await sRes.json()) as { data: SchoolRecordDto }).data.id;

      await fetch(`${baseUrl}/api/v1/schools/${schoolId}/memberships`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          fullName: 'Headteacher',
          email: 'head@hrd.gh',
          roleKeys: ['headteacher'],
          temporaryPassword: 'TestPassword123',
        }),
      });
      const login = await fetch(`${baseUrl}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'head@hrd.gh', password: 'TestPassword123' }),
      });
      headToken = ((await login.json()) as { token: string }).token;
    });

    after(async () => {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    });

    it('records accepted_by_provider (not delivered), strips metadata secrets, and reconciles signed webhooks monotonically', async () => {
      await fetch(`${baseUrl}/api/v1/sms/top-up`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ schoolId, credits: 100, amountGhs: 5, unitCostGhs: 0.05 }),
      });

      const dRes = await fetch(`${baseUrl}/api/v1/sms/dispatch`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${headToken}`,
          'Idempotency-Key': 'batch-accept-001',
        },
        body: JSON.stringify({ audience: 'parents', recipientCount: 20, message: 'Acceptance test.' }),
      });
      assert.equal(dRes.status, 201);
      const { data } = (await dRes.json()) as {
        data: { wallet: SmsWalletDto; log: SmsDispatchLogDto; deduplicated: boolean };
      };
      assert.equal(data.deduplicated, false);
      assert.equal(data.log.status, 'accepted_by_provider');
      assert.notEqual(data.log.status, 'delivered');
      assert.ok(data.log.providerMessageId);
      assert.deepEqual(data.log.providerMetadata, { httpStatus: 202 });
      assert.equal(data.wallet.creditBalance, 80);

      // Unsigned webhook rejected
      const badBody = JSON.stringify({
        providerMessageId: data.log.providerMessageId,
        status: 'delivered',
      });
      const unsigned = await fetch(`${baseUrl}/api/v1/sms/webhooks/test_adapter`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: badBody,
      });
      assert.equal(unsigned.status, 401);

      // Wrong provider rejected
      const wrongProv = await fetch(`${baseUrl}/api/v1/sms/webhooks/other_provider`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: badBody,
      });
      assert.equal(wrongProv.status, 503);

      // Signed webhook advances accepted_by_provider -> delivered
      const validSig = crypto
        .createHmac('sha256', TEST_WEBHOOK_SECRET)
        .update(Buffer.from(badBody, 'utf8'))
        .digest('hex');
      const okHook = await fetch(`${baseUrl}/api/v1/sms/webhooks/test_adapter`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-eduvo-sms-signature': `sha256=${validSig}` },
        body: badBody,
      });
      assert.equal(okHook.status, 200);
      const updated = ((await okHook.json()) as { data: SmsDispatchLogDto }).data;
      assert.equal(updated.status, 'delivered');
      assert.ok(updated.reconciledAt);
      assert.equal((updated.providerMetadata as Record<string, unknown>).apiKey, undefined);

      // Out-of-order callback must NOT regress delivered -> sent
      const regBody = JSON.stringify({
        providerMessageId: data.log.providerMessageId,
        status: 'sent',
      });
      const regSig = crypto
        .createHmac('sha256', TEST_WEBHOOK_SECRET)
        .update(Buffer.from(regBody, 'utf8'))
        .digest('hex');
      const regHook = await fetch(`${baseUrl}/api/v1/sms/webhooks/test_adapter`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-eduvo-sms-signature': regSig },
        body: regBody,
      });
      assert.equal(regHook.status, 200);
      assert.equal(((await regHook.json()) as { data: SmsDispatchLogDto }).data.status, 'delivered');
    });

    it('deduplicates idempotent retries without charging twice or calling provider again', async () => {
      const beforeCalls = providerCalls;
      const beforeBalance = (await repos.sms.repo.getOrCreateWallet(schoolId)).creditBalance;

      const r1 = await fetch(`${baseUrl}/api/v1/sms/dispatch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${headToken}` },
        body: JSON.stringify({
          audience: 'parents',
          recipientCount: 10,
          message: 'Idempotent test.',
          idempotencyKey: 'idem-key-xyz-123',
        }),
      });
      assert.equal(r1.status, 201);
      const d1 = ((await r1.json()) as { data: { log: SmsDispatchLogDto; wallet: SmsWalletDto } }).data;
      assert.equal(d1.wallet.creditBalance, beforeBalance - 10);

      const r2 = await fetch(`${baseUrl}/api/v1/sms/dispatch`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${headToken}`,
          'Idempotency-Key': 'idem-key-xyz-123',
        },
        body: JSON.stringify({ audience: 'parents', recipientCount: 10, message: 'Idempotent test.' }),
      });
      assert.equal(r2.status, 200);
      const d2 = ((await r2.json()) as {
        data: { log: SmsDispatchLogDto; wallet: SmsWalletDto; deduplicated: boolean };
      }).data;
      assert.equal(d2.deduplicated, true);
      assert.equal(d2.log.id, d1.log.id);
      assert.equal(d2.wallet.creditBalance, beforeBalance - 10);
      assert.equal(providerCalls, beforeCalls + 1);

      // Invalid idempotency key rejected
      const badKey = await fetch(`${baseUrl}/api/v1/sms/dispatch`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${headToken}`,
          'Idempotency-Key': 'bad key with spaces!',
        },
        body: JSON.stringify({ audience: 'parents', recipientCount: 1, message: 'Hi' }),
      });
      assert.equal(badKey.status, 400);
    });

    it('prevents overdraft on two simultaneous dispatch requests and keeps ledger consistent', async () => {
      // Top up balance to exactly 100 credits (enough for only one 70-credit batch)
      const current = (await repos.sms.repo.getOrCreateWallet(schoolId)).creditBalance;
      await fetch(`${baseUrl}/api/v1/sms/top-up`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ schoolId, credits: 100 - current, amountGhs: 1.5 }),
      });

      const [resA, resB] = await Promise.all([
        fetch(`${baseUrl}/api/v1/sms/dispatch`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${headToken}` },
          body: JSON.stringify({
            audience: 'parents',
            recipientCount: 70,
            message: 'Concurrent request A.',
            idempotencyKey: 'concurrent-a-001',
          }),
        }),
        fetch(`${baseUrl}/api/v1/sms/dispatch`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${headToken}` },
          body: JSON.stringify({
            audience: 'parents',
            recipientCount: 70,
            message: 'Concurrent request B.',
            idempotencyKey: 'concurrent-b-002',
          }),
        }),
      ]);

      const statuses = [resA.status, resB.status].sort();
      assert.deepEqual(statuses, [201, 409]);

      const wallet = await repos.sms.repo.getOrCreateWallet(schoolId);
      assert.equal(wallet.creditBalance, 30);
      assert.ok(wallet.creditBalance >= 0);

      const allTxs = await repos.sms.repo.listTransactions(schoolId);
      const ledgerSum = allTxs.reduce((acc, t) => acc + t.credits, 0);
      assert.equal(ledgerSum, wallet.creditBalance);
    });

    it('refunds credits on definitive failure and retains reservation on ambiguous timeout', async () => {
      const startBalance = (await repos.sms.repo.getOrCreateWallet(schoolId)).creditBalance;

      // Definitive failure (throws 401 -> failed + refund)
      nextDispatchHandler = async () => {
        throw new Error('401 Unauthorized invalid api key');
      };
      const failRes = await fetch(`${baseUrl}/api/v1/sms/dispatch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${headToken}` },
        body: JSON.stringify({
          audience: 'parents',
          recipientCount: 10,
          message: 'Will fail auth.',
          idempotencyKey: 'fail-refund-001',
        }),
      });
      assert.equal(failRes.status, 201);
      const failData = ((await failRes.json()) as { data: { wallet: SmsWalletDto; log: SmsDispatchLogDto } }).data;
      assert.equal(failData.log.status, 'failed');
      assert.equal(failData.log.providerErrorCode, 'invalid_credentials');
      assert.equal(failData.wallet.creditBalance, startBalance);

      // Ambiguous timeout -> unknown_pending (no refund yet)
      nextDispatchHandler = async () => {
        const e = new Error('Request timed out');
        e.name = 'AbortError';
        throw e;
      };
      const timeoutRes = await fetch(`${baseUrl}/api/v1/sms/dispatch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${headToken}` },
        body: JSON.stringify({
          audience: 'parents',
          recipientCount: 10,
          message: 'Will time out.',
          idempotencyKey: 'timeout-hold-001',
        }),
      });
      assert.equal(timeoutRes.status, 201);
      const timeoutData = ((await timeoutRes.json()) as { data: { wallet: SmsWalletDto; log: SmsDispatchLogDto } }).data;
      assert.equal(timeoutData.log.status, 'unknown_pending');
      assert.equal(timeoutData.wallet.creditBalance, startBalance - 10);

      // Ledger must still equal current wallet balance
      const ledgerSum = (await repos.sms.repo.listTransactions(schoolId)).reduce((acc, t) => acc + t.credits, 0);
      assert.equal(ledgerSum, timeoutData.wallet.creditBalance);
    });

    it('rolls back wallet debit when ledger transaction write fails', async () => {
      const before = (await repos.sms.repo.getOrCreateWallet(schoolId)).creditBalance;
      const logsBefore = (await repos.sms.repo.listDispatchLogs(schoolId)).length;
      repos.sms.setInjectLedgerFailure(true);
      try {
        await assert.rejects(
          () =>
            repos.sms.repo.reserveDispatch(schoolId, {
              audience: 'parents',
              recipientCount: 5,
              segments: 1,
              messagePreview: 'Rollback test',
              providerName: 'test_adapter',
              idempotencyKey: 'rollback-test-001',
              createdByUserId: crypto.randomUUID(),
            }),
          /SIMULATED_LEDGER_WRITE_FAILURE/,
        );
      } finally {
        repos.sms.setInjectLedgerFailure(false);
      }
      const after = (await repos.sms.repo.getOrCreateWallet(schoolId)).creditBalance;
      assert.equal(after, before);
      assert.equal((await repos.sms.repo.listDispatchLogs(schoolId)).length, logsBefore);
    });
  });
});
