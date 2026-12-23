import type {
  AwardCategory,
  NoticeAudience,
  NoticeCategory,
  NoticeStatus,
} from './phase6Types.ts';
import { isValidUuid, sanitizePlainText, type ValidationResult } from './validation.ts';

export const NOTICE_AUDIENCES: readonly NoticeAudience[] = ['all', 'parents', 'teachers', 'class'];
export const NOTICE_CATEGORIES: readonly NoticeCategory[] = [
  'announcement',
  'exam_notice',
  'fee_reminder',
  'general',
];
export const NOTICE_STATUSES: readonly NoticeStatus[] = ['draft', 'published', 'archived'];

export const AWARD_CATEGORIES: readonly AwardCategory[] = [
  'academic_excellence',
  'most_improved',
  'subject_award',
  'leadership',
  'graduation',
  'special_honour',
];

export const AWARD_CATEGORY_LABELS: Record<AwardCategory, string> = {
  academic_excellence: 'Academic Excellence',
  most_improved: 'Most Improved',
  subject_award: 'Subject Award',
  leadership: 'Leadership',
  graduation: 'Graduation',
  special_honour: 'Special Honour',
};

export function isValidNoticeStatus(v: unknown): v is NoticeStatus {
  return typeof v === 'string' && (NOTICE_STATUSES as readonly string[]).includes(v);
}

export function isValidNoticeAudience(v: unknown): v is NoticeAudience {
  return typeof v === 'string' && (NOTICE_AUDIENCES as readonly string[]).includes(v);
}

export function calculateSmsSegments(message: string): number {
  const len = message.trim().length;
  if (len === 0) return 0;
  if (len <= 160) return 1;
  return Math.ceil(len / 153);
}

export function validateNotice(input: {
  title?: unknown;
  body?: unknown;
  category?: unknown;
  audience?: unknown;
  targetClassId?: unknown;
  publishNow?: unknown;
}): ValidationResult<{
  title: string;
  body: string;
  category: NoticeCategory;
  audience: NoticeAudience;
  targetClassId?: string;
  publishNow?: boolean;
}> {
  const errors: Record<string, string> = {};
  const title = sanitizePlainText(input.title, 140);
  const body = sanitizePlainText(input.body, 4000);
  const category =
    typeof input.category === 'string' &&
    (NOTICE_CATEGORIES as readonly string[]).includes(input.category)
      ? (input.category as NoticeCategory)
      : 'announcement';
  const audience = isValidNoticeAudience(input.audience) ? input.audience : 'all';

  if (title.length < 3) errors.title = 'Enter a title (at least 3 characters).';
  if (body.length < 5) errors.body = 'Enter the notice message.';

  let targetClassId: string | undefined;
  if (audience === 'class') {
    if (!isValidUuid(input.targetClassId)) {
      errors.targetClassId = 'Select a target class when audience is set to a specific class.';
    } else {
      targetClassId = (input.targetClassId as string).trim();
    }
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    errors: {},
    value: {
      title,
      body,
      category,
      audience,
      ...(targetClassId ? { targetClassId } : {}),
      publishNow: Boolean(input.publishNow),
    },
  };
}

export function validateSmsTopUp(input: {
  schoolId?: unknown;
  credits?: unknown;
  amountGhs?: unknown;
  reference?: unknown;
  notes?: unknown;
  senderId?: unknown;
  unitCostGhs?: unknown;
}): ValidationResult<{
  schoolId: string;
  credits: number;
  amountGhs: number;
  reference?: string;
  notes?: string;
  senderId?: string;
  unitCostGhs?: number;
}> {
  const errors: Record<string, string> = {};
  if (!isValidUuid(input.schoolId)) errors.schoolId = 'Select a valid school.';

  const credits = Number(input.credits);
  if (!Number.isInteger(credits) || credits <= 0 || credits > 1000000) {
    errors.credits = 'Enter a whole number of SMS credits between 1 and 1,000,000.';
  }

  const amountGhs = Number(input.amountGhs);
  if (!Number.isFinite(amountGhs) || amountGhs < 0) {
    errors.amountGhs = 'Enter a valid amount in GHS (0 or greater).';
  }

  let senderId: string | undefined;
  if (input.senderId !== undefined && input.senderId !== '') {
    const cleaned = sanitizePlainText(input.senderId, 11).replace(/[^a-zA-Z0-9]/g, '');
    if (cleaned.length < 3 || cleaned.length > 11) {
      errors.senderId = 'Sender ID must be 3–11 alphanumeric characters.';
    } else {
      senderId = cleaned.toUpperCase();
    }
  }

  let unitCostGhs: number | undefined;
  if (input.unitCostGhs !== undefined && input.unitCostGhs !== '') {
    const unit = Number(input.unitCostGhs);
    if (!Number.isFinite(unit) || unit <= 0 || unit > 5) {
      errors.unitCostGhs = 'Unit cost per SMS must be between 0.0001 and 5.00 GHS.';
    } else {
      unitCostGhs = Number(unit.toFixed(4));
    }
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  const reference = sanitizePlainText(input.reference, 80);
  const notes = sanitizePlainText(input.notes, 255);
  return {
    ok: true,
    errors: {},
    value: {
      schoolId: (input.schoolId as string).trim(),
      credits,
      amountGhs: Number(amountGhs.toFixed(2)),
      ...(reference ? { reference } : {}),
      ...(notes ? { notes } : {}),
      ...(senderId ? { senderId } : {}),
      ...(unitCostGhs !== undefined ? { unitCostGhs } : {}),
    },
  };
}

export const SMS_DISPATCH_STATUSES: readonly import('./phase6Types.ts').SmsDispatchStatus[] = [
  'queued',
  'queued_no_gateway',
  'accepted_by_provider',
  'sent',
  'delivered',
  'failed',
  'unknown_pending',
];

export const SMS_DISPATCH_STATUS_LABELS: Record<
  import('./phase6Types.ts').SmsDispatchStatus,
  string
> = {
  queued: 'Queued',
  queued_no_gateway: 'Queued (no gateway)',
  accepted_by_provider: 'Accepted by provider',
  sent: 'Sent',
  delivered: 'Delivered',
  failed: 'Failed',
  unknown_pending: 'Pending verification',
};

export function isValidSmsDispatchStatus(
  v: unknown,
): v is import('./phase6Types.ts').SmsDispatchStatus {
  return typeof v === 'string' && (SMS_DISPATCH_STATUSES as readonly string[]).includes(v);
}

const IDEMPOTENCY_KEY_REGEX = /^[a-zA-Z0-9._:-]{8,128}$/;

export function isValidIdempotencyKey(v: unknown): v is string {
  return typeof v === 'string' && IDEMPOTENCY_KEY_REGEX.test(v.trim());
}

export function validateSmsDispatch(input: {
  audience?: unknown;
  recipientCount?: unknown;
  message?: unknown;
  idempotencyKey?: unknown;
}): ValidationResult<{
  audience: NoticeAudience;
  recipientCount: number;
  message: string;
  segments: number;
  idempotencyKey?: string;
}> {
  const errors: Record<string, string> = {};
  const audience = isValidNoticeAudience(input.audience) ? input.audience : 'parents';
  const recipientCount = Number(input.recipientCount);
  if (!Number.isInteger(recipientCount) || recipientCount <= 0 || recipientCount > 50000) {
    errors.recipientCount = 'Enter a valid recipient count between 1 and 50,000.';
  }
  const message = sanitizePlainText(input.message, 480);
  if (message.length < 5) {
    errors.message = 'Enter an SMS message (at least 5 characters).';
  }
  let idempotencyKey: string | undefined;
  if (input.idempotencyKey !== undefined && input.idempotencyKey !== null && input.idempotencyKey !== '') {
    if (!isValidIdempotencyKey(input.idempotencyKey)) {
      errors.idempotencyKey = 'Idempotency key must be 8–128 alphanumeric, dot, dash, colon, or underscore characters.';
    } else {
      idempotencyKey = (input.idempotencyKey as string).trim();
    }
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    errors: {},
    value: {
      audience,
      recipientCount,
      message,
      segments: calculateSmsSegments(message),
      ...(idempotencyKey ? { idempotencyKey } : {}),
    },
  };
}

export function validateAwardDefinition(input: {
  name?: unknown;
  category?: unknown;
  description?: unknown;
}): ValidationResult<{
  name: string;
  category: AwardCategory;
  description?: string;
}> {
  const errors: Record<string, string> = {};
  const name = sanitizePlainText(input.name, 120);
  if (name.length < 3) errors.name = 'Enter an award name (at least 3 characters).';
  const category =
    typeof input.category === 'string' &&
    (AWARD_CATEGORIES as readonly string[]).includes(input.category)
      ? (input.category as AwardCategory)
      : 'academic_excellence';
  const description = sanitizePlainText(input.description, 255);
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    errors: {},
    value: {
      name,
      category,
      ...(description ? { description } : {}),
    },
  };
}

export function validateIssueCertificate(input: {
  studentId?: unknown;
  termId?: unknown;
  awardId?: unknown;
  title?: unknown;
  category?: unknown;
  citation?: unknown;
}): ValidationResult<{
  studentId: string;
  termId: string;
  awardId?: string;
  title: string;
  category: AwardCategory;
  citation?: string;
}> {
  const errors: Record<string, string> = {};
  if (!isValidUuid(input.studentId)) errors.studentId = 'Select a valid student.';
  if (!isValidUuid(input.termId)) errors.termId = 'Select a valid term.';
  const title = sanitizePlainText(input.title, 140);
  if (title.length < 3) errors.title = 'Enter a certificate title.';
  const category =
    typeof input.category === 'string' &&
    (AWARD_CATEGORIES as readonly string[]).includes(input.category)
      ? (input.category as AwardCategory)
      : 'academic_excellence';
  const awardId = isValidUuid(input.awardId) ? (input.awardId as string).trim() : undefined;
  const citation = sanitizePlainText(input.citation, 500);

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    errors: {},
    value: {
      studentId: (input.studentId as string).trim(),
      termId: (input.termId as string).trim(),
      ...(awardId ? { awardId } : {}),
      title,
      category,
      ...(citation ? { citation } : {}),
    },
  };
}
