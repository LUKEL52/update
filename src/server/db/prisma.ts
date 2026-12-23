import net from 'node:net';
import { Prisma, PrismaClient } from '@prisma/client';
import { isValidUuid } from '../../shared/validation.ts';
import { isDatabaseUrlConfigured } from '../config/env.ts';

/**
 * Thrown when DATABASE_URL is configured but the target MySQL TCP port
 * is unreachable before Prisma attempts to emit noisy initialization errors.
 */
export class DatabaseUnavailableError extends Error {
  constructor(message = 'MySQL database server is currently unreachable.') {
    super(message);
    this.name = 'DatabaseUnavailableError';
  }
}

const DB_UNAVAILABLE_CODES = new Set([
  'P1000',
  'P1001',
  'P1002',
  'P1003',
  'P1008',
  'P1017',
]);

const DB_SCHEMA_MISSING_CODES = new Set(['P2021', 'P2022']);

export function isDatabaseUnavailableError(err: unknown): boolean {
  if (err instanceof DatabaseUnavailableError) {
    return true;
  }
  if (err instanceof Prisma.PrismaClientInitializationError) {
    return true;
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    return DB_UNAVAILABLE_CODES.has(err.code);
  }
  return false;
}

export function isDatabaseSchemaMissingError(err: unknown): boolean {
  return (
    err instanceof Prisma.PrismaClientKnownRequestError &&
    DB_SCHEMA_MISSING_CODES.has(err.code)
  );
}

export function isDatabaseUniqueConstraintError(err: unknown): boolean {
  return (
    err instanceof Prisma.PrismaClientKnownRequestError &&
    err.code === 'P2002'
  );
}

export function isDatabaseRecordNotFoundError(err: unknown): boolean {
  return (
    err instanceof Prisma.PrismaClientKnownRequestError &&
    err.code === 'P2025'
  );
}

/**
 * Lightweight TCP connectivity probe against the host/port in DATABASE_URL.
 * Fails cleanly in milliseconds when MySQL is offline (e.g. ECONNREFUSED),
 * preventing noisy `prisma:error` stderr dumps on health/bootstrap checks.
 */
export async function probeDatabaseReachability(timeoutMs = 500): Promise<boolean> {
  const raw = process.env.DATABASE_URL?.trim();
  if (!raw || !isDatabaseUrlConfigured()) {
    return false;
  }

  let host: string;
  let port: number;
  try {
    const parsed = new URL(raw);
    host = parsed.hostname;
    port = parsed.port ? Number(parsed.port) : 3306;
    if (!host || !Number.isFinite(port) || port <= 0 || port > 65535) {
      return false;
    }
  } catch {
    return false;
  }

  return new Promise<boolean>((resolve) => {
    const socket = net.createConnection({ host, port });
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      socket.removeAllListeners();
      socket.destroy();
      resolve(ok);
    };

    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

export async function assertDatabaseReachable(timeoutMs = 500): Promise<void> {
  const reachable = await probeDatabaseReachability(timeoutMs);
  if (!reachable) {
    throw new DatabaseUnavailableError(
      'MySQL is configured in DATABASE_URL, but the database server is currently unreachable. Start MySQL and run Prisma migrations to enable live data.',
    );
  }
}

/**
 * Lazy PrismaClient singleton for MySQL.
 *
 * Important:
 * - Never opens a database connection on module load or server startup.
 * - Having DATABASE_URL configured does NOT prove MySQL is reachable.
 * - Phase 2 health/readiness probes and migrations will verify live connectivity.
 */
const globalForPrisma = globalThis as unknown as {
  eduvoPrisma?: PrismaClient;
};

export function getPrismaClient(): PrismaClient {
  if (!isDatabaseUrlConfigured()) {
    throw new Error('DATABASE_URL is not configured with a valid MySQL connection string.');
  }

  if (!globalForPrisma.eduvoPrisma) {
    globalForPrisma.eduvoPrisma = new PrismaClient({
      log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
    });
  }

  return globalForPrisma.eduvoPrisma;
}

/**
 * Tenant-scoped transaction wrapper for MySQL (Phase 2+).
 *
 * Note: MySQL does not support native Row-Level Security (RLS).
 * Every operation executed inside this helper MUST explicitly filter and write
 * using the verified `schoolId` argument provided to the callback, backed by
 * InnoDB composite foreign keys `(school_id, ref_id)`.
 */
export async function withTenantTransaction<T>(
  schoolId: string,
  operation: (tx: Prisma.TransactionClient, verifiedSchoolId: string) => Promise<T>,
): Promise<T> {
  if (!isValidUuid(schoolId)) {
    throw new Error('Invalid schoolId supplied to tenant transaction.');
  }

  const prisma = getPrismaClient();
  return prisma.$transaction(async (tx) => operation(tx, schoolId));
}
