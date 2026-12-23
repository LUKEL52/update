import {
  NoticeAudience as PrismaNoticeAudience,
  NoticeCategory as PrismaNoticeCategory,
  NoticeStatus as PrismaNoticeStatus,
} from '@prisma/client';
import type {
  NoticeAudience,
  NoticeCategory,
  NoticeDto,
  NoticeStatus,
} from '../../../shared/phase6Types.ts';
import { withTenantTransaction } from '../../db/prisma.ts';

export interface CommunicationsRepository {
  listNotices(
    schoolId: string,
    filter?: { publishedOnly?: boolean; audiences?: NoticeAudience[]; classIds?: string[] },
  ): Promise<NoticeDto[]>;
  createNotice(
    schoolId: string,
    input: {
      title: string;
      body: string;
      category: NoticeCategory;
      audience: NoticeAudience;
      targetClassId?: string;
      publishNow?: boolean;
      createdByUserId: string;
    },
  ): Promise<NoticeDto>;
  updateNoticeStatus(schoolId: string, noticeId: string, status: NoticeStatus): Promise<NoticeDto>;
}

function mapNotice(r: {
  id: string;
  schoolId: string;
  title: string;
  body: string;
  category: PrismaNoticeCategory;
  audience: PrismaNoticeAudience;
  targetClassId: string | null;
  targetClass?: { name: string } | null;
  status: PrismaNoticeStatus;
  publishedAt: Date | null;
  createdByUserId: string;
  createdAt: Date;
}): NoticeDto {
  return {
    id: r.id,
    schoolId: r.schoolId,
    title: r.title,
    body: r.body,
    category: r.category.toLowerCase() as NoticeCategory,
    audience: r.audience.toLowerCase() as NoticeAudience,
    targetClassId: r.targetClassId,
    targetClassName: r.targetClass?.name ?? null,
    status: r.status.toLowerCase() as NoticeStatus,
    publishedAt: r.publishedAt?.toISOString() ?? null,
    createdByUserId: r.createdByUserId,
    createdAt: r.createdAt.toISOString(),
  };
}

export class PrismaCommunicationsRepository implements CommunicationsRepository {
  async listNotices(
    schoolId: string,
    filter?: { publishedOnly?: boolean; audiences?: NoticeAudience[]; classIds?: string[] },
  ): Promise<NoticeDto[]> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const rows = await tx.notice.findMany({
        where: {
          schoolId: verifiedSchoolId,
          ...(filter?.publishedOnly ? { status: PrismaNoticeStatus.PUBLISHED } : {}),
          ...(filter?.audiences
            ? {
                OR: [
                  {
                    audience: {
                      in: filter.audiences.map((a) => a.toUpperCase() as PrismaNoticeAudience),
                    },
                  },
                  ...(filter.classIds && filter.classIds.length > 0
                    ? [
                        {
                          audience: PrismaNoticeAudience.CLASS,
                          targetClassId: { in: filter.classIds },
                        },
                      ]
                    : []),
                ],
              }
            : {}),
        },
        include: { targetClass: { select: { name: true } } },
        orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
      });
      return rows.map(mapNotice);
    });
  }

  async createNotice(
    schoolId: string,
    input: {
      title: string;
      body: string;
      category: NoticeCategory;
      audience: NoticeAudience;
      targetClassId?: string;
      publishNow?: boolean;
      createdByUserId: string;
    },
  ): Promise<NoticeDto> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const r = await tx.notice.create({
        data: {
          schoolId: verifiedSchoolId,
          title: input.title,
          body: input.body,
          category: input.category.toUpperCase() as PrismaNoticeCategory,
          audience: input.audience.toUpperCase() as PrismaNoticeAudience,
          targetClassId: input.targetClassId ?? null,
          status: input.publishNow ? PrismaNoticeStatus.PUBLISHED : PrismaNoticeStatus.DRAFT,
          publishedAt: input.publishNow ? new Date() : null,
          createdByUserId: input.createdByUserId,
        },
        include: { targetClass: { select: { name: true } } },
      });
      return mapNotice(r);
    });
  }

  async updateNoticeStatus(
    schoolId: string,
    noticeId: string,
    status: NoticeStatus,
  ): Promise<NoticeDto> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const existing = await tx.notice.findFirst({
        where: { schoolId: verifiedSchoolId, id: noticeId },
      });
      if (!existing) throw new Error('NOTICE_NOT_FOUND');
      const r = await tx.notice.update({
        where: { id: existing.id },
        data: {
          status: status.toUpperCase() as PrismaNoticeStatus,
          publishedAt:
            status === 'published' ? existing.publishedAt ?? new Date() : existing.publishedAt,
        },
        include: { targetClass: { select: { name: true } } },
      });
      return mapNotice(r);
    });
  }
}
