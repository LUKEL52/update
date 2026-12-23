import type { Prisma } from '@prisma/client';
import type { AuditLogDto } from '../../../shared/types.ts';
import { getPrismaClient } from '../../db/prisma.ts';
import { sanitizeAuditMetadata, type AuditEventInput, type SafeAuditMetadata } from './index.ts';

/**
 * Strictly append-only audit repository contract.
 * Update and delete operations are intentionally omitted so application code
 * and administrators cannot modify or erase audit history.
 */
export interface AuditRepository {
  append(event: AuditEventInput): Promise<AuditLogDto>;
  appendWithTx?(tx: Prisma.TransactionClient, event: AuditEventInput): Promise<AuditLogDto>;
  listPlatformLogs(limit?: number): Promise<AuditLogDto[]>;
  listSchoolLogs(schoolId: string, limit?: number): Promise<AuditLogDto[]>;
}

function parseMetadataJson(raw: string | null): SafeAuditMetadata | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return sanitizeAuditMetadata(parsed as Record<string, unknown>);
    }
    return null;
  } catch {
    return null;
  }
}

function mapAuditRow(row: {
  id: string;
  actorUserId: string;
  schoolId: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  metadataJson: string | null;
  requestId: string | null;
  createdAt: Date;
  actor: { email: string };
}): AuditLogDto {
  return {
    id: row.id,
    actorUserId: row.actorUserId,
    actorEmail: row.actor.email,
    schoolId: row.schoolId,
    action: row.action,
    resourceType: row.resourceType,
    resourceId: row.resourceId,
    metadata: parseMetadataJson(row.metadataJson),
    requestId: row.requestId,
    createdAt: row.createdAt.toISOString(),
  };
}

function buildAuditCreateData(event: AuditEventInput) {
  const safeMeta = sanitizeAuditMetadata(event.metadata);
  return {
    actorUserId: event.actorUserId,
    schoolId: event.schoolId,
    action: event.action.slice(0, 100),
    resourceType: event.resourceType.slice(0, 64),
    resourceId: event.resourceId?.slice(0, 64) ?? null,
    metadataJson: safeMeta ? JSON.stringify(safeMeta) : null,
    requestId: event.requestId?.slice(0, 64) ?? null,
  };
}

export class PrismaAuditRepository implements AuditRepository {
  async append(event: AuditEventInput): Promise<AuditLogDto> {
    const prisma = getPrismaClient();
    const row = await prisma.auditLog.create({
      data: buildAuditCreateData(event),
      include: {
        actor: { select: { email: true } },
      },
    });
    return mapAuditRow(row);
  }

  async appendWithTx(tx: Prisma.TransactionClient, event: AuditEventInput): Promise<AuditLogDto> {
    const row = await tx.auditLog.create({
      data: buildAuditCreateData(event),
      include: {
        actor: { select: { email: true } },
      },
    });
    return mapAuditRow(row);
  }

  async listPlatformLogs(limit = 50): Promise<AuditLogDto[]> {
    const prisma = getPrismaClient();
    const safeLimit = Math.min(Math.max(limit, 1), 100);
    const rows = await prisma.auditLog.findMany({
      take: safeLimit,
      orderBy: { createdAt: 'desc' },
      include: { actor: { select: { email: true } } },
    });
    return rows.map(mapAuditRow);
  }

  async listSchoolLogs(schoolId: string, limit = 50): Promise<AuditLogDto[]> {
    const prisma = getPrismaClient();
    const safeLimit = Math.min(Math.max(limit, 1), 100);
    const rows = await prisma.auditLog.findMany({
      where: { schoolId },
      take: safeLimit,
      orderBy: { createdAt: 'desc' },
      include: { actor: { select: { email: true } } },
    });
    return rows.map(mapAuditRow);
  }
}
