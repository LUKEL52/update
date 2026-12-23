/**
 * Server-side environment loader and validator.
 * Keep all private credentials exclusively inside server code.
 * Never import this file into React components or frontend modules.
 */

export type DatabaseConnectionStatus = 'unconfigured' | 'not_checked';

export type StorageProvider = 'local' | 'gcs' | 's3';

export interface ServerEnvConfig {
  nodeEnv: string;
  port: number;
  appUrl: string;
  corsAllowedOrigin: string | null;
  databaseConfigured: boolean;
  databaseConnectionStatus: DatabaseConnectionStatus;
  authConfigured: boolean;
  storageProvider: StorageProvider;
  storageProviderRaw?: string;
  storageProviderError?: string | null;
  storageLocalDir: string;
  storageBucketName?: string | null;
  storageS3Region?: string | null;
  storageS3Endpoint?: string | null;
  storageS3AccessKeyId?: string | null;
  storageS3SecretAccessKey?: string | null;
  storageS3ForcePathStyle?: boolean;
  storageGcsProjectId?: string | null;
  smsProvider?: string | null;
  smsConfigured?: boolean;
  smsSenderId?: string | null;
  smsSenderIdApproved?: boolean;
  smsWebhookSecret?: string | null;
  smsWebhookConfigured?: boolean;
  smsTimeoutMs?: number;
}

export interface ConfigValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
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

export function parseStorageProvider(raw: string | null): {
  provider: StorageProvider;
  error: string | null;
} {
  const normalized = (raw ?? 'local').trim().toLowerCase();
  if (normalized === '' || normalized === 'local') {
    return { provider: 'local', error: null };
  }
  if (normalized === 's3' || normalized === 'gcs') {
    return { provider: normalized, error: null };
  }
  return {
    provider: 'local',
    error: `Unsupported STORAGE_PROVIDER "${raw}". Allowed values: local, s3, gcs.`,
  };
}

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Validates server environment configuration at startup without exposing secret values.
 */
export function validateServerConfig(env: ServerEnvConfig): ConfigValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const isProd = env.nodeEnv === 'production';

  if (env.storageProviderError) {
    errors.push(env.storageProviderError);
  }

  if (env.storageProvider === 's3') {
    if (!env.storageBucketName) {
      errors.push('STORAGE_BUCKET_NAME is required when STORAGE_PROVIDER=s3.');
    }
    if (!env.storageS3Region) {
      errors.push('STORAGE_S3_REGION is required when STORAGE_PROVIDER=s3.');
    }
    if (!env.storageS3AccessKeyId) {
      errors.push('STORAGE_S3_ACCESS_KEY_ID is required when STORAGE_PROVIDER=s3.');
    }
    if (!env.storageS3SecretAccessKey) {
      errors.push('STORAGE_S3_SECRET_ACCESS_KEY is required when STORAGE_PROVIDER=s3.');
    }
    if (env.storageS3Endpoint && !isValidHttpUrl(env.storageS3Endpoint)) {
      errors.push('STORAGE_S3_ENDPOINT must be a valid http:// or https:// URL.');
    }
  } else if (env.storageProvider === 'gcs') {
    if (!env.storageBucketName) {
      errors.push('STORAGE_BUCKET_NAME is required when STORAGE_PROVIDER=gcs.');
    }
    errors.push(
      'Native GCS SDK adapter is not installed. Use STORAGE_PROVIDER=s3 with STORAGE_S3_ENDPOINT=https://storage.googleapis.com and GCS HMAC keys, or install @google-cloud/storage.',
    );
  } else if (isProd) {
    warnings.push(
      'STORAGE_PROVIDER is set to local disk. Use STORAGE_PROVIDER=s3 (or a persistent mounted volume) for production.',
    );
  }

  if (!env.databaseConfigured) {
    const msg = 'DATABASE_URL is not configured with a valid mysql:// connection string.';
    if (isProd) warnings.push(msg);
  }

  if (!env.authConfigured && isProd) {
    warnings.push(
      'SESSION_SIGNING_SECRET is missing. Generate a 32+ byte random secret for production.',
    );
  }

  if (!env.corsAllowedOrigin && isProd) {
    warnings.push(
      'CORS_ALLOWED_ORIGIN is not explicitly configured (wildcard "*" is rejected). Cross-origin browser calls will be blocked.',
    );
  }

  if (isProd && !env.appUrl.startsWith('https://')) {
    warnings.push(
      'APP_URL does not use HTTPS. Arkesel delivery webhooks require a public HTTPS URL.',
    );
  }

  if (env.smsProvider?.toLowerCase() === 'arkesel') {
    if (!env.smsConfigured) {
      warnings.push('SMS_PROVIDER is set to arkesel, but SMS_API_KEY is missing.');
    }
    if (!env.smsSenderIdApproved) {
      warnings.push(
        `Arkesel sender ID "${env.smsSenderId ?? 'EDUVO'}" is not approved (SMS_SENDER_ID_APPROVED is not true). Live SMS dispatch is blocked; sandbox testing remains available.`,
      );
    }
    if (!env.smsWebhookConfigured) {
      warnings.push(
        'SMS_WEBHOOK_SECRET is missing (min 16 chars). Arkesel delivery webhooks will fail closed.',
      );
    } else if ((env.smsWebhookSecret?.length ?? 0) < 16) {
      warnings.push('SMS_WEBHOOK_SECRET must be at least 16 characters to enable webhook verification.');
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

export function loadServerEnv(): ServerEnvConfig {
  const portRaw = Number(process.env.PORT ?? '3000');
  const port = Number.isFinite(portRaw) && portRaw > 0 && portRaw <= 65535 ? portRaw : 3000;

  const storageRaw = readOptionalEnv('STORAGE_PROVIDER');
  const parsedStorage = parseStorageProvider(storageRaw);

  const databaseConfigured = isValidMysqlUrl(readOptionalEnv('DATABASE_URL'));
  const hasAuthSecret = Boolean(readOptionalEnv('SESSION_SIGNING_SECRET'));
  const smsProvider = readOptionalEnv('SMS_PROVIDER');
  const hasSmsKey = Boolean(readOptionalEnv('SMS_API_KEY'));
  const smsSenderId = readOptionalEnv('SMS_SENDER_ID');
  const smsSenderIdApproved = readOptionalEnv('SMS_SENDER_ID_APPROVED')?.toLowerCase() === 'true';
  const smsWebhookSecret = readOptionalEnv('SMS_WEBHOOK_SECRET');
  const smsTimeoutRaw = Number(process.env.SMS_TIMEOUT_MS ?? '10000');
  const smsTimeoutMs =
    Number.isFinite(smsTimeoutRaw) && smsTimeoutRaw >= 1000 && smsTimeoutRaw <= 60000
      ? Math.round(smsTimeoutRaw)
      : 10000;
  const forcePathStyleRaw = readOptionalEnv('STORAGE_S3_FORCE_PATH_STYLE')?.toLowerCase();

  return {
    nodeEnv: readOptionalEnv('NODE_ENV') ?? 'development',
    port,
    appUrl: readOptionalEnv('APP_URL') ?? `http://localhost:${port}`,
    corsAllowedOrigin: parseAllowedCorsOrigin(readOptionalEnv('CORS_ALLOWED_ORIGIN')),
    databaseConfigured,
    // Having DATABASE_URL configured never proves MySQL is running or reachable.
    databaseConnectionStatus: databaseConfigured ? 'not_checked' : 'unconfigured',
    authConfigured: hasAuthSecret,
    storageProvider: parsedStorage.provider,
    storageProviderRaw: storageRaw ?? 'local',
    storageProviderError: parsedStorage.error,
    storageLocalDir: readOptionalEnv('STORAGE_LOCAL_DIR') ?? './var/uploads',
    storageBucketName: readOptionalEnv('STORAGE_BUCKET_NAME'),
    storageS3Region: readOptionalEnv('STORAGE_S3_REGION'),
    storageS3Endpoint: readOptionalEnv('STORAGE_S3_ENDPOINT'),
    storageS3AccessKeyId: readOptionalEnv('STORAGE_S3_ACCESS_KEY_ID'),
    storageS3SecretAccessKey: readOptionalEnv('STORAGE_S3_SECRET_ACCESS_KEY'),
    storageS3ForcePathStyle: forcePathStyleRaw === 'true',
    storageGcsProjectId: readOptionalEnv('STORAGE_GCS_PROJECT_ID'),
    smsProvider,
    smsConfigured: Boolean(smsProvider && hasSmsKey),
    smsSenderId,
    smsSenderIdApproved,
    smsWebhookSecret,
    smsWebhookConfigured: Boolean(smsWebhookSecret && smsWebhookSecret.length >= 16),
    smsTimeoutMs,
  };
}
