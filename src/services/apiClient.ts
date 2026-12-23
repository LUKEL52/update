import type {
  ApiErrorPayload,
  AuditLogDto,
  AuthSessionDto,
  AuthTokenResponse,
  BootstrapStatusDto,
  CommandCentreSummaryDto,
  DomainModuleSpec,
  HealthCheckResponse,
  MembershipStatus,
  Phase1ChecklistItem,
  RoleDefinition,
  SchoolMembershipWithUserDto,
  SchoolProfileDto,
  SchoolRecordDto,
  SchoolStatus,
  UserIdentityDto,
} from '../shared/types.ts';
import type {
  BootstrapAdminInput,
  CreateSchoolMembershipInput,
  LoginInput,
  SchoolDraftInput,
  SchoolSettingsInput,
  SchoolUpdateInput,
} from '../shared/validation.ts';

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly fields?: Record<string, string>;

  constructor(
    status: number,
    code: string,
    message: string,
    fields?: Record<string, string>,
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

async function requestJson<T>(
  path: string,
  init?: RequestInit,
  token?: string | null,
): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      Accept: 'application/json',
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init?.headers,
    },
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

export const apiClient = {
  getHealth(): Promise<HealthCheckResponse> {
    return requestJson<HealthCheckResponse>('/api/health');
  },
  async getModules(): Promise<DomainModuleSpec[]> {
    const res = await requestJson<{ data: DomainModuleSpec[] }>('/api/v1/architecture/modules');
    return res.data;
  },
  async getRoles(): Promise<RoleDefinition[]> {
    const res = await requestJson<{ data: RoleDefinition[] }>('/api/v1/architecture/roles');
    return res.data;
  },
  async getPhase1Checklist(): Promise<Phase1ChecklistItem[]> {
    const res = await requestJson<{ data: Phase1ChecklistItem[] }>(
      '/api/v1/architecture/phase1-status',
    );
    return res.data;
  },

  // Phase 2 — Auth & session management
  getBootstrapStatus(): Promise<BootstrapStatusDto> {
    return requestJson<BootstrapStatusDto>('/api/v1/auth/bootstrap-status');
  },
  bootstrapAdmin(input: BootstrapAdminInput): Promise<AuthTokenResponse> {
    return requestJson<AuthTokenResponse>('/api/v1/auth/bootstrap-admin', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
  login(input: LoginInput): Promise<AuthTokenResponse> {
    return requestJson<AuthTokenResponse>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
  getMe(token: string): Promise<AuthSessionDto> {
    return requestJson<AuthSessionDto>('/api/v1/auth/me', undefined, token);
  },
  switchMembership(token: string, membershipId: string): Promise<AuthSessionDto> {
    return requestJson<AuthSessionDto>(
      '/api/v1/auth/switch-membership',
      {
        method: 'POST',
        body: JSON.stringify({ membershipId }),
      },
      token,
    );
  },
  async logout(token: string): Promise<void> {
    await requestJson<{ ok: boolean }>('/api/v1/auth/logout', { method: 'POST' }, token);
  },
  async uploadMyAvatar(token: string, imageDataUrl: string): Promise<UserIdentityDto> {
    const res = await requestJson<{ data: UserIdentityDto }>(
      '/api/v1/auth/me/avatar',
      {
        method: 'POST',
        body: JSON.stringify({ imageDataUrl }),
      },
      token,
    );
    return res.data;
  },
  async removeMyAvatar(token: string): Promise<UserIdentityDto> {
    const res = await requestJson<{ data: UserIdentityDto }>(
      '/api/v1/auth/me/avatar',
      { method: 'DELETE' },
      token,
    );
    return res.data;
  },

  // Phase 2 & Platform Enhancements — Super Admin command centre, schools & memberships
  async getCommandCentre(token: string): Promise<CommandCentreSummaryDto> {
    const res = await requestJson<{ data: CommandCentreSummaryDto }>(
      '/api/v1/schools/command-centre',
      undefined,
      token,
    );
    return res.data;
  },
  async getSchoolProfile(token: string, schoolId: string): Promise<SchoolProfileDto> {
    const res = await requestJson<{ data: SchoolProfileDto }>(
      `/api/v1/schools/${encodeURIComponent(schoolId)}/profile`,
      undefined,
      token,
    );
    return res.data;
  },
  async listSchools(token: string): Promise<SchoolRecordDto[]> {
    const res = await requestJson<{ data: SchoolRecordDto[] }>('/api/v1/schools', undefined, token);
    return res.data;
  },
  async onboardSchool(token: string, input: SchoolDraftInput): Promise<SchoolRecordDto> {
    const res = await requestJson<{ data: SchoolRecordDto }>(
      '/api/v1/schools',
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
      token,
    );
    return res.data;
  },
  async updatePlatformSchool(
    token: string,
    schoolId: string,
    input: SchoolUpdateInput,
  ): Promise<SchoolRecordDto> {
    const res = await requestJson<{ data: SchoolRecordDto }>(
      `/api/v1/schools/${encodeURIComponent(schoolId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(input),
      },
      token,
    );
    return res.data;
  },
  async uploadSchoolLogo(
    token: string,
    schoolId: string,
    logoDataUrl: string,
  ): Promise<SchoolRecordDto> {
    const res = await requestJson<{ data: SchoolRecordDto }>(
      `/api/v1/schools/${encodeURIComponent(schoolId)}/logo`,
      {
        method: 'POST',
        body: JSON.stringify({ logoDataUrl }),
      },
      token,
    );
    return res.data;
  },
  async removeSchoolLogo(token: string, schoolId: string): Promise<SchoolRecordDto> {
    const res = await requestJson<{ data: SchoolRecordDto }>(
      `/api/v1/schools/${encodeURIComponent(schoolId)}/logo`,
      { method: 'DELETE' },
      token,
    );
    return res.data;
  },
  async updateSchoolStatus(
    token: string,
    schoolId: string,
    status: SchoolStatus,
  ): Promise<SchoolRecordDto> {
    const res = await requestJson<{ data: SchoolRecordDto }>(
      `/api/v1/schools/${encodeURIComponent(schoolId)}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      },
      token,
    );
    return res.data;
  },
  async listPlatformSchoolMemberships(
    token: string,
    schoolId: string,
  ): Promise<SchoolMembershipWithUserDto[]> {
    const res = await requestJson<{ data: SchoolMembershipWithUserDto[] }>(
      `/api/v1/schools/${encodeURIComponent(schoolId)}/memberships`,
      undefined,
      token,
    );
    return res.data;
  },
  async addPlatformSchoolMembership(
    token: string,
    schoolId: string,
    input: CreateSchoolMembershipInput,
  ): Promise<SchoolMembershipWithUserDto> {
    const res = await requestJson<{ data: SchoolMembershipWithUserDto }>(
      `/api/v1/schools/${encodeURIComponent(schoolId)}/memberships`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
      token,
    );
    return res.data;
  },

  // Phase 2 — Tenant-scoped School Administration
  async getSchoolSettings(token: string): Promise<SchoolRecordDto> {
    const res = await requestJson<{ data: SchoolRecordDto }>(
      '/api/v1/school/settings',
      undefined,
      token,
    );
    return res.data;
  },
  async updateSchoolSettings(
    token: string,
    input: SchoolSettingsInput,
  ): Promise<SchoolRecordDto> {
    const res = await requestJson<{ data: SchoolRecordDto }>(
      '/api/v1/school/settings',
      {
        method: 'PATCH',
        body: JSON.stringify(input),
      },
      token,
    );
    return res.data;
  },
  async listSchoolMemberships(token: string): Promise<SchoolMembershipWithUserDto[]> {
    const res = await requestJson<{ data: SchoolMembershipWithUserDto[] }>(
      '/api/v1/school/memberships',
      undefined,
      token,
    );
    return res.data;
  },
  async addSchoolMembership(
    token: string,
    input: CreateSchoolMembershipInput,
  ): Promise<SchoolMembershipWithUserDto> {
    const res = await requestJson<{ data: SchoolMembershipWithUserDto }>(
      '/api/v1/school/memberships',
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
      token,
    );
    return res.data;
  },
  async updateSchoolMembershipStatus(
    token: string,
    membershipId: string,
    status: MembershipStatus,
  ): Promise<SchoolMembershipWithUserDto> {
    const res = await requestJson<{ data: SchoolMembershipWithUserDto }>(
      `/api/v1/school/memberships/${encodeURIComponent(membershipId)}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      },
      token,
    );
    return res.data;
  },

  // Phase 2 — Audit logs
  async listPlatformAuditLogs(token: string, limit = 50): Promise<AuditLogDto[]> {
    const res = await requestJson<{ data: AuditLogDto[] }>(
      `/api/v1/audit-logs/platform?limit=${encodeURIComponent(String(limit))}`,
      undefined,
      token,
    );
    return res.data;
  },
  async listSchoolAuditLogs(token: string, limit = 50): Promise<AuditLogDto[]> {
    const res = await requestJson<{ data: AuditLogDto[] }>(
      `/api/v1/audit-logs/school?limit=${encodeURIComponent(String(limit))}`,
      undefined,
      token,
    );
    return res.data;
  },
};
