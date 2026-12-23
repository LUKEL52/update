import type {
  AwardCategory,
  NoticeAudience,
  NoticeCategory,
  NoticeStatus,
  SmsDispatchStatus,
  SmsTemplateDto,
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

/**
 * Valid Ghanaian mobile/network prefixes under Ghana NCA numbering allocations.
 */
const GHANA_MOBILE_PREFIXES = new Set([
  '20', // Telecel (Vodafone)
  '23', // Glo
  '24', // MTN
  '25', // MTN
  '26', // AT (AirtelTigo)
  '27', // AT (AirtelTigo)
  '28', // Expresso
  '50', // Telecel (Vodafone)
  '53', // MTN
  '54', // MTN
  '55', // MTN
  '56', // AT (AirtelTigo)
  '57', // AT (AirtelTigo)
  '59', // MTN
]);

/**
 * Normalizes a Ghanaian phone number into Arkesel API v2 format (`233XXXXXXXXX`).
 * Accepts `0241234567`, `+233241234567`, `233241234567`, with optional spaces/dashes/parens.
 * Returns null if the number is not a valid Ghanaian mobile number.
 */
export function normalizeGhanaPhone(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/[\s\-().]/g, '');
  if (!cleaned) return null;

  let localNine: string | null = null;
  if (/^\+233\d{9}$/.test(cleaned)) {
    localNine = cleaned.slice(4);
  } else if (/^233\d{9}$/.test(cleaned)) {
    localNine = cleaned.slice(3);
  } else if (/^0\d{9}$/.test(cleaned)) {
    localNine = cleaned.slice(1);
  } else {
    return null;
  }

  const prefix = localNine.slice(0, 2);
  if (!GHANA_MOBILE_PREFIXES.has(prefix)) {
    return null;
  }
  return `233${localNine}`;
}

export function validateGhanaPhoneList(rawInput: string | string[]): {
  valid: string[];
  invalid: string[];
} {
  const tokens = Array.isArray(rawInput)
    ? rawInput.map((item) => String(item ?? '').trim()).filter(Boolean)
    : rawInput
        .split(/[\n,;]+/)
        .map((item) => item.trim())
        .filter(Boolean);

  const seen = new Set<string>();
  const valid: string[] = [];
  const invalid: string[] = [];

  for (const token of tokens) {
    const normalized = normalizeGhanaPhone(token);
    if (!normalized) {
      invalid.push(token.slice(0, 32));
    } else if (!seen.has(normalized)) {
      seen.add(normalized);
      valid.push(normalized);
    }
  }

  return { valid, invalid };
}

/**
 * Reusable EDUVO SMS templates using Arkesel `%placeholder%` template syntax.
 */
export const SMS_TEMPLATES: readonly SmsTemplateDto[] = [
  {
    key: 'fee_reminder',
    name: 'Fee Payment Reminder',
    category: 'fee_reminder',
    description: 'Remind parents/guardians of an outstanding term fee balance.',
    placeholders: ['school_name', 'student_name', 'amount_ghs', 'term'],
    body: '%school_name%: Reminder that %term% fees of GHS %amount_ghs% remain due for %student_name%. Thank you.',
  },
  {
    key: 'exam_notice',
    name: 'Examination Schedule Notice',
    category: 'exam_notice',
    description: 'Notify parents and students when term examinations begin.',
    placeholders: ['school_name', 'term', 'date'],
    body: '%school_name%: %term% examinations begin on %date%. Please ensure students are well prepared and punctual.',
  },
  {
    key: 'report_card_ready',
    name: 'Terminal Report Published',
    category: 'announcement',
    description: 'Inform guardians that terminal report cards are published.',
    placeholders: ['school_name', 'student_name', 'term'],
    body: '%school_name%: The %term% terminal report card for %student_name% is now ready in the EDUVO Parent Portal.',
  },
  {
    key: 'pta_meeting',
    name: 'PTA Meeting Invitation',
    category: 'announcement',
    description: 'Invite parents and guardians to an upcoming PTA meeting.',
    placeholders: ['school_name', 'date', 'time', 'venue'],
    body: '%school_name%: You are invited to our PTA meeting on %date% at %time% (%venue%). Your presence is valued.',
  },
  {
    key: 'school_announcement',
    name: 'General Announcement',
    category: 'general',
    description: 'Short general notice prefixed with the school name.',
    placeholders: ['school_name', 'message'],
    body: '%school_name%: %message%',
  },
];

export function findSmsTemplate(key: string | null | undefined): SmsTemplateDto | null {
  if (!key) return null;
  return SMS_TEMPLATES.find((t) => t.key === key) ?? null;
}

export function renderSmsTemplate(
  templateBody: string,
  variables: Record<string, unknown> = {},
): string {
  const rendered = templateBody.replace(/%([a-zA-Z0-9_]+)%/g, (_match, key: string) => {
    const raw = variables[key];
    if (typeof raw === 'string') return sanitizePlainText(raw, 160);
    if (typeof raw === 'number' && Number.isFinite(raw)) return String(raw);
    return `%${key}%`;
  });
  return sanitizePlainText(rendered, 480);
}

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

export const SMS_DISPATCH_STATUSES: readonly SmsDispatchStatus[] = [
  'queued',
  'queued_no_gateway',
  'accepted_by_provider',
  'sent',
  'delivered',
  'failed',
  'unknown_pending',
];

export const SMS_DISPATCH_STATUS_LABELS: Record<SmsDispatchStatus, string> = {
  queued: 'Queued',
  queued_no_gateway: 'Queued (no gateway)',
  accepted_by_provider: 'Accepted by provider',
  sent: 'Sent',
  delivered: 'Delivered',
  failed: 'Failed',
  unknown_pending: 'Pending verification',
};

export function isValidSmsDispatchStatus(v: unknown): v is SmsDispatchStatus {
  return typeof v === 'string' && (SMS_DISPATCH_STATUSES as readonly string[]).includes(v);
}

const IDEMPOTENCY_KEY_REGEX = /^[a-zA-Z0-9._:-]{8,128}$/;

export function isValidIdempotencyKey(v: unknown): v is string {
  return typeof v === 'string' && IDEMPOTENCY_KEY_REGEX.test(v.trim());
}

export function validateSmsDispatch(input: {
  audience?: unknown;
  recipientCount?: unknown;
  recipients?: unknown;
  message?: unknown;
  templateKey?: unknown;
  templateVariables?: unknown;
  sandbox?: unknown;
  idempotencyKey?: unknown;
}): ValidationResult<{
  audience: NoticeAudience;
  recipientCount: number;
  recipients?: string[];
  message: string;
  segments: number;
  templateKey?: string;
  sandbox?: boolean;
  idempotencyKey?: string;
}> {
  const errors: Record<string, string> = {};
  const audience = isValidNoticeAudience(input.audience) ? input.audience : 'parents';

  let recipients: string[] | undefined;
  if (input.recipients !== undefined && input.recipients !== null) {
    const hasContent = Array.isArray(input.recipients)
      ? input.recipients.length > 0
      : typeof input.recipients === 'string' && input.recipients.trim().length > 0;
    if (hasContent) {
      const checked = validateGhanaPhoneList(
        Array.isArray(input.recipients)
          ? input.recipients.map((v) => String(v))
          : String(input.recipients),
      );
      if (checked.invalid.length > 0) {
        const preview = checked.invalid.slice(0, 3).join(', ');
        errors.recipients = `Invalid Ghanaian phone number(s): ${preview}${checked.invalid.length > 3 ? '…' : ''}. Use formats like 0241234567 or +233241234567.`;
      } else if (checked.valid.length === 0) {
        errors.recipients = 'Provide at least one valid Ghanaian phone number.';
      } else if (checked.valid.length > 10000) {
        errors.recipients = 'Arkesel supports up to 10,000 recipients per single batch.';
      } else {
        recipients = checked.valid;
      }
    }
  }

  const recipientCount = recipients ? recipients.length : Number(input.recipientCount);
  if (!Number.isInteger(recipientCount) || recipientCount <= 0 || recipientCount > 50000) {
    if (!errors.recipients) {
      errors.recipientCount = 'Enter a valid recipient count between 1 and 50,000.';
    }
  }

  let templateKey: string | undefined;
  let messageSource = input.message;
  if (typeof input.templateKey === 'string' && input.templateKey.trim().length > 0) {
    const tpl = findSmsTemplate(input.templateKey.trim());
    if (!tpl) {
      errors.templateKey = 'Unknown SMS message template.';
    } else {
      templateKey = tpl.key;
      const vars =
        input.templateVariables &&
        typeof input.templateVariables === 'object' &&
        !Array.isArray(input.templateVariables)
          ? (input.templateVariables as Record<string, unknown>)
          : {};
      if (!messageSource || String(messageSource).trim().length === 0) {
        messageSource = renderSmsTemplate(tpl.body, vars);
      }
    }
  }

  const message = sanitizePlainText(messageSource, 480);
  if (message.length < 5) {
    errors.message = 'Enter an SMS message (at least 5 characters).';
  }

  let idempotencyKey: string | undefined;
  if (
    input.idempotencyKey !== undefined &&
    input.idempotencyKey !== null &&
    input.idempotencyKey !== ''
  ) {
    if (!isValidIdempotencyKey(input.idempotencyKey)) {
      errors.idempotencyKey =
        'Idempotency key must be 8–128 alphanumeric, dot, dash, colon, or underscore characters.';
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
      ...(recipients ? { recipients } : {}),
      message,
      segments: calculateSmsSegments(message),
      ...(templateKey ? { templateKey } : {}),
      ...(input.sandbox === true ? { sandbox: true } : {}),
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
