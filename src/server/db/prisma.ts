import { PrismaClient, type Prisma } from '@prisma/client';
import { isValidUuid } from '../../shared/validation.ts';
import { isDatabaseUrlConfigured } from '../config/env.ts';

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
