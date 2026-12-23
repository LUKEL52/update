/**
 * Shared Phase 6 domain types (Communications, SMS Usage & Billing, Certificates & Awards).
 */

export type NoticeAudience = 'all' | 'parents' | 'teachers' | 'class';
export type NoticeCategory = 'announcement' | 'exam_notice' | 'fee_reminder' | 'general';
export type NoticeStatus = 'draft' | 'published' | 'archived';

export interface NoticeDto {
  id: string;
  schoolId: string;
  title: string;
  body: string;
  category: NoticeCategory;
  audience: NoticeAudience;
  targetClassId: string | null;
  targetClassName?: string | null;
  status: NoticeStatus;
  publishedAt: string | null;
  createdByUserId: string;
  createdAt: string;
}

export type SmsTransactionType = 'top_up' | 'usage_debit' | 'refund';
export type SmsDispatchStatus =
  | 'queued'
  | 'queued_no_gateway'
  | 'accepted_by_provider'
  | 'sent'
  | 'delivered'
  | 'failed'
  | 'unknown_pending';

export interface SmsWalletDto {
  id: string;
  schoolId: string;
  schoolName?: string;
  schoolCode?: string;
  senderId: string | null;
  creditBalance: number;
  unitCostGhs: number;
  updatedAt: string;
}

export interface SmsTransactionDto {
  id: string;
  schoolId: string;
  walletId: string;
  type: SmsTransactionType;
  credits: number;
  amountGhs: number;
  reference: string | null;
  idempotencyKey?: string | null;
  notes: string | null;
  recordedByUserId: string;
  createdAt: string;
}

export interface SmsDispatchLogDto {
  id: string;
  schoolId: string;
  walletId: string;
  idempotencyKey?: string | null;
  audience: NoticeAudience;
  recipientCount: number;
  segments: number;
  creditsUsed: number;
  unitCostGhs: number;
  totalCostGhs: number;
  messagePreview: string;
  senderId: string | null;
  status: SmsDispatchStatus;
  providerName: string;
  providerMessageId?: string | null;
  providerErrorCode?: string | null;
  providerNote: string | null;
  providerMetadata?: Record<string, string | number | boolean | null> | null;
  reconciledAt?: string | null;
  createdByUserId: string;
  createdAt: string;
  updatedAt?: string;
}

export interface SmsTemplateDto {
  key: string;
  name: string;
  category: NoticeCategory;
  description: string;
  placeholders: string[];
  body: string;
}

export interface MonthlySmsBillingRecordDto {
  schoolId: string;
  schoolName?: string;
  schoolCode?: string;
  month: string;
  batchCount: number;
  recipientsCount: number;
  deliveredCount: number;
  sentCount: number;
  acceptedCount: number;
  queuedCount: number;
  failedCount: number;
  pendingCount: number;
  creditsDebited: number;
  creditsRefunded: number;
  netCreditsUsed: number;
  totalCostGhs: number;
  topUpCredits: number;
  topUpAmountGhs: number;
}

export type SmsGatewayReadinessStatus =
  | 'unconfigured'
  | 'awaiting_sender_approval'
  | 'live_configured'
  | 'unverified_provider';

export interface SmsGatewayStatusDto {
  provider: string;
  configured: boolean;
  senderId: string | null;
  senderIdApproved: boolean;
  webhooksSupported: boolean;
  webhookEndpoint: string;
  readiness: SmsGatewayReadinessStatus;
  note: string;
}

export type AwardCategory =
  | 'academic_excellence'
  | 'most_improved'
  | 'subject_award'
  | 'leadership'
  | 'graduation'
  | 'special_honour';

export type CertificateStatus = 'issued' | 'revoked';

export interface AwardDefinitionDto {
  id: string;
  schoolId: string;
  name: string;
  category: AwardCategory;
  description: string | null;
  createdAt: string;
}

export interface StudentCertificateDto {
  id: string;
  schoolId: string;
  schoolName?: string;
  studentId: string;
  studentName?: string;
  admissionNumber?: string;
  termId: string;
  termName?: string;
  academicYearLabel?: string;
  awardId: string | null;
  awardName?: string | null;
  certificateNumber: string;
  title: string;
  category: AwardCategory;
  citation: string | null;
  status: CertificateStatus;
  issuedAt: string;
  issuedByUserId: string;
  revokedAt: string | null;
  revocationReason: string | null;
}
