import {
  NoticeAudience as PrismaNoticeAudience,
  Prisma,
  SmsDispatchStatus as PrismaSmsDispatchStatus,
  SmsTransactionType as PrismaSmsTransactionType,
} from '@prisma/client';
import type {
  MonthlySmsBillingRecordDto,
  NoticeAudience,
  SmsDispatchLogDto,
  SmsDispatchStatus,
  SmsTransactionDto,
  SmsTransactionType,
  SmsWalletDto,
} from '../../../shared/phase6Types.ts';
import { roundMoney } from '../../../shared/domainValidation.ts';
import { getPrismaClient, withTenantTransaction } from '../../db/prisma.ts';
import {
  canTransitionSmsStatus,
  sanitizeSmsProviderMetadata,
  type SmsProviderMetadata,
} from './provider.ts';

function toNum(v: { toString(): string } | number): number {
  return typeof v === 'number' ? v : Number(v.toString());
}

function parseMetadata(raw: string | null): SmsProviderMetadata | null {
  if (!raw) return null;
  try {
    return sanitizeSmsProviderMetadata(JSON.parse(raw));
  } catch {
    return null;
  }
}

function isUniqueConstraintError(err: unknown): boolean {
  return (
    err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002'
  );
}

function mapWallet(w: {
  id: string;
  schoolId: string;
  senderId: string | null;
  creditBalance: number;
  unitCostGhs: { toString(): string } | number;
  updatedAt: Date;
  school?: { name: string; code: string } | null;
}): SmsWalletDto {
  return {
    id: w.id,
    schoolId: w.schoolId,
    ...(w.school ? { schoolName: w.school.name, schoolCode: w.school.code } : {}),
    senderId: w.senderId,
    creditBalance: w.creditBalance,
    unitCostGhs: toNum(w.unitCostGhs),
    updatedAt: w.updatedAt.toISOString(),
  };
}

function mapTx(r: {
  id: string;
  schoolId: string;
  walletId: string;
  type: PrismaSmsTransactionType;
  credits: number;
  amountGhs: { toString(): string } | number;
  reference: string | null;
  idempotencyKey?: string | null;
  notes: string | null;
  recordedByUserId: string;
  createdAt: Date;
}): SmsTransactionDto {
  return {
    id: r.id,
    schoolId: r.schoolId,
    walletId: r.walletId,
    type: r.type.toLowerCase() as SmsTransactionType,
    credits: r.credits,
    amountGhs: toNum(r.amountGhs),
    reference: r.reference,
    idempotencyKey: r.idempotencyKey ?? null,
    notes: r.notes,
    recordedByUserId: r.recordedByUserId,
    createdAt: r.createdAt.toISOString(),
  };
}

function mapLog(r: {
  id: string;
  schoolId: string;
  walletId: string;
  idempotencyKey?: string | null;
  audience: PrismaNoticeAudience;
  recipientCount: number;
  segments: number;
  creditsUsed: number;
  unitCostGhs: { toString(): string } | number;
  totalCostGhs: { toString(): string } | number;
  messagePreview: string;
  senderId: string | null;
  status: PrismaSmsDispatchStatus;
  providerName: string;
  providerMessageId?: string | null;
  providerErrorCode?: string | null;
  providerNote: string | null;
  providerMetadataJson?: string | null;
  reconciledAt?: Date | null;
  createdByUserId: string;
  createdAt: Date;
  updatedAt?: Date;
}): SmsDispatchLogDto {
  return {
    id: r.id,
    schoolId: r.schoolId,
    walletId: r.walletId,
    idempotencyKey: r.idempotencyKey ?? null,
    audience: r.audience.toLowerCase() as NoticeAudience,
    recipientCount: r.recipientCount,
    segments: r.segments,
    creditsUsed: r.creditsUsed,
    unitCostGhs: toNum(r.unitCostGhs),
    totalCostGhs: toNum(r.totalCostGhs),
    messagePreview: r.messagePreview,
    senderId: r.senderId,
    status: r.status.toLowerCase() as SmsDispatchStatus,
    providerName: r.providerName,
    providerMessageId: r.providerMessageId ?? null,
    providerErrorCode: r.providerErrorCode ?? null,
    providerNote: r.providerNote,
    providerMetadata: parseMetadata(r.providerMetadataJson ?? null),
    reconciledAt: r.reconciledAt?.toISOString() ?? null,
    createdByUserId: r.createdByUserId,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt?.toISOString() ?? r.createdAt.toISOString(),
  };
}

export interface ReserveSmsDispatchInput {
  audience: NoticeAudience;
  recipientCount: number;
  segments: number;
  messagePreview: string;
  providerName: string;
  idempotencyKey?: string;
  createdByUserId: string;
}

export interface FinalizeSmsDispatchInput {
  dispatchId: string;
  status: SmsDispatchStatus;
  providerName: string;
  providerMessageId?: string | null;
  providerErrorCode?: string | null;
  providerNote: string;
  metadata?: SmsProviderMetadata | null;
  refundCredits: boolean;
  actorUserId: string;
}

export interface ReconcileSmsWebhookInput {
  providerName: string;
  providerMessageId: string;
  status: SmsDispatchStatus;
  eventId?: string | null;
  providerNote?: string | null;
  metadata?: SmsProviderMetadata | null;
}

/**
 * Pure aggregation helper computing accurate monthly SMS billing records from
 * persisted dispatch logs and immutable credit ledger transactions.
 */
export function computeMonthlySmsBilling(
  schoolId: string,
  transactions: SmsTransactionDto[],
  logs: SmsDispatchLogDto[],
  schoolMeta?: { schoolName?: string; schoolCode?: string },
): MonthlySmsBillingRecordDto[] {
  const buckets = new Map<string, MonthlySmsBillingRecordDto>();

  const ensureBucket = (isoDate: string): MonthlySmsBillingRecordDto => {
    const month = isoDate.slice(0, 7);
    let bucket = buckets.get(month);
    if (!bucket) {
      bucket = {
        schoolId,
        ...(schoolMeta?.schoolName ? { schoolName: schoolMeta.schoolName } : {}),
        ...(schoolMeta?.schoolCode ? { schoolCode: schoolMeta.schoolCode } : {}),
        month,
        batchCount: 0,
        recipientsCount: 0,
        deliveredCount: 0,
        sentCount: 0,
        acceptedCount: 0,
        queuedCount: 0,
        failedCount: 0,
        pendingCount: 0,
        creditsDebited: 0,
        creditsRefunded: 0,
        netCreditsUsed: 0,
        totalCostGhs: 0,
        topUpCredits: 0,
        topUpAmountGhs: 0,
      };
      buckets.set(month, bucket);
    }
    return bucket;
  };

  for (const log of logs) {
    const b = ensureBucket(log.createdAt);
    b.batchCount += 1;
    b.recipientsCount += log.recipientCount;
    if (log.status === 'delivered') b.deliveredCount += 1;
    else if (log.status === 'sent') b.sentCount += 1;
    else if (log.status === 'accepted_by_provider') b.acceptedCount += 1;
    else if (log.status === 'queued' || log.status === 'queued_no_gateway') b.queuedCount += 1;
    else if (log.status === 'failed') b.failedCount += 1;
    else if (log.status === 'unknown_pending') b.pendingCount += 1;
  }

  for (const tx of transactions) {
    const b = ensureBucket(tx.createdAt);
    if (tx.type === 'top_up') {
      b.topUpCredits += Math.abs(tx.credits);
      b.topUpAmountGhs = roundMoney(b.topUpAmountGhs + tx.amountGhs);
    } else if (tx.type === 'usage_debit') {
      b.creditsDebited += Math.abs(tx.credits);
      b.totalCostGhs = roundMoney(b.totalCostGhs + tx.amountGhs);
    } else if (tx.type === 'refund') {
      b.creditsRefunded += Math.abs(tx.credits);
      b.totalCostGhs = roundMoney(Math.max(0, b.totalCostGhs - tx.amountGhs));
    }
  }

  const out = Array.from(buckets.values()).map((b) => ({
    ...b,
    netCreditsUsed: Math.max(0, b.creditsDebited - b.creditsRefunded),
  }));
  return out.sort((a, b) => b.month.localeCompare(a.month));
}

export interface SmsRepository {
  listAllWallets(): Promise<SmsWalletDto[]>;
  getOrCreateWallet(schoolId: string): Promise<SmsWalletDto>;
  topUpWallet(input: {
    schoolId: string;
    credits: number;
    amountGhs: number;
    reference?: string;
    notes?: string;
    senderId?: string;
    unitCostGhs?: number;
    recordedByUserId: string;
  }): Promise<{ wallet: SmsWalletDto; transaction: SmsTransactionDto }>;
  listTransactions(schoolId: string): Promise<SmsTransactionDto[]>;
  listDispatchLogs(schoolId: string): Promise<SmsDispatchLogDto[]>;
  getMonthlyBillingRecords(schoolId: string): Promise<MonthlySmsBillingRecordDto[]>;
  listPlatformMonthlyBillingRecords(): Promise<MonthlySmsBillingRecordDto[]>;
  /**
   * Atomically deducts credits (only if balance >= creditsNeeded), inserts the
   * USAGE_DEBIT ledger entry, and inserts a QUEUED dispatch log.
   * Returns `deduplicated: true` without charging again if idempotencyKey already exists.
   */
  reserveDispatch(
    schoolId: string,
    input: ReserveSmsDispatchInput,
  ): Promise<{ wallet: SmsWalletDto; log: SmsDispatchLogDto; deduplicated: boolean }>;
  /**
   * Persists the provider adapter outcome and optionally refunds reserved credits
   * atomically with a REFUND ledger entry when the provider definitively rejects delivery.
   */
  finalizeDispatch(
    schoolId: string,
    input: FinalizeSmsDispatchInput,
  ): Promise<{ wallet: SmsWalletDto; log: SmsDispatchLogDto }>;
  /**
   * Reconciles a verified provider webhook delivery status update against an existing
   * dispatch log using monotonic status precedence.
   */
  reconcileWebhookStatus(input: ReconcileSmsWebhookInput): Promise<SmsDispatchLogDto | null>;
  /**
   * Convenience wrapper retained for backward compatibility.
   */
  recordDispatch(
    schoolId: string,
    input: {
      audience: NoticeAudience;
      recipientCount: number;
      segments: number;
      messagePreview: string;
      status: SmsDispatchStatus;
      providerName: string;
      providerNote: string;
      idempotencyKey?: string;
      createdByUserId: string;
    },
  ): Promise<{ wallet: SmsWalletDto; log: SmsDispatchLogDto; deduplicated?: boolean }>;
}

export class PrismaSmsRepository implements SmsRepository {
  async listAllWallets(): Promise<SmsWalletDto[]> {
    const prisma = getPrismaClient();
    const rows = await prisma.smsWallet.findMany({
      include: { school: { select: { name: true, code: true } } },
      orderBy: { updatedAt: 'desc' },
    });
    return rows.map(mapWallet);
  }

  async getOrCreateWallet(schoolId: string): Promise<SmsWalletDto> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const existing = await tx.smsWallet.findUnique({
        where: { schoolId: verifiedSchoolId },
        include: { school: { select: { name: true, code: true } } },
      });
      if (existing) {
        return mapWallet(existing);
      }
      try {
        const created = await tx.smsWallet.create({
          data: { schoolId: verifiedSchoolId },
          include: { school: { select: { name: true, code: true } } },
        });
        return mapWallet(created);
      } catch (err) {
        if (isUniqueConstraintError(err)) {
          const raced = await tx.smsWallet.findUniqueOrThrow({
            where: { schoolId: verifiedSchoolId },
            include: { school: { select: { name: true, code: true } } },
          });
          return mapWallet(raced);
        }
        throw err;
      }
    });
  }

  async topUpWallet(input: {
    schoolId: string;
    credits: number;
    amountGhs: number;
    reference?: string;
    notes?: string;
    senderId?: string;
    unitCostGhs?: number;
    recordedByUserId: string;
  }): Promise<{ wallet: SmsWalletDto; transaction: SmsTransactionDto }> {
    return withTenantTransaction(input.schoolId, async (tx, verifiedSchoolId) => {
      // Ensure wallet row exists before atomic increment.
      await tx.smsWallet.upsert({
        where: { schoolId: verifiedSchoolId },
        update: {},
        create: {
          schoolId: verifiedSchoolId,
          creditBalance: 0,
          senderId: input.senderId ?? null,
          unitCostGhs: input.unitCostGhs ?? 0.05,
        },
      });

      const walletRow = await tx.smsWallet.update({
        where: { schoolId: verifiedSchoolId },
        data: {
          creditBalance: { increment: input.credits },
          ...(input.senderId ? { senderId: input.senderId } : {}),
          ...(input.unitCostGhs !== undefined ? { unitCostGhs: input.unitCostGhs } : {}),
        },
        include: { school: { select: { name: true, code: true } } },
      });

      const txRow = await tx.smsTransaction.create({
        data: {
          schoolId: verifiedSchoolId,
          walletId: walletRow.id,
          type: PrismaSmsTransactionType.TOP_UP,
          credits: input.credits,
          amountGhs: roundMoney(input.amountGhs),
          reference: input.reference ?? null,
          notes: input.notes ?? null,
          recordedByUserId: input.recordedByUserId,
        },
      });

      return {
        wallet: mapWallet(walletRow),
        transaction: mapTx(txRow),
      };
    });
  }

  async listTransactions(schoolId: string): Promise<SmsTransactionDto[]> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const rows = await tx.smsTransaction.findMany({
        where: { schoolId: verifiedSchoolId },
        orderBy: { createdAt: 'desc' },
      });
      return rows.map(mapTx);
    });
  }

  async listDispatchLogs(schoolId: string): Promise<SmsDispatchLogDto[]> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const rows = await tx.smsDispatchLog.findMany({
        where: { schoolId: verifiedSchoolId },
        orderBy: { createdAt: 'desc' },
      });
      return rows.map(mapLog);
    });
  }

  async getMonthlyBillingRecords(schoolId: string): Promise<MonthlySmsBillingRecordDto[]> {
    const [wallet, transactions, logs] = await Promise.all([
      this.getOrCreateWallet(schoolId),
      this.listTransactions(schoolId),
      this.listDispatchLogs(schoolId),
    ]);
    return computeMonthlySmsBilling(schoolId, transactions, logs, {
      schoolName: wallet.schoolName,
      schoolCode: wallet.schoolCode,
    });
  }

  async listPlatformMonthlyBillingRecords(): Promise<MonthlySmsBillingRecordDto[]> {
    const prisma = getPrismaClient();
    const [wallets, txs, logs] = await Promise.all([
      prisma.smsWallet.findMany({
        include: { school: { select: { name: true, code: true } } },
      }),
      prisma.smsTransaction.findMany({ orderBy: { createdAt: 'desc' } }),
      prisma.smsDispatchLog.findMany({ orderBy: { createdAt: 'desc' } }),
    ]);

    const walletMap = new Map(
      wallets.map((w) => [w.schoolId, { schoolName: w.school.name, schoolCode: w.school.code }]),
    );
    const txsBySchool = new Map<string, SmsTransactionDto[]>();
    const logsBySchool = new Map<string, SmsDispatchLogDto[]>();

    for (const row of txs) {
      const dto = mapTx(row);
      const list = txsBySchool.get(dto.schoolId) ?? [];
      list.push(dto);
      txsBySchool.set(dto.schoolId, list);
    }
    for (const row of logs) {
      const dto = mapLog(row);
      const list = logsBySchool.get(dto.schoolId) ?? [];
      list.push(dto);
      logsBySchool.set(dto.schoolId, list);
    }

    const schoolIds = new Set([...walletMap.keys(), ...txsBySchool.keys(), ...logsBySchool.keys()]);
    const records: MonthlySmsBillingRecordDto[] = [];
    for (const sid of schoolIds) {
      records.push(
        ...computeMonthlySmsBilling(
          sid,
          txsBySchool.get(sid) ?? [],
          logsBySchool.get(sid) ?? [],
          walletMap.get(sid),
        ),
      );
    }
    return records.sort((a, b) =>
      b.month === a.month
        ? (a.schoolName ?? a.schoolId).localeCompare(b.schoolName ?? b.schoolId)
        : b.month.localeCompare(a.month),
    );
  }

  async reserveDispatch(
    schoolId: string,
    input: ReserveSmsDispatchInput,
  ): Promise<{ wallet: SmsWalletDto; log: SmsDispatchLogDto; deduplicated: boolean }> {
    try {
      return await withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
        // 1. Ensure wallet row exists inside the tenant transaction.
        await tx.smsWallet.upsert({
          where: { schoolId: verifiedSchoolId },
          update: {},
          create: { schoolId: verifiedSchoolId },
        });

        // 2. Idempotency check BEFORE debiting credits.
        if (input.idempotencyKey) {
          const existingLog = await tx.smsDispatchLog.findUnique({
            where: {
              schoolId_idempotencyKey: {
                schoolId: verifiedSchoolId,
                idempotencyKey: input.idempotencyKey,
              },
            },
          });
          if (existingLog) {
            const currentWallet = await tx.smsWallet.findUniqueOrThrow({
              where: { schoolId: verifiedSchoolId },
              include: { school: { select: { name: true, code: true } } },
            });
            return {
              wallet: mapWallet(currentWallet),
              log: mapLog(existingLog),
              deduplicated: true,
            };
          }
        }

        const walletSnapshot = await tx.smsWallet.findUniqueOrThrow({
          where: { schoolId: verifiedSchoolId },
        });

        const creditsNeeded = input.recipientCount * input.segments;
        if (!Number.isInteger(creditsNeeded) || creditsNeeded <= 0) {
          throw new Error('INVALID_CREDITS');
        }

        const unitCost = toNum(walletSnapshot.unitCostGhs);
        const totalCost = roundMoney(creditsNeeded * unitCost);

        // 3. Atomic conditional UPDATE (InnoDB row-level write lock).
        // Two concurrent requests racing for the last credits cannot both match
        // `creditBalance >= creditsNeeded`; the balance can never go negative.
        const debited = await tx.smsWallet.updateMany({
          where: {
            id: walletSnapshot.id,
            schoolId: verifiedSchoolId,
            creditBalance: { gte: creditsNeeded },
          },
          data: {
            creditBalance: { decrement: creditsNeeded },
          },
        });

        if (debited.count !== 1) {
          throw new Error('INSUFFICIENT_SMS_CREDITS');
        }

        // 4. Create ledger entry and QUEUED dispatch log in the SAME transaction.
        await tx.smsTransaction.create({
          data: {
            schoolId: verifiedSchoolId,
            walletId: walletSnapshot.id,
            type: PrismaSmsTransactionType.USAGE_DEBIT,
            credits: -creditsNeeded,
            amountGhs: totalCost,
            idempotencyKey: input.idempotencyKey ? `debit:${input.idempotencyKey}` : null,
            notes: `SMS batch (${input.audience}, ${input.recipientCount} recipients × ${input.segments} segment${input.segments === 1 ? '' : 's'})`,
            recordedByUserId: input.createdByUserId,
          },
        });

        const logRow = await tx.smsDispatchLog.create({
          data: {
            schoolId: verifiedSchoolId,
            walletId: walletSnapshot.id,
            idempotencyKey: input.idempotencyKey ?? null,
            audience: input.audience.toUpperCase() as PrismaNoticeAudience,
            recipientCount: input.recipientCount,
            segments: input.segments,
            creditsUsed: creditsNeeded,
            unitCostGhs: unitCost,
            totalCostGhs: totalCost,
            messagePreview: input.messagePreview.slice(0, 320),
            senderId: walletSnapshot.senderId,
            status: PrismaSmsDispatchStatus.QUEUED,
            providerName: input.providerName.slice(0, 40),
            providerNote: 'Credits reserved; dispatch queued.',
            createdByUserId: input.createdByUserId,
          },
        });

        const updatedWallet = await tx.smsWallet.findUniqueOrThrow({
          where: { id: walletSnapshot.id },
          include: { school: { select: { name: true, code: true } } },
        });

        return {
          wallet: mapWallet(updatedWallet),
          log: mapLog(logRow),
          deduplicated: false,
        };
      });
    } catch (err) {
      // Handle simultaneous duplicate idempotency key race (MySQL P2002 rolls back the loser tx).
      if (input.idempotencyKey && isUniqueConstraintError(err)) {
        return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
          const existingLog = await tx.smsDispatchLog.findUnique({
            where: {
              schoolId_idempotencyKey: {
                schoolId: verifiedSchoolId,
                idempotencyKey: input.idempotencyKey!,
              },
            },
          });
          if (existingLog) {
            const currentWallet = await tx.smsWallet.findUniqueOrThrow({
              where: { schoolId: verifiedSchoolId },
              include: { school: { select: { name: true, code: true } } },
            });
            return {
              wallet: mapWallet(currentWallet),
              log: mapLog(existingLog),
              deduplicated: true,
            };
          }
          throw err;
        });
      }
      throw err;
    }
  }

  async finalizeDispatch(
    schoolId: string,
    input: FinalizeSmsDispatchInput,
  ): Promise<{ wallet: SmsWalletDto; log: SmsDispatchLogDto }> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const existingLog = await tx.smsDispatchLog.findFirst({
        where: { id: input.dispatchId, schoolId: verifiedSchoolId },
      });
      if (!existingLog) {
        throw new Error('DISPATCH_NOT_FOUND');
      }

      const safeMeta = sanitizeSmsProviderMetadata(input.metadata ?? null);
      const updatedLog = await tx.smsDispatchLog.update({
        where: { id: existingLog.id },
        data: {
          status: input.status.toUpperCase() as PrismaSmsDispatchStatus,
          providerName: input.providerName.slice(0, 40),
          providerMessageId: input.providerMessageId?.slice(0, 128) ?? null,
          providerErrorCode: input.providerErrorCode?.slice(0, 64) ?? null,
          providerNote: input.providerNote.slice(0, 255),
          providerMetadataJson: safeMeta ? JSON.stringify(safeMeta) : null,
        },
      });

      // Atomic idempotent compensation refund for definitive pre-accept failures.
      if (input.refundCredits && input.status === 'failed' && existingLog.creditsUsed > 0) {
        const refundKey = `refund:${existingLog.id}`;
        const existingRefund = await tx.smsTransaction.findUnique({
          where: {
            schoolId_idempotencyKey: {
              schoolId: verifiedSchoolId,
              idempotencyKey: refundKey,
            },
          },
        });
        if (!existingRefund) {
          await tx.smsWallet.updateMany({
            where: { id: existingLog.walletId, schoolId: verifiedSchoolId },
            data: { creditBalance: { increment: existingLog.creditsUsed } },
          });
          await tx.smsTransaction.create({
            data: {
              schoolId: verifiedSchoolId,
              walletId: existingLog.walletId,
              type: PrismaSmsTransactionType.REFUND,
              credits: existingLog.creditsUsed,
              amountGhs: existingLog.totalCostGhs,
              reference: existingLog.providerErrorCode ?? 'DISPATCH_FAILED',
              idempotencyKey: refundKey,
              notes: `Automatic refund for failed SMS batch (${existingLog.id.slice(0, 8)})`,
              recordedByUserId: input.actorUserId,
            },
          });
        }
      }

      const currentWallet = await tx.smsWallet.findUniqueOrThrow({
        where: { id: existingLog.walletId },
        include: { school: { select: { name: true, code: true } } },
      });

      return {
        wallet: mapWallet(currentWallet),
        log: mapLog(updatedLog),
      };
    });
  }

  async reconcileWebhookStatus(input: ReconcileSmsWebhookInput): Promise<SmsDispatchLogDto | null> {
    const prisma = getPrismaClient();
    return prisma.$transaction(async (tx) => {
      const existing = await tx.smsDispatchLog.findFirst({
        where: {
          providerName: input.providerName.slice(0, 40),
          providerMessageId: input.providerMessageId.slice(0, 128),
        },
      });
      if (!existing) {
        return null;
      }

      const existingMeta = parseMetadata(existing.providerMetadataJson) ?? {};
      // Deduplicate replayed provider webhook event IDs (e.g., X-Arkesel-Webhook-Id).
      if (input.eventId && existingMeta.lastWebhookEventId === input.eventId) {
        return mapLog(existing);
      }

      const currentStatus = existing.status.toLowerCase() as SmsDispatchStatus;
      if (!canTransitionSmsStatus(currentStatus, input.status)) {
        return mapLog(existing);
      }

      const mergedMeta = sanitizeSmsProviderMetadata({
        ...existingMeta,
        ...(input.metadata ?? {}),
        ...(input.eventId ? { lastWebhookEventId: input.eventId } : {}),
      });

      const updated = await tx.smsDispatchLog.update({
        where: { id: existing.id },
        data: {
          status: input.status.toUpperCase() as PrismaSmsDispatchStatus,
          providerNote: input.providerNote ? input.providerNote.slice(0, 255) : existing.providerNote,
          providerMetadataJson: mergedMeta ? JSON.stringify(mergedMeta) : existing.providerMetadataJson,
          reconciledAt: new Date(),
        },
      });
      return mapLog(updated);
    });
  }

  async recordDispatch(
    schoolId: string,
    input: {
      audience: NoticeAudience;
      recipientCount: number;
      segments: number;
      messagePreview: string;
      status: SmsDispatchStatus;
      providerName: string;
      providerNote: string;
      idempotencyKey?: string;
      createdByUserId: string;
    },
  ): Promise<{ wallet: SmsWalletDto; log: SmsDispatchLogDto; deduplicated?: boolean }> {
    const reserved = await this.reserveDispatch(schoolId, {
      audience: input.audience,
      recipientCount: input.recipientCount,
      segments: input.segments,
      messagePreview: input.messagePreview,
      providerName: input.providerName,
      idempotencyKey: input.idempotencyKey,
      createdByUserId: input.createdByUserId,
    });
    if (reserved.deduplicated) {
      return reserved;
    }
    const finalized = await this.finalizeDispatch(schoolId, {
      dispatchId: reserved.log.id,
      status: input.status,
      providerName: input.providerName,
      providerNote: input.providerNote,
      refundCredits: input.status === 'failed',
      actorUserId: input.createdByUserId,
    });
    return { ...finalized, deduplicated: false };
  }
}
