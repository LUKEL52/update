/**
 * Server-side environment loader and validator.
 * Keep all private credentials exclusively inside server code.
 * Never import this file into React components or frontend modules.
 */

export type DatabaseConnectionStatus = 'unconfigured' | 'not_checked';

export interface ServerEnvConfig {
  nodeEnv: string;
  port: number;
  appUrl: string;
  corsAllowedOrigin: string | null;
  databaseConfigured: boolean;
  databaseConnectionStatus: DatabaseConnectionStatus;
  authConfigured: boolean;
  storageProvider: 'local' | 'gcs' | 's3';
  storageLocalDir: string;
  smsProvider?: string | null;
  smsConfigured?: boolean;
  smsSenderId?: string | null;
  smsWebhookSecret?: string | null;
  smsWebhookConfigured?: boolean;
  smsTimeoutMs?: number;
}

function readOptionalEnv(name: string): string | null {
  const value = process.env[name];
  if (!value || value.trim().length === 0) {
    return null;
  }
  return value.trim();
}

export function isValidMysqlUrl(value: string | null): boolean {
  if (!value) {
    return false;
  }
  try {
    const parsed = new URL(value);
    return (
      parsed.protocol === 'mysql:' &&
      Boolean(parsed.hostname) &&
      parsed.pathname.length > 1
    );
  } catch {
    return false;
  }
}

export function isDatabaseUrlConfigured(): boolean {
  return isValidMysqlUrl(readOptionalEnv('DATABASE_URL'));
}

export function parseAllowedCorsOrigin(raw: string | null): string | null {
  if (!raw || raw === '*') {
    return null;
  }
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

export function loadServerEnv(): ServerEnvConfig {
  const portRaw = Number(process.env.PORT ?? '3000');
  const port = Number.isFinite(portRaw) && portRaw > 0 && portRaw <= 65535 ? portRaw : 3000;

  const storageRaw = readOptionalEnv('STORAGE_PROVIDER') ?? 'local';
  const storageProvider: ServerEnvConfig['storageProvider'] =
    storageRaw === 'gcs' || storageRaw === 's3' ? storageRaw : 'local';

  const databaseConfigured = isValidMysqlUrl(readOptionalEnv('DATABASE_URL'));
  const hasAuthSecret = Boolean(readOptionalEnv('SESSION_SIGNING_SECRET'));
  const smsProvider = readOptionalEnv('SMS_PROVIDER');
  const hasSmsKey = Boolean(readOptionalEnv('SMS_API_KEY'));
  const smsSenderId = readOptionalEnv('SMS_SENDER_ID');
  const smsWebhookSecret = readOptionalEnv('SMS_WEBHOOK_SECRET');
  const smsTimeoutRaw = Number(process.env.SMS_TIMEOUT_MS ?? '10000');
  const smsTimeoutMs =
    Number.isFinite(smsTimeoutRaw) && smsTimeoutRaw >= 1000 && smsTimeoutRaw <= 60000
      ? Math.round(smsTimeoutRaw)
      : 10000;

  return {
    nodeEnv: readOptionalEnv('NODE_ENV') ?? 'development',
    port,
    appUrl: readOptionalEnv('APP_URL') ?? `http://localhost:${port}`,
    corsAllowedOrigin: parseAllowedCorsOrigin(readOptionalEnv('CORS_ALLOWED_ORIGIN')),
    databaseConfigured,
    // Having DATABASE_URL configured never proves MySQL is running or reachable.
    databaseConnectionStatus: databaseConfigured ? 'not_checked' : 'unconfigured',
    authConfigured: hasAuthSecret,
    storageProvider,
    storageLocalDir: readOptionalEnv('STORAGE_LOCAL_DIR') ?? './var/uploads',
    smsProvider,
    smsConfigured: Boolean(smsProvider && hasSmsKey),
    smsSenderId,
    smsWebhookSecret,
    smsWebhookConfigured: Boolean(smsWebhookSecret),
    smsTimeoutMs,
  };
}
