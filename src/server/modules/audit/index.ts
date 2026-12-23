/**
 * Audit logging contract for sensitive administrative, academic, and billing actions.
 * Phase 2+ persists append-only audit events into MySQL via Prisma.
 *
 * Security boundary note:
 * Application code never updates or deletes audit records and redacts sensitive
 * credential fields before persistence. Absolute immutability against privileged
 * database owners / infrastructure administrators requires external WORM log shipping
 * or separate-account backup retention (documented in docs/ARCHITECTURE.md).
 */

export type SafeAuditMetadataValue = string | number | boolean | null;
export type SafeAuditMetadata = Record<string, SafeAuditMetadataValue>;

export interface AuditEventInput {
  actorUserId: string;
  schoolId: string | null; // null for platform-level Super Admin events
  action: string;
  resourceType: string;
  resourceId: string | null;
  metadata?: Record<string, unknown>;
  requestId?: string;
}

export interface AuditLogger {
  record(event: AuditEventInput): Promise<void>;
}

const SENSITIVE_KEY_PATTERN =
  /password|passwd|secret|token|api.?key|authorization|cookie|credential|session.?id|private.?key|hash/i;

/**
 * Strips sensitive keys and truncates oversized values before persisting audit metadata.
 * Prevents accidental leakage of passwords, session tokens, API keys, or secrets.
 */
export function sanitizeAuditMetadata(
  raw: Record<string, unknown> | null | undefined,
): SafeAuditMetadata | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }

  const sanitized: SafeAuditMetadata = {};
  let count = 0;

  for (const [rawKey, value] of Object.entries(raw)) {
    if (count >= 25) break;
    const key = rawKey.trim().slice(0, 64);
    if (!key) continue;

    if (SENSITIVE_KEY_PATTERN.test(key)) {
      sanitized[key] = '[REDACTED]';
      count++;
      continue;
    }

    if (value === null || typeof value === 'boolean') {
      sanitized[key] = value;
      count++;
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      sanitized[key] = value;
      count++;
    } else if (typeof value === 'string') {
      sanitized[key] = value.slice(0, 255);
      count++;
    }
  }

  return Object.keys(sanitized).length > 0 ? sanitized : null;
}

/**
 * Safe Phase 1 no-op placeholder avoiding fake persisted logs.
 * Explicitly throws if business code tries to rely on persistent auditing before Phase 2.
 */
export const unconfiguredAuditLogger: AuditLogger = {
  async record() {
    throw new Error('Audit logging storage is not configured yet (Phase 2).');
  },
};
