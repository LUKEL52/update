import crypto from 'node:crypto';
import type { SmsDispatchStatus } from '../../../shared/phase6Types.ts';
import {
  classifySmsDispatchError,
  sanitizeSmsProviderMetadata,
  type SmsDispatchRequest,
  type SmsDispatchResult,
  type SmsProviderAdapter,
  type SmsWebhookStatusUpdate,
  type SmsWebhookVerificationResult,
} from './provider.ts';

/**
 * Official Arkesel SMS API v2 endpoints (https://developers.arkesel.com/).
 */
export const ARKESEL_SEND_URL = 'https://sms.arkesel.com/api/v2/sms/send';
export const ARKESEL_TEMPLATE_SEND_URL = 'https://sms.arkesel.com/api/v2/sms/template/send';
export const ARKESEL_WEBHOOK_MAX_SKEW_SECONDS = 300;

export interface ArkeselAdapterOptions {
  apiKey: string | null | undefined;
  senderId?: string | null;
  webhookSecret?: string | null;
  appUrl?: string | null;
  /**
   * Honest readiness flag: defaults to false while sender ID approval (e.g. EDUVO)
   * is still pending with Arkesel.
   */
  senderIdApproved?: boolean;
  /** Optional custom fetch implementation for deterministic unit tests. */
  fetchImpl?: typeof fetch;
}

/**
 * Recursively sorts object keys alphabetically for canonical JSON encoding
 * as specified by Arkesel webhook signing docs.
 */
export function buildCanonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(buildCanonicalJson).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  const entries = keys
    .filter((k) => obj[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${buildCanonicalJson(obj[k])}`);
  return `{${entries.join(',')}}`;
}

/**
 * Computes Arkesel HMAC-SHA256 webhook signature (`v1=<hex>`).
 */
export function computeArkeselWebhookSignature(
  secret: string,
  timestamp: string | number,
  payload: unknown,
): string {
  const canonical = buildCanonicalJson(payload);
  const signedContent = `${String(timestamp).trim()}.${canonical}`;
  const hex = crypto
    .createHmac('sha256', secret.trim())
    .update(signedContent, 'utf8')
    .digest('hex');
  return `v1=${hex}`;
}

function readHeader(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string | null {
  const key = name.toLowerCase();
  const raw = headers[key] ?? headers[name];
  if (typeof raw === 'string') return raw.trim() || null;
  if (Array.isArray(raw) && typeof raw[0] === 'string') return raw[0].trim() || null;
  return null;
}

function normalizeSenderId(raw: string | null | undefined): string {
  const cleaned = (raw ?? 'EDUVO').replace(/[^a-zA-Z0-9]/g, '').slice(0, 11);
  return cleaned.length >= 3 ? cleaned : 'EDUVO';
}

function buildPublicCallbackUrl(appUrl: string | null | undefined): string | null {
  if (!appUrl) return null;
  try {
    const parsed = new URL(appUrl);
    if (parsed.protocol !== 'https:') return null;
    if (
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname.endsWith('.local')
    ) {
      return null;
    }
    return `${parsed.origin}/api/v1/sms/webhooks/arkesel`;
  } catch {
    return null;
  }
}

export function mapArkeselDeliveryStatus(rawStatus: unknown): SmsDispatchStatus | null {
  if (typeof rawStatus !== 'string') return null;
  switch (rawStatus.trim().toUpperCase()) {
    case 'DELIVERED':
      return 'delivered';
    case 'SUBMITTED':
      return 'sent';
    case 'QUEUED':
      return 'accepted_by_provider';
    case 'NOT_DELIVERED':
    case 'EXPIRED':
    case 'PROHIBITED':
    case 'FAILED':
      return 'failed';
    default:
      return null;
  }
}

function extractSafeErrorMessage(json: unknown, fallback: string): string {
  if (json && typeof json === 'object') {
    const rec = json as Record<string, unknown>;
    if (typeof rec.message === 'string' && rec.message.trim().length > 0) {
      return rec.message.trim().slice(0, 180);
    }
    if (typeof rec.error === 'string' && rec.error.trim().length > 0) {
      return rec.error.trim().slice(0, 180);
    }
  }
  return fallback;
}

/**
 * Arkesel SMS API v2 provider adapter (https://developers.arkesel.com/).
 *
 * Security & Billing guarantees:
 * - Authenticates strictly server-side using the `api-key` HTTP header.
 * - Never exposes API key or webhook secret in logs, metadata, or responses.
 * - HTTP 200 acceptance maps to `accepted_by_provider`, NEVER `delivered`.
 * - Request timeouts map to `unknown_pending` with `refundCredits: false` to
 *   prevent unsafe duplicate sends or premature refunds.
 * - Definitive pre-acceptance rejections (401/403/400/422/429/5xx) map to
 *   `failed` with `refundCredits: true`.
 * - Webhook verification enforces HMAC-SHA256 `v1=` signature + 5-minute replay window.
 */
export class ArkeselSmsProviderAdapter implements SmsProviderAdapter {
  public readonly name = 'arkesel';
  public readonly isLiveDispatchEnabled: boolean;
  public readonly supportsDeliveryWebhooks: boolean;
  public readonly defaultSenderId: string;
  public readonly senderIdApproved: boolean;

  private readonly apiKey: string | null;
  private readonly webhookSecret: string | null;
  private readonly callbackUrl: string | null;
  private readonly fetchImpl: typeof fetch;

  constructor(options: ArkeselAdapterOptions) {
    const key = options.apiKey?.trim() ?? '';
    const secret = options.webhookSecret?.trim() ?? '';

    this.apiKey = key.length > 0 ? key : null;
    this.webhookSecret = secret.length >= 16 ? secret : null;
    this.defaultSenderId = normalizeSenderId(options.senderId);
    this.senderIdApproved = Boolean(options.senderIdApproved);
    this.callbackUrl = buildPublicCallbackUrl(options.appUrl);
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;

    this.isLiveDispatchEnabled = this.apiKey !== null;
    this.supportsDeliveryWebhooks = this.webhookSecret !== null;
  }

  async dispatch(request: SmsDispatchRequest): Promise<SmsDispatchResult> {
    if (!this.apiKey) {
      return {
        status: 'queued_no_gateway',
        providerName: this.name,
        providerMessageId: null,
        providerErrorCode: 'unconfigured',
        providerNote:
          'Queued locally: SMS_API_KEY is not configured for Arkesel. No message was sent.',
        metadata: { mode: 'unconfigured', liveDispatch: false },
        refundCredits: false,
      };
    }

    const useTemplateEndpoint =
      Array.isArray(request.templateRecipients) && request.templateRecipients.length > 0;
    const hasRecipients = Array.isArray(request.recipients) && request.recipients.length > 0;

    if (!useTemplateEndpoint && !hasRecipients) {
      return {
        status: 'queued',
        providerName: this.name,
        providerMessageId: null,
        providerErrorCode: 'unconfigured',
        providerNote:
          'Queued locally: provide validated Ghanaian recipient phone numbers to dispatch via Arkesel.',
        metadata: {
          mode: 'missing_recipients',
          liveDispatch: false,
          senderId: normalizeSenderId(request.senderId ?? this.defaultSenderId),
          senderIdApproved: this.senderIdApproved,
        },
        refundCredits: false,
      };
    }

    const sender = normalizeSenderId(request.senderId ?? this.defaultSenderId);
    const isSandbox = request.sandbox === true;

    // Enforce sender ID approval strictly on the server before any live Arkesel request.
    if (!isSandbox && !this.senderIdApproved) {
      return {
        status: 'failed',
        providerName: this.name,
        providerMessageId: null,
        providerErrorCode: 'sender_not_approved',
        providerNote: `Live SMS dispatch is blocked while sender ID "${sender}" awaits Arkesel approval. Use sandbox mode for testing.`,
        metadata: sanitizeSmsProviderMetadata({
          blockedReason: 'sender_id_pending_approval',
          senderId: sender,
          senderIdApproved: false,
          liveDispatch: false,
          sandbox: false,
        }),
        refundCredits: true,
      };
    }

    const endpoint = useTemplateEndpoint ? ARKESEL_TEMPLATE_SEND_URL : ARKESEL_SEND_URL;
    const body: Record<string, unknown> = useTemplateEndpoint
      ? {
          sender,
          message: request.message,
          recipients: request.templateRecipients,
        }
      : {
          sender,
          message: request.message,
          recipients: request.recipients,
        };

    if (this.callbackUrl) {
      body.callback_url = this.callbackUrl;
    }
    if (isSandbox && !useTemplateEndpoint) {
      body.sandbox = true;
    }

    const timeoutMs =
      Number.isFinite(request.timeoutMs) && request.timeoutMs >= 1000 && request.timeoutMs <= 60000
        ? Math.round(request.timeoutMs)
        : 10000;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await this.fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'api-key': this.apiKey,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      const rawText = await response.text();
      let parsed: unknown = null;
      if (rawText) {
        try {
          parsed = JSON.parse(rawText);
        } catch {
          parsed = null;
        }
      }

      if (response.status === 401 || response.status === 403) {
        const msg = extractSafeErrorMessage(parsed, 'Arkesel rejected the API key.');
        return {
          status: 'failed',
          providerName: this.name,
          providerMessageId: null,
          providerErrorCode: 'invalid_credentials',
          providerNote: `Arkesel authentication failed (${response.status}): ${msg} Credits refunded.`,
          metadata: sanitizeSmsProviderMetadata({
            httpStatus: response.status,
            senderId: sender,
            endpoint: useTemplateEndpoint ? 'template' : 'send',
          }),
          refundCredits: true,
        };
      }

      if (response.status === 429) {
        return {
          status: 'failed',
          providerName: this.name,
          providerMessageId: null,
          providerErrorCode: 'rate_limited',
          providerNote:
            'Arkesel rate limit reached before message acceptance. Credits refunded; retry later.',
          metadata: sanitizeSmsProviderMetadata({
            httpStatus: response.status,
            senderId: sender,
          }),
          refundCredits: true,
        };
      }

      if (!response.ok) {
        const msg = extractSafeErrorMessage(
          parsed,
          `Arkesel rejected the dispatch request (HTTP ${response.status}).`,
        );
        return {
          status: 'failed',
          providerName: this.name,
          providerMessageId: null,
          providerErrorCode: 'rejected',
          providerNote: `${msg} Credits refunded.`,
          metadata: sanitizeSmsProviderMetadata({
            httpStatus: response.status,
            senderId: sender,
            endpoint: useTemplateEndpoint ? 'template' : 'send',
          }),
          refundCredits: true,
        };
      }

      const payload = (parsed ?? {}) as Record<string, unknown>;
      const statusFlag = typeof payload.status === 'string' ? payload.status.toLowerCase() : '';
      if (statusFlag !== 'success') {
        const msg = extractSafeErrorMessage(
          parsed,
          'Arkesel returned an unsuccessful response.',
        );
        return {
          status: 'failed',
          providerName: this.name,
          providerMessageId: null,
          providerErrorCode: 'rejected',
          providerNote: `${msg} Credits refunded.`,
          metadata: sanitizeSmsProviderMetadata({
            httpStatus: response.status,
            providerStatus: statusFlag || 'unknown',
            senderId: sender,
          }),
          refundCredits: true,
        };
      }

      const dataArr = Array.isArray(payload.data) ? payload.data : [];
      const firstItem =
        dataArr.length > 0 && dataArr[0] && typeof dataArr[0] === 'object'
          ? (dataArr[0] as Record<string, unknown>)
          : null;
      const firstId =
        firstItem && typeof firstItem.id === 'string'
          ? firstItem.id.trim().slice(0, 128)
          : null;
      const creditsUsedRaw =
        typeof payload.credits_used === 'number' && Number.isFinite(payload.credits_used)
          ? payload.credits_used
          : null;
      const sandboxNote = request.sandbox ? ' (Arkesel sandbox simulation — not billed).' : '';

      return {
        status: 'accepted_by_provider',
        providerName: this.name,
        providerMessageId: firstId,
        providerErrorCode: null,
        providerNote: `Accepted by Arkesel for ${dataArr.length || request.recipientCount} recipient(s). Delivery is not confirmed yet.${sandboxNote}`.slice(
          0,
          255,
        ),
        metadata: sanitizeSmsProviderMetadata({
          httpStatus: response.status,
          senderId: sender,
          senderIdApproved: this.senderIdApproved,
          recipientCount: dataArr.length || request.recipientCount,
          creditsUsed: creditsUsedRaw,
          sandbox: Boolean(request.sandbox),
          endpoint: useTemplateEndpoint ? 'template' : 'send',
        }),
        refundCredits: false,
      };
    } catch (err) {
      return classifySmsDispatchError(this.name, err);
    } finally {
      clearTimeout(timer);
    }
  }

  verifyWebhook(
    headers: Record<string, string | string[] | undefined>,
    rawBody: Buffer,
  ): SmsWebhookVerificationResult {
    if (!this.webhookSecret) {
      return {
        ok: false,
        reason: 'SMS_WEBHOOK_SECRET is not configured on the server.',
      };
    }

    const timestampHeader = readHeader(headers, 'x-arkesel-webhook-timestamp');
    if (!timestampHeader || !/^\d+$/.test(timestampHeader)) {
      return {
        ok: false,
        reason: 'Missing or invalid X-Arkesel-Webhook-Timestamp header.',
      };
    }

    const tsSeconds = Number(timestampHeader);
    const nowSeconds = Math.floor(Date.now() / 1000);
    if (!Number.isFinite(tsSeconds) || Math.abs(nowSeconds - tsSeconds) > ARKESEL_WEBHOOK_MAX_SKEW_SECONDS) {
      return {
        ok: false,
        reason: 'Webhook timestamp is outside the allowed 5-minute window.',
      };
    }

    const sigHeader = readHeader(headers, 'x-arkesel-webhook-signature');
    if (!sigHeader) {
      return {
        ok: false,
        reason: 'Missing X-Arkesel-Webhook-Signature header.',
      };
    }

    let parsedPayload: unknown;
    try {
      parsedPayload = JSON.parse(rawBody.toString('utf8'));
    } catch {
      return {
        ok: false,
        reason: 'Webhook body must contain valid JSON.',
      };
    }

    const expectedFull = computeArkeselWebhookSignature(
      this.webhookSecret,
      timestampHeader,
      parsedPayload,
    );
    const expectedHex = expectedFull.replace(/^v1=/, '').toLowerCase();
    const expectedBuf = Buffer.from(expectedHex, 'hex');

    const candidates = sigHeader
      .split(',')
      .map((part) => part.trim())
      .filter((part) => /^v1=[0-9a-f]{64}$/i.test(part))
      .map((part) => part.slice(3).toLowerCase());

    if (candidates.length === 0) {
      return {
        ok: false,
        reason: 'Malformed X-Arkesel-Webhook-Signature header.',
      };
    }

    for (const candidateHex of candidates) {
      const providedBuf = Buffer.from(candidateHex, 'hex');
      if (
        providedBuf.length === expectedBuf.length &&
        crypto.timingSafeEqual(providedBuf, expectedBuf)
      ) {
        return { ok: true };
      }
    }

    return { ok: false, reason: 'Invalid Arkesel webhook signature.' };
  }

  parseWebhookPayload(payload: unknown): SmsWebhookStatusUpdate | null {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return null;
    }
    const root = payload as Record<string, unknown>;
    const record =
      root.data && typeof root.data === 'object' && !Array.isArray(root.data)
        ? (root.data as Record<string, unknown>)
        : root;

    const rawId = record.sms_id ?? record.id ?? record.message_id;
    const providerMessageId =
      typeof rawId === 'string' && rawId.trim().length > 0 ? rawId.trim().slice(0, 128) : null;
    const status = mapArkeselDeliveryStatus(record.status);

    if (!providerMessageId || !status) {
      return null;
    }

    const rawStatusLabel = typeof record.status === 'string' ? record.status.trim().toUpperCase() : status;
    const providerNote = `Arkesel delivery report: ${rawStatusLabel}.`;
    const metadata = sanitizeSmsProviderMetadata({
      arkeselStatus: rawStatusLabel,
      recipient: typeof record.recipient === 'string' ? record.recipient : null,
      webhookEventId: typeof root.event_id === 'string' ? root.event_id : null,
    });

    return {
      providerMessageId,
      status,
      providerNote,
      metadata,
    };
  }
}

export function extractArkeselWebhookEventId(
  headers: Record<string, string | string[] | undefined>,
): string | null {
  const raw = readHeader(headers, 'x-arkesel-webhook-id');
  return raw ? raw.slice(0, 128) : null;
}
