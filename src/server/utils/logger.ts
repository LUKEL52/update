/**
 * Lightweight structured server logger with automatic secret redaction.
 * Outputs compact JSON lines in production (suitable for Cloud Logging / Datadog / Loki)
 * and concise prefixed objects in development.
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_WEIGHT: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const SENSITIVE_KEY_PATTERN =
  /password|secret|token|api.?key|authorization|cookie|bearer|database.?url|connection.?string/i;

function resolveMinLevel(): LogLevel {
  const raw = (process.env.LOG_LEVEL ?? '').trim().toLowerCase();
  if (raw === 'debug' || raw === 'info' || raw === 'warn' || raw === 'error') {
    return raw;
  }
  return process.env.NODE_ENV === 'production' ? 'info' : 'info';
}

function redactValue(key: string, value: unknown): unknown {
  if (SENSITIVE_KEY_PATTERN.test(key)) {
    return '[REDACTED]';
  }
  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
    };
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = redactValue(k, v);
    }
    return out;
  }
  return value;
}

function sanitizeMeta(meta?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!meta) return undefined;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    out[k] = redactValue(k, v);
  }
  return out;
}

function emit(level: LogLevel, message: string, meta?: Record<string, unknown>) {
  if (LEVEL_WEIGHT[level] < LEVEL_WEIGHT[resolveMinLevel()]) {
    return;
  }
  const safeMeta = sanitizeMeta(meta);
  const isProd = process.env.NODE_ENV === 'production';

  if (isProd) {
    const record = JSON.stringify({
      timestamp: new Date().toISOString(),
      severity: level.toUpperCase(),
      service: 'eduvo-api',
      message,
      ...(safeMeta ? { context: safeMeta } : {}),
    });
    if (level === 'error') console.error(record);
    else if (level === 'warn') console.warn(record);
    else console.log(record);
    return;
  }

  const prefix = `[EDUVO ${level.toUpperCase()}]`;
  if (level === 'error') {
    if (safeMeta) console.error(prefix, message, safeMeta);
    else console.error(prefix, message);
  } else if (level === 'warn') {
    if (safeMeta) console.warn(prefix, message, safeMeta);
    else console.warn(prefix, message);
  } else {
    if (safeMeta) console.log(prefix, message, safeMeta);
    else console.log(prefix, message);
  }
}

export const logger = {
  debug: (message: string, meta?: Record<string, unknown>) => emit('debug', message, meta),
  info: (message: string, meta?: Record<string, unknown>) => emit('info', message, meta),
  warn: (message: string, meta?: Record<string, unknown>) => emit('warn', message, meta),
  error: (message: string, meta?: Record<string, unknown>) => emit('error', message, meta),
};
