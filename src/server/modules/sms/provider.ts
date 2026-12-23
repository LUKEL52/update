import crypto from 'node:crypto';
import type { NoticeAudience, SmsDispatchStatus } from '../../../shared/phase6Types.ts';
import type { ServerEnvConfig } from '../../config/env.ts';
import { ArkeselSmsProviderAdapter } from './arkesel.ts';

/**
 * Structured provider error categories for safe logging, user feedback,
 * and deciding whether reserved wallet credits should be refunded.
 */
export type SmsProviderErrorCode =
  | 'unconfigured'
  | 'unsupported_provider'
  | 'sender_not_approved'
  | 'timeout'
  | 'rejected'
  | 'invalid_credentials'
  | 'network_error'
  | 'rate_limited'
  | 'unknown_error';

export interface SmsDispatchRequest {
  dispatchId: string;
  schoolId: string;
  audience: NoticeAudience;
  recipientCount: number;
  /** Optional validated Ghanaian recipient phone numbers (`233XXXXXXXXX`). */
  recipients?: string[];
  /** Optional per-recipient template variables for Arkesel template endpoint. */
  templateRecipients?: Array<Record<string, string>>;
  /** When true, asks provider (if supported) to simulate without carrier billing. */
  sandbox?: boolean;
  segments: number;
  message: string;
  senderId: string | null;
  idempotencyKey?: string;
  timeoutMs: number;
}

export type SmsProviderMetadata = Record<string, string | number | boolean | null>;

export interface SmsDispatchResult {
  status: SmsDispatchStatus;
  providerName: string;
  providerMessageId: string | null;
  providerErrorCode: SmsProviderErrorCode | null;
  providerNote: string;
  metadata: SmsProviderMetadata | null;
  /**
   * True only for definitive non-delivery failures where the provider did NOT accept
   * the message (e.g., rejected request, invalid credentials, rate limit before accept).
   * False for ambiguous timeouts (`unknown_pending`) or queued/accepted states.
   */
  refundCredits: boolean;
}

export interface SmsWebhookVerificationResult {
  ok: boolean;
  reason?: string;
}

export interface SmsWebhookStatusUpdate {
  providerMessageId: string;
  status: SmsDispatchStatus;
  providerNote: string | null;
  metadata: SmsProviderMetadata | null;
}

export interface SmsProviderAdapter {
  readonly name: string;
  readonly isLiveDispatchEnabled: boolean;
  readonly supportsDeliveryWebhooks: boolean;
  dispatch(request: SmsDispatchRequest): Promise<SmsDispatchResult>;
  verifyWebhook(headers: Record<string, string | string[] | undefined>, rawBody: Buffer): SmsWebhookVerificationResult;
  parseWebhookPayload(payload: unknown): SmsWebhookStatusUpdate | null;
}

/**
 * Status precedence for monotonic delivery-status reconciliation.
 * Prevents delayed or out-of-order callbacks from regressing a terminal status
 * (e.g., `delivered` must never revert to `sent` or `accepted_by_provider`).
 */
const STATUS_RANK: Record<SmsDispatchStatus, number> = {
  queued_no_gateway: 0,
  queued: 1,
  unknown_pending: 2,
  accepted_by_provider: 3,
  sent: 4,
  delivered: 5,
  failed: 5,
};

export function canTransitionSmsStatus(
  current: SmsDispatchStatus,
  next: SmsDispatchStatus,
): boolean {
  if (current === next) return false;
  // Once definitively delivered, never downgrade to failed or earlier states.
  if (current === 'delivered') return false;
  // Once definitively failed, do not regress to queued/accepted/sent.
  if (current === 'failed' && next !== 'delivered') return false;
  return STATUS_RANK[next] >= STATUS_RANK[current];
}

/**
 * Constant-time HMAC-SHA256 webhook signature verifier.
 * Expects header `x-eduvo-sms-signature` containing either `<hex>` or `sha256=<hex>`.
 * Fails closed whenever the server webhook secret is missing or the signature does not match.
 */
export function verifyHmacSha256Webhook(
  secret: string | null | undefined,
  headers: Record<string, string | string[] | undefined>,
  rawBody: Buffer,
  headerName = 'x-eduvo-sms-signature',
): SmsWebhookVerificationResult {
  if (!secret || secret.trim().length < 16) {
    return {
      ok: false,
      reason: 'Webhook secret is not configured on the server.',
    };
  }

  const rawHeader = headers[headerName.toLowerCase()];
  const sigHeader = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  if (!sigHeader || typeof sigHeader !== 'string' || sigHeader.trim().length === 0) {
    return {
      ok: false,
      reason: 'Missing webhook signature header.',
    };
  }

  const providedHex = sigHeader.trim().replace(/^sha256=/i, '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(providedHex)) {
    return {
      ok: false,
      reason: 'Malformed webhook signature format.',
    };
  }

  const expectedHex = crypto
    .createHmac('sha256', secret.trim())
    .update(rawBody)
    .digest('hex');

  const providedBuf = Buffer.from(providedHex, 'hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (providedBuf.length !== expectedBuf.length) {
    return { ok: false, reason: 'Invalid webhook signature.' };
  }
  const matches = crypto.timingSafeEqual(providedBuf, expectedBuf);
  return matches ? { ok: true } : { ok: false, reason: 'Invalid webhook signature.' };
}

/**
 * Safe metadata sanitizer preventing accidental persistence of secrets or huge blobs.
 */
export function sanitizeSmsProviderMetadata(raw: unknown): SmsProviderMetadata | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const sensitiveKeyPattern = /api.?key|secret|token|password|authorization|cookie|bearer/i;
  const out: SmsProviderMetadata = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= 16) break;
    const key = k.slice(0, 64);
    if (sensitiveKeyPattern.test(key)) continue;
    if (v === null || typeof v === 'boolean') {
      out[key] = v;
      count++;
    } else if (typeof v === 'number' && Number.isFinite(v)) {
      out[key] = v;
      count++;
    } else if (typeof v === 'string') {
      out[key] = v.slice(0, 200);
      count++;
    }
  }
  return Object.keys(out).length > 0 ? out : null;
}

/**
 * Safe default adapter when no verified live provider adapter is registered.
 *
 * CRITICAL GUARANTEE:
 * Even if SMS_PROVIDER / SMS_API_KEY env vars happen to be populated with an
 * unverified provider name, this adapter NEVER pretends a message was sent.
 * It accurately records `queued_no_gateway` so operators and schools are never misled.
 */
export class UnconfiguredSmsProviderAdapter implements SmsProviderAdapter {
  public readonly name: string;
  public readonly isLiveDispatchEnabled = false;
  public readonly supportsDeliveryWebhooks = false;
  private readonly configuredProviderLabel: string | null;

  constructor(configuredProviderLabel: string | null = null) {
    this.configuredProviderLabel = configuredProviderLabel;
    this.name = configuredProviderLabel ? `unverified:${configuredProviderLabel.slice(0, 24)}` : 'unconfigured';
  }

  async dispatch(_request: SmsDispatchRequest): Promise<SmsDispatchResult> {
    const hasUnverifiedProvider = Boolean(this.configuredProviderLabel);
    return {
      status: 'queued_no_gateway',
      providerName: this.name,
      providerMessageId: null,
      providerErrorCode: hasUnverifiedProvider ? 'unsupported_provider' : 'unconfigured',
      providerNote: hasUnverifiedProvider
        ? `Queued locally: provider "${this.configuredProviderLabel}" has no verified live adapter installed. No message was sent.`
        : 'Queued locally: no live SMS provider adapter is configured on the server. No message was sent.',
      metadata: {
        mode: hasUnverifiedProvider ? 'unverified_provider' : 'unconfigured',
        liveDispatch: false,
      },
      refundCredits: false,
    };
  }

  verifyWebhook(
    _headers: Record<string, string | string[] | undefined>,
    _rawBody: Buffer,
  ): SmsWebhookVerificationResult {
    return {
      ok: false,
      reason: 'No live SMS provider webhook adapter is configured.',
    };
  }

  parseWebhookPayload(_payload: unknown): SmsWebhookStatusUpdate | null {
    return null;
  }
}

/**
 * Generic error classifier helper for real SMS provider adapters.
 * Ensures timeouts become `unknown_pending` (avoiding unsafe duplicate sends or premature refunds)
 * while definitive pre-accept rejections can refund credits cleanly.
 */
export function classifySmsDispatchError(
  providerName: string,
  err: unknown,
): SmsDispatchResult {
  const name = err instanceof Error ? err.name : 'Error';
  const msg = err instanceof Error ? err.message : 'Unknown provider error';

  if (name === 'AbortError' || /timeout|timed out/i.test(msg)) {
    return {
      status: 'unknown_pending',
      providerName,
      providerMessageId: null,
      providerErrorCode: 'timeout',
      providerNote: 'Provider request timed out. Delivery status is pending reconciliation; credits remain reserved.',
      metadata: { errorType: 'timeout' },
      refundCredits: false,
    };
  }

  if (/401|403|unauthori[sz]ed|invalid.?key|invalid.?credential/i.test(msg)) {
    return {
      status: 'failed',
      providerName,
      providerMessageId: null,
      providerErrorCode: 'invalid_credentials',
      providerNote: 'Provider rejected server credentials. Check SMS provider configuration; credits refunded.',
      metadata: { errorType: 'invalid_credentials' },
      refundCredits: true,
    };
  }

  if (/429|rate.?limit|too many requests/i.test(msg)) {
    return {
      status: 'failed',
      providerName,
      providerMessageId: null,
      providerErrorCode: 'rate_limited',
      providerNote: 'Provider rate limit exceeded before acceptance. Credits refunded; retry later.',
      metadata: { errorType: 'rate_limited' },
      refundCredits: true,
    };
  }

  if (/fetch failed|ECONNREFUSED|ENOTFOUND|network/i.test(msg)) {
    return {
      status: 'failed',
      providerName,
      providerMessageId: null,
      providerErrorCode: 'network_error',
      providerNote: 'Network failure reaching SMS provider before acceptance. Credits refunded.',
      metadata: { errorType: 'network_error' },
      refundCredits: true,
    };
  }

  return {
    status: 'failed',
    providerName,
    providerMessageId: null,
    providerErrorCode: 'rejected',
    providerNote: 'SMS provider rejected the dispatch request. Credits refunded.',
    metadata: { errorType: 'rejected' },
    refundCredits: true,
  };
}

/**
 * Resolves the active SMS provider adapter strictly on the server.
 *
 * Uses existing SMS environment variables:
 * - SMS_PROVIDER (`arkesel` activates ArkeselSmsProviderAdapter)
 * - SMS_API_KEY (server-side only; never exposed to clients)
 * - SMS_SENDER_ID (defaults to EDUVO when unset; sender ID approval tracked honestly)
 * - SMS_WEBHOOK_SECRET (enables HMAC-SHA256 delivery status webhook verification)
 * - SMS_TIMEOUT_MS
 */
export function resolveSmsProviderAdapter(
  env: ServerEnvConfig,
  customAdapters: Record<string, SmsProviderAdapter> = {},
): SmsProviderAdapter {
  const providerKey = env.smsProvider?.trim().toLowerCase() ?? null;
  if (providerKey && Object.hasOwn(customAdapters, providerKey) && env.smsConfigured) {
    return customAdapters[providerKey];
  }

  if (providerKey === 'arkesel') {
    const apiKey = process.env.SMS_API_KEY?.trim() ?? '';
    if (apiKey.length > 0) {
      return new ArkeselSmsProviderAdapter({
        apiKey,
        senderId: env.smsSenderId,
        webhookSecret: env.smsWebhookSecret,
        appUrl: env.appUrl,
        // Defaults strictly to false until sender ID approval is confirmed with Arkesel.
        senderIdApproved: env.smsSenderIdApproved === true,
      });
    }
    return new UnconfiguredSmsProviderAdapter('arkesel');
  }

  return new UnconfiguredSmsProviderAdapter(providerKey);
}
