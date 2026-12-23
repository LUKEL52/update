import { Router, type Request } from 'express';
import {
  isValidIdempotencyKey,
  SMS_TEMPLATES,
  validateSmsDispatch,
  validateSmsTopUp,
} from '../../../shared/phase6Validation.ts';
import type { SmsGatewayStatusDto } from '../../../shared/phase6Types.ts';
import type { ServerEnvConfig } from '../../config/env.ts';
import { HttpError } from '../../middleware/errorHandler.ts';
import {
  createRequireAuth,
  requirePermission,
  type RequestWithAuth,
} from '../../middleware/requireAuth.ts';
import { resolveTenantContext } from '../../middleware/tenantContext.ts';
import type { AuditRepository } from '../audit/repository.ts';
import type { AuthService } from '../auth/service.ts';
import { ArkeselSmsProviderAdapter, extractArkeselWebhookEventId } from './arkesel.ts';
import {
  classifySmsDispatchError,
  resolveSmsProviderAdapter,
  type SmsProviderAdapter,
} from './provider.ts';
import type { SmsRepository } from './repository.ts';

function assertDb(configured: boolean) {
  if (!configured) {
    throw new HttpError(
      503,
      'DATABASE_NOT_CONFIGURED',
      'MySQL is not configured yet. Set DATABASE_URL in .env and run Prisma migrations.',
    );
  }
}

function readRequestId(res: { locals: Record<string, unknown> }): string | undefined {
  return typeof res.locals.requestId === 'string' ? res.locals.requestId : undefined;
}

type RequestWithRawBody = Request & { rawBody?: Buffer };

export function createSmsRouter(deps: {
  authService: AuthService;
  smsRepo: SmsRepository;
  auditRepo: AuditRepository;
  env: ServerEnvConfig;
  smsProvider?: SmsProviderAdapter;
}) {
  const router = Router();
  const providerAdapter = deps.smsProvider ?? resolveSmsProviderAdapter(deps.env);
  const seenWebhookEvents = new Map<string, number>();

  function pruneWebhookReplayCache(nowMs: number) {
    if (seenWebhookEvents.size < 200) return;
    for (const [key, expiresAt] of seenWebhookEvents.entries()) {
      if (expiresAt <= nowMs) {
        seenWebhookEvents.delete(key);
      }
    }
    // Bound memory defensively under high replay traffic.
    if (seenWebhookEvents.size > 5000) {
      const oldestKey = seenWebhookEvents.keys().next().value;
      if (oldestKey) seenWebhookEvents.delete(oldestKey);
    }
  }

  function buildGatewayStatus(): SmsGatewayStatusDto {
    const isArkesel = providerAdapter instanceof ArkeselSmsProviderAdapter;
    const senderId = isArkesel ? providerAdapter.defaultSenderId : (deps.env.smsSenderId ?? null);
    const senderIdApproved = isArkesel ? providerAdapter.senderIdApproved : false;
    const webhookEndpoint = `/api/v1/sms/webhooks/${providerAdapter.name === 'arkesel' ? 'arkesel' : providerAdapter.name}`;

    if (!providerAdapter.isLiveDispatchEnabled) {
      const isUnverified = providerAdapter.name.startsWith('unverified:');
      return {
        provider: providerAdapter.name,
        configured: false,
        senderId,
        senderIdApproved: false,
        webhooksSupported: false,
        webhookEndpoint,
        readiness: isUnverified ? 'unverified_provider' : 'unconfigured',
        note: isUnverified
          ? `Provider "${deps.env.smsProvider}" has no verified live adapter. Messages queue locally without sending.`
          : 'Configure SMS_PROVIDER=arkesel, SMS_API_KEY, SMS_SENDER_ID, and SMS_WEBHOOK_SECRET on the server to enable live delivery.',
      };
    }

    if (isArkesel && !senderIdApproved) {
      return {
        provider: providerAdapter.name,
        configured: true,
        senderId,
        senderIdApproved: false,
        webhooksSupported: providerAdapter.supportsDeliveryWebhooks,
        webhookEndpoint,
        readiness: 'awaiting_sender_approval',
        note: `Sender ID "${senderId ?? 'EDUVO'}" is awaiting Arkesel approval. Live SMS dispatch is blocked; sandbox testing remains available.`,
      };
    }

    return {
      provider: providerAdapter.name,
      configured: true,
      senderId,
      senderIdApproved: true,
      webhooksSupported: providerAdapter.supportsDeliveryWebhooks,
      webhookEndpoint,
      readiness: 'live_configured',
      note: 'Provider adapter active. Acceptance does not guarantee delivery until reconciled via webhook.',
    };
  }

  /**
   * Verified SMS provider delivery-status webhook callback.
   *
   * Security:
   * - Does NOT accept browser user sessions.
   * - Verifies provider authenticity strictly via `providerAdapter.verifyWebhook(headers, rawBody)`.
   * - Fails closed (503 if unconfigured / 401 if signature invalid).
   * - Protects against replayed webhook event IDs within the replay window.
   */
  router.post('/webhooks/:provider', async (req: RequestWithRawBody, res, next) => {
    try {
      assertDb(deps.env.databaseConfigured);
      const requestedProvider = String(req.params.provider ?? '').trim().toLowerCase();
      if (!providerAdapter.supportsDeliveryWebhooks || requestedProvider !== providerAdapter.name.toLowerCase()) {
        next(
          new HttpError(
            503,
            'SMS_WEBHOOK_UNAVAILABLE',
            'Delivery status webhooks are not enabled for this SMS provider.',
          ),
        );
        return;
      }

      const rawBody = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}), 'utf8');
      const verification = providerAdapter.verifyWebhook(req.headers, rawBody);
      if (!verification.ok) {
        next(
          new HttpError(
            401,
            'INVALID_WEBHOOK_SIGNATURE',
            verification.reason ?? 'Webhook signature verification failed.',
          ),
        );
        return;
      }

      const bodyRecord =
        req.body && typeof req.body === 'object' && !Array.isArray(req.body)
          ? (req.body as Record<string, unknown>)
          : {};
      const payloadToParse = Object.keys(bodyRecord).length > 0 ? bodyRecord : req.query;
      const update = providerAdapter.parseWebhookPayload(payloadToParse);
      if (!update) {
        next(new HttpError(400, 'INVALID_WEBHOOK_PAYLOAD', 'Unrecognized delivery status payload.'));
        return;
      }

      const eventId = extractArkeselWebhookEventId(req.headers);
      const nowMs = Date.now();
      pruneWebhookReplayCache(nowMs);
      const replayKey = eventId ? `${providerAdapter.name.toLowerCase()}:${eventId}` : null;
      if (replayKey) {
        const expiresAt = seenWebhookEvents.get(replayKey);
        if (expiresAt && expiresAt > nowMs) {
          res.status(200).json({ data: { deduplicated: true, eventId, status: update.status } });
          return;
        }
      }

      const reconciled = await deps.smsRepo.reconcileWebhookStatus({
        providerName: providerAdapter.name,
        providerMessageId: update.providerMessageId,
        status: update.status,
        eventId,
        providerNote: update.providerNote,
        metadata: update.metadata,
      });

      if (!reconciled) {
        next(new HttpError(404, 'DISPATCH_NOT_FOUND', 'No matching SMS dispatch record was found.'));
        return;
      }

      if (replayKey) {
        seenWebhookEvents.set(replayKey, nowMs + 10 * 60 * 1000);
      }

      res.status(200).json({ data: reconciled });
    } catch (err) {
      next(err);
    }
  });

  // All remaining routes require an authenticated EDUVO user session.
  router.use(createRequireAuth(deps.authService));

  // Built-in Arkesel-compatible SMS message templates
  router.get('/templates', (_req, res) => {
    res.status(200).json({ data: SMS_TEMPLATES });
  });

  // Platform Super Admin: view all school SMS wallets & record credit top-ups
  router.get('/wallets', requirePermission('platform.sms.manage'), async (_req, res, next) => {
    try {
      assertDb(deps.env.databaseConfigured);
      const data = await deps.smsRepo.listAllWallets();
      res.status(200).json({ data });
    } catch (err) {
      next(err);
    }
  });

  router.get(
    '/monthly-billing/platform',
    requirePermission('platform.sms.manage'),
    async (_req, res, next) => {
      try {
        assertDb(deps.env.databaseConfigured);
        const data = await deps.smsRepo.listPlatformMonthlyBillingRecords();
        res.status(200).json({ data, gatewayStatus: buildGatewayStatus() });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post('/top-up', requirePermission('platform.sms.manage'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.env.databaseConfigured);
      const v = validateSmsTopUp(req.body ?? {});
      if (!v.ok || !v.value) {
        next(new HttpError(400, 'VALIDATION_ERROR', 'Check SMS top-up fields.', v.errors));
        return;
      }
      const result = await deps.smsRepo.topUpWallet({
        ...v.value,
        recordedByUserId: req.auth!.userId,
      });
      await deps.auditRepo.append({
        actorUserId: req.auth!.userId,
        schoolId: v.value.schoolId,
        action: 'sms.wallet.topped_up',
        resourceType: 'sms_wallet',
        resourceId: result.wallet.id,
        metadata: { credits: v.value.credits, amountGhs: v.value.amountGhs },
        requestId: readRequestId(res),
      });
      res.status(201).json({ data: result });
    } catch (err) {
      next(err);
    }
  });

  router.get(
    '/monthly-billing',
    resolveTenantContext,
    requirePermission('school.sms.read'),
    async (req: RequestWithAuth, res, next) => {
      try {
        assertDb(deps.env.databaseConfigured);
        const data = await deps.smsRepo.getMonthlyBillingRecords(req.tenantContext!.schoolId);
        res.status(200).json({ data });
      } catch (err) {
        next(err);
      }
    },
  );

  // School-scoped wallet, ledger, and dispatch logs
  router.get(
    '/my-wallet',
    resolveTenantContext,
    requirePermission('school.sms.read'),
    async (req: RequestWithAuth, res, next) => {
      try {
        assertDb(deps.env.databaseConfigured);
        const schoolId = req.tenantContext!.schoolId;
        const [wallet, transactions, logs, monthlyBilling] = await Promise.all([
          deps.smsRepo.getOrCreateWallet(schoolId),
          deps.smsRepo.listTransactions(schoolId),
          deps.smsRepo.listDispatchLogs(schoolId),
          deps.smsRepo.getMonthlyBillingRecords(schoolId),
        ]);
        res.status(200).json({
          data: {
            wallet,
            transactions,
            logs,
            monthlyBilling,
            templates: SMS_TEMPLATES,
            gatewayConfigured: providerAdapter.isLiveDispatchEnabled,
            gatewayProvider: providerAdapter.name,
            webhooksSupported: providerAdapter.supportsDeliveryWebhooks,
            gatewayStatus: buildGatewayStatus(),
          },
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/dispatch',
    resolveTenantContext,
    requirePermission('school.sms.send'),
    async (req: RequestWithAuth, res, next) => {
      try {
        assertDb(deps.env.databaseConfigured);
        const headerIdempotencyKey = req.header('idempotency-key');
        const bodyObj = (req.body ?? {}) as Record<string, unknown>;
        if (headerIdempotencyKey !== undefined && !isValidIdempotencyKey(headerIdempotencyKey)) {
          next(
            new HttpError(
              400,
              'VALIDATION_ERROR',
              'Invalid Idempotency-Key header format.',
            ),
          );
          return;
        }

        const v = validateSmsDispatch({
          ...bodyObj,
          idempotencyKey: headerIdempotencyKey ?? bodyObj.idempotencyKey,
        });
        if (!v.ok || !v.value) {
          next(new HttpError(400, 'VALIDATION_ERROR', 'Check SMS dispatch fields.', v.errors));
          return;
        }

        const schoolId = req.tenantContext!.schoolId;

        // Enforce sender ID approval before touching wallet credits or calling the live gateway.
        if (
          providerAdapter instanceof ArkeselSmsProviderAdapter &&
          !providerAdapter.senderIdApproved &&
          v.value.sandbox !== true
        ) {
          await deps.auditRepo.append({
            actorUserId: req.auth!.userId,
            schoolId,
            action: 'sms.batch.blocked_sender_unapproved',
            resourceType: 'sms_dispatch_log',
            resourceId: null,
            metadata: {
              senderId: providerAdapter.defaultSenderId,
              audience: v.value.audience,
              recipientCount: v.value.recipientCount,
              sandbox: false,
            },
            requestId: readRequestId(res),
          });
          next(
            new HttpError(
              403,
              'SENDER_ID_PENDING_APPROVAL',
              `Live SMS dispatch is blocked while sender ID "${providerAdapter.defaultSenderId}" awaits Arkesel approval. Enable sandbox mode for testing.`,
            ),
          );
          return;
        }

        let reserved: Awaited<ReturnType<SmsRepository['reserveDispatch']>>;
        try {
          reserved = await deps.smsRepo.reserveDispatch(schoolId, {
            audience: v.value.audience,
            recipientCount: v.value.recipientCount,
            segments: v.value.segments,
            messagePreview: v.value.message,
            providerName: providerAdapter.name,
            idempotencyKey: v.value.idempotencyKey,
            createdByUserId: req.auth!.userId,
          });
        } catch (err) {
          if (err instanceof Error && err.message === 'INSUFFICIENT_SMS_CREDITS') {
            next(
              new HttpError(
                409,
                'INSUFFICIENT_SMS_CREDITS',
                'Insufficient SMS credit balance for this batch. Request a credit top-up from the Platform Super Admin.',
              ),
            );
            return;
          }
          throw err;
        }

        // Idempotent retry: return the existing dispatch record without calling provider or charging twice.
        if (reserved.deduplicated) {
          res.status(200).json({
            data: {
              wallet: reserved.wallet,
              log: reserved.log,
              deduplicated: true,
            },
          });
          return;
        }

        // Execute provider adapter outside the wallet DB transaction (never hold DB locks across network I/O).
        let dispatchResult;
        try {
          dispatchResult = await providerAdapter.dispatch({
            dispatchId: reserved.log.id,
            schoolId,
            audience: v.value.audience,
            recipientCount: v.value.recipientCount,
            ...(v.value.recipients ? { recipients: v.value.recipients } : {}),
            ...(v.value.sandbox ? { sandbox: true } : {}),
            segments: v.value.segments,
            message: v.value.message,
            senderId: reserved.wallet.senderId,
            idempotencyKey: v.value.idempotencyKey,
            timeoutMs: deps.env.smsTimeoutMs ?? 10000,
          });
        } catch (err) {
          dispatchResult = classifySmsDispatchError(providerAdapter.name, err);
        }

        const finalized = await deps.smsRepo.finalizeDispatch(schoolId, {
          dispatchId: reserved.log.id,
          status: dispatchResult.status,
          providerName: dispatchResult.providerName,
          providerMessageId: dispatchResult.providerMessageId,
          providerErrorCode: dispatchResult.providerErrorCode,
          providerNote: dispatchResult.providerNote,
          metadata: dispatchResult.metadata,
          refundCredits: dispatchResult.refundCredits,
          actorUserId: req.auth!.userId,
        });

        await deps.auditRepo.append({
          actorUserId: req.auth!.userId,
          schoolId,
          action: 'sms.batch.dispatched',
          resourceType: 'sms_dispatch_log',
          resourceId: finalized.log.id,
          metadata: {
            creditsUsed: finalized.log.creditsUsed,
            status: finalized.log.status,
            audience: finalized.log.audience,
            providerName: finalized.log.providerName,
            providerMessageId: finalized.log.providerMessageId ?? null,
            refunded: dispatchResult.refundCredits,
          },
          requestId: readRequestId(res),
        });

        res.status(201).json({
          data: {
            wallet: finalized.wallet,
            log: finalized.log,
            deduplicated: false,
          },
        });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
