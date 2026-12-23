import type {
  AwardCategory,
  AwardDefinitionDto,
  MonthlySmsBillingRecordDto,
  NoticeAudience,
  NoticeCategory,
  NoticeDto,
  NoticeStatus,
  SmsDispatchLogDto,
  SmsGatewayStatusDto,
  SmsTemplateDto,
  SmsTransactionDto,
  SmsWalletDto,
  StudentCertificateDto,
} from '../shared/phase6Types.ts';
import type { ApiErrorPayload } from '../shared/types.ts';
import { ApiClientError } from './apiClient.ts';

async function apiRequest<T>(
  path: string,
  options: { method?: string; token: string; body?: unknown },
): Promise<T> {
  const response = await fetch(path, {
    method: options.method ?? 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${options.token}`,
      ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });

  const text = await response.text();
  let parsed: unknown = null;
  if (text.length > 0) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    const errPayload = parsed as ApiErrorPayload | null;
    throw new ApiClientError(
      response.status,
      errPayload?.error?.code ?? 'REQUEST_FAILED',
      errPayload?.error?.message ?? `Request failed with status ${response.status}.`,
      errPayload?.error?.fields,
    );
  }

  return parsed as T;
}

export const phase6Api = {
  // Communications & Notices
  async listNotices(token: string) {
    return (await apiRequest<{ data: NoticeDto[] }>('/api/v1/communications', { token })).data;
  },
  async listMyNotices(token: string) {
    return (await apiRequest<{ data: NoticeDto[] }>('/api/v1/communications/my-notices', { token }))
      .data;
  },
  async createNotice(
    token: string,
    payload: {
      title: string;
      body: string;
      category: NoticeCategory;
      audience: NoticeAudience;
      targetClassId?: string;
      publishNow?: boolean;
    },
  ) {
    return (
      await apiRequest<{ data: NoticeDto }>('/api/v1/communications', {
        method: 'POST',
        token,
        body: payload,
      })
    ).data;
  },
  async updateNoticeStatus(token: string, noticeId: string, status: NoticeStatus) {
    return (
      await apiRequest<{ data: NoticeDto }>(`/api/v1/communications/${noticeId}/status`, {
        method: 'PATCH',
        token,
        body: { status },
      })
    ).data;
  },

  // SMS Wallets, Top-ups & Usage Logs
  async listAllSmsWallets(token: string) {
    return (await apiRequest<{ data: SmsWalletDto[] }>('/api/v1/sms/wallets', { token })).data;
  },
  async topUpSmsWallet(
    token: string,
    payload: {
      schoolId: string;
      credits: number;
      amountGhs: number;
      reference?: string;
      notes?: string;
      senderId?: string;
      unitCostGhs?: number;
    },
  ) {
    return (
      await apiRequest<{ data: { wallet: SmsWalletDto; transaction: SmsTransactionDto } }>(
        '/api/v1/sms/top-up',
        {
          method: 'POST',
          token,
          body: payload,
        },
      )
    ).data;
  },
  async getSmsTemplates(token: string) {
    return (await apiRequest<{ data: SmsTemplateDto[] }>('/api/v1/sms/templates', { token })).data;
  },
  async getPlatformMonthlySmsBilling(token: string) {
    return apiRequest<{ data: MonthlySmsBillingRecordDto[]; gatewayStatus: SmsGatewayStatusDto }>(
      '/api/v1/sms/monthly-billing/platform',
      { token },
    );
  },
  async getMyMonthlySmsBilling(token: string) {
    return (
      await apiRequest<{ data: MonthlySmsBillingRecordDto[] }>('/api/v1/sms/monthly-billing', {
        token,
      })
    ).data;
  },
  async getMySmsWallet(token: string) {
    return (
      await apiRequest<{
        data: {
          wallet: SmsWalletDto;
          transactions: SmsTransactionDto[];
          logs: SmsDispatchLogDto[];
          monthlyBilling?: MonthlySmsBillingRecordDto[];
          templates?: SmsTemplateDto[];
          gatewayConfigured: boolean;
          gatewayProvider: string | null;
          webhooksSupported?: boolean;
          gatewayStatus?: SmsGatewayStatusDto;
        };
      }>('/api/v1/sms/my-wallet', { token })
    ).data;
  },
  async dispatchSmsBatch(
    token: string,
    payload: {
      audience: NoticeAudience;
      recipientCount: number;
      recipients?: string[];
      message: string;
      templateKey?: string;
      sandbox?: boolean;
      idempotencyKey?: string;
    },
  ) {
    return (
      await apiRequest<{
        data: { wallet: SmsWalletDto; log: SmsDispatchLogDto; deduplicated?: boolean };
      }>('/api/v1/sms/dispatch', {
        method: 'POST',
        token,
        body: payload,
      })
    ).data;
  },

  // Awards & Certificates
  async listAwards(token: string) {
    return (
      await apiRequest<{ data: AwardDefinitionDto[] }>('/api/v1/certificates/awards', { token })
    ).data;
  },
  async createAward(
    token: string,
    payload: { name: string; category: AwardCategory; description?: string },
  ) {
    return (
      await apiRequest<{ data: AwardDefinitionDto }>('/api/v1/certificates/awards', {
        method: 'POST',
        token,
        body: payload,
      })
    ).data;
  },
  async listCertificates(token: string, studentId?: string) {
    const qs = studentId ? `?studentId=${encodeURIComponent(studentId)}` : '';
    return (
      await apiRequest<{ data: StudentCertificateDto[] }>(`/api/v1/certificates${qs}`, { token })
    ).data;
  },
  async listMyCertificates(token: string) {
    return (
      await apiRequest<{ data: StudentCertificateDto[] }>('/api/v1/certificates/my-certificates', {
        token,
      })
    ).data;
  },
  async issueCertificate(
    token: string,
    payload: {
      studentId: string;
      termId: string;
      awardId?: string;
      title: string;
      category: AwardCategory;
      citation?: string;
    },
  ) {
    return (
      await apiRequest<{ data: StudentCertificateDto }>('/api/v1/certificates', {
        method: 'POST',
        token,
        body: payload,
      })
    ).data;
  },
  async revokeCertificate(token: string, certificateId: string, reason: string) {
    return (
      await apiRequest<{ data: StudentCertificateDto }>(
        `/api/v1/certificates/${certificateId}/revoke`,
        {
          method: 'POST',
          token,
          body: { reason },
        },
      )
    ).data;
  },
};
