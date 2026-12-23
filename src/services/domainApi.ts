import type {
  AcademicTermDto,
  AcademicYearDto,
  ClassSubjectAssignmentDto,
  ExamDto,
  ExamScoreDto,
  ExamStatus,
  FeeItemDto,
  FeePaymentDto,
  GradingScaleBandDto,
  GuardianDto,
  ReportCardDto,
  SchoolClassDto,
  SchoolSubscriptionDto,
  StudentDto,
  StudentFeeInvoiceDto,
  StudentGuardianLinkDto,
  SubjectDto,
  SubscriptionPlanDto,
  SubscriptionStatus,
  TeacherProfileDto,
} from '../shared/domainTypes.ts';
import type {
  AcademicTermInput,
  AcademicYearInput,
  AssignSubscriptionInput,
  ExamInput,
  FeeItemInput,
  GuardianInput,
  RecordPaymentInput,
  SchoolClassInput,
  ScoreEntryItem,
  StudentInput,
  SubjectInput,
  SubscriptionPlanInput,
  TeacherProfileInput,
} from '../shared/domainValidation.ts';
import type { ApiErrorPayload } from '../shared/types.ts';
import { ApiClientError } from './apiClient.ts';

async function reqJson<T>(path: string, token: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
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

export const domainApi = {
  // Phase 3 — Academics
  async listYears(token: string): Promise<AcademicYearDto[]> {
    return (await reqJson<{ data: AcademicYearDto[] }>('/api/v1/classes/years', token)).data;
  },
  async createYear(token: string, input: AcademicYearInput): Promise<AcademicYearDto> {
    return (
      await reqJson<{ data: AcademicYearDto }>('/api/v1/classes/years', token, {
        method: 'POST',
        body: JSON.stringify(input),
      })
    ).data;
  },
  async listTerms(token: string): Promise<AcademicTermDto[]> {
    return (await reqJson<{ data: AcademicTermDto[] }>('/api/v1/classes/terms', token)).data;
  },
  async createTerm(token: string, input: AcademicTermInput): Promise<AcademicTermDto> {
    return (
      await reqJson<{ data: AcademicTermDto }>('/api/v1/classes/terms', token, {
        method: 'POST',
        body: JSON.stringify(input),
      })
    ).data;
  },
  async listClasses(token: string): Promise<SchoolClassDto[]> {
    return (await reqJson<{ data: SchoolClassDto[] }>('/api/v1/classes/classes', token)).data;
  },
  async createClass(token: string, input: SchoolClassInput): Promise<SchoolClassDto> {
    return (
      await reqJson<{ data: SchoolClassDto }>('/api/v1/classes/classes', token, {
        method: 'POST',
        body: JSON.stringify(input),
      })
    ).data;
  },
  async listSubjects(token: string): Promise<SubjectDto[]> {
    return (await reqJson<{ data: SubjectDto[] }>('/api/v1/classes/subjects', token)).data;
  },
  async createSubject(token: string, input: SubjectInput): Promise<SubjectDto> {
    return (
      await reqJson<{ data: SubjectDto }>('/api/v1/classes/subjects', token, {
        method: 'POST',
        body: JSON.stringify(input),
      })
    ).data;
  },
  async listAssignments(token: string): Promise<ClassSubjectAssignmentDto[]> {
    return (
      await reqJson<{ data: ClassSubjectAssignmentDto[] }>('/api/v1/classes/assignments', token)
    ).data;
  },
  async createAssignment(
    token: string,
    input: { classId: string; subjectId: string; teacherId: string },
  ): Promise<ClassSubjectAssignmentDto> {
    return (
      await reqJson<{ data: ClassSubjectAssignmentDto }>('/api/v1/classes/assignments', token, {
        method: 'POST',
        body: JSON.stringify(input),
      })
    ).data;
  },

  // Phase 3 — People
  async listStudents(token: string, classId?: string): Promise<StudentDto[]> {
    const qs = classId ? `?classId=${encodeURIComponent(classId)}` : '';
    return (await reqJson<{ data: StudentDto[] }>(`/api/v1/students${qs}`, token)).data;
  },
  async createStudent(token: string, input: StudentInput): Promise<StudentDto> {
    return (
      await reqJson<{ data: StudentDto }>('/api/v1/students', token, {
        method: 'POST',
        body: JSON.stringify(input),
      })
    ).data;
  },
  async listTeachers(token: string): Promise<TeacherProfileDto[]> {
    return (await reqJson<{ data: TeacherProfileDto[] }>('/api/v1/teachers', token)).data;
  },
  async createTeacher(token: string, input: TeacherProfileInput): Promise<TeacherProfileDto> {
    return (
      await reqJson<{ data: TeacherProfileDto }>('/api/v1/teachers', token, {
        method: 'POST',
        body: JSON.stringify(input),
      })
    ).data;
  },
  async listGuardians(token: string): Promise<GuardianDto[]> {
    return (await reqJson<{ data: GuardianDto[] }>('/api/v1/parents', token)).data;
  },
  async createGuardian(token: string, input: GuardianInput): Promise<GuardianDto> {
    return (
      await reqJson<{ data: GuardianDto }>('/api/v1/parents', token, {
        method: 'POST',
        body: JSON.stringify(input),
      })
    ).data;
  },
  async listGuardianLinks(token: string): Promise<StudentGuardianLinkDto[]> {
    return (await reqJson<{ data: StudentGuardianLinkDto[] }>('/api/v1/parents/links', token))
      .data;
  },
  async linkGuardian(
    token: string,
    input: { studentId: string; guardianId: string; relationship: string; isPrimary?: boolean },
  ): Promise<StudentGuardianLinkDto> {
    return (
      await reqJson<{ data: StudentGuardianLinkDto }>('/api/v1/parents/links', token, {
        method: 'POST',
        body: JSON.stringify(input),
      })
    ).data;
  },
  async listMyChildren(token: string): Promise<StudentDto[]> {
    return (await reqJson<{ data: StudentDto[] }>('/api/v1/parents/my-children', token)).data;
  },

  // Phase 4 — Exams & Report Cards
  async listGradingScale(token: string): Promise<GradingScaleBandDto[]> {
    return (
      await reqJson<{ data: GradingScaleBandDto[] }>('/api/v1/exams/grading-scale', token)
    ).data;
  },
  async listExams(token: string): Promise<ExamDto[]> {
    return (await reqJson<{ data: ExamDto[] }>('/api/v1/exams', token)).data;
  },
  async createExam(token: string, input: ExamInput): Promise<ExamDto> {
    return (
      await reqJson<{ data: ExamDto }>('/api/v1/exams', token, {
        method: 'POST',
        body: JSON.stringify(input),
      })
    ).data;
  },
  async updateExamStatus(token: string, examId: string, status: ExamStatus): Promise<ExamDto> {
    return (
      await reqJson<{ data: ExamDto }>(`/api/v1/exams/${encodeURIComponent(examId)}/status`, token, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      })
    ).data;
  },
  async listScores(token: string, examId: string): Promise<ExamScoreDto[]> {
    return (
      await reqJson<{ data: ExamScoreDto[] }>(
        `/api/v1/exams/${encodeURIComponent(examId)}/scores`,
        token,
      )
    ).data;
  },
  async saveScore(token: string, examId: string, input: ScoreEntryItem): Promise<ExamScoreDto> {
    return (
      await reqJson<{ data: ExamScoreDto }>(
        `/api/v1/exams/${encodeURIComponent(examId)}/scores`,
        token,
        {
          method: 'POST',
          body: JSON.stringify(input),
        },
      )
    ).data;
  },
  async getReportCard(token: string, studentId: string, termId: string): Promise<ReportCardDto> {
    return (
      await reqJson<{ data: ReportCardDto }>(
        `/api/v1/report-cards/student/${encodeURIComponent(studentId)}/term/${encodeURIComponent(termId)}`,
        token,
      )
    ).data;
  },
  async saveReportRemarks(
    token: string,
    studentId: string,
    termId: string,
    input: { classTeacherRemark?: string; headteacherRemark?: string; nextTermBegins?: string },
  ): Promise<void> {
    await reqJson<{ ok: boolean }>(
      `/api/v1/report-cards/student/${encodeURIComponent(studentId)}/term/${encodeURIComponent(termId)}/remarks`,
      token,
      {
        method: 'PUT',
        body: JSON.stringify(input),
      },
    );
  },

  // Phase 5 — Fees & Payments (GHS)
  async listFeeItems(token: string): Promise<FeeItemDto[]> {
    return (await reqJson<{ data: FeeItemDto[] }>('/api/v1/fees/items', token)).data;
  },
  async createFeeItem(token: string, input: FeeItemInput): Promise<FeeItemDto> {
    return (
      await reqJson<{ data: FeeItemDto }>('/api/v1/fees/items', token, {
        method: 'POST',
        body: JSON.stringify(input),
      })
    ).data;
  },
  async listInvoices(token: string): Promise<StudentFeeInvoiceDto[]> {
    return (await reqJson<{ data: StudentFeeInvoiceDto[] }>('/api/v1/fees/invoices', token)).data;
  },
  async listMyInvoices(token: string): Promise<StudentFeeInvoiceDto[]> {
    return (await reqJson<{ data: StudentFeeInvoiceDto[] }>('/api/v1/fees/my-invoices', token))
      .data;
  },
  async generateInvoices(
    token: string,
    termId: string,
    dueDate?: string,
  ): Promise<StudentFeeInvoiceDto[]> {
    return (
      await reqJson<{ data: StudentFeeInvoiceDto[] }>('/api/v1/fees/invoices/generate', token, {
        method: 'POST',
        body: JSON.stringify({ termId, ...(dueDate ? { dueDate } : {}) }),
      })
    ).data;
  },
  async listPayments(token: string): Promise<FeePaymentDto[]> {
    return (await reqJson<{ data: FeePaymentDto[] }>('/api/v1/fees/payments', token)).data;
  },
  async recordPayment(token: string, input: RecordPaymentInput): Promise<FeePaymentDto> {
    return (
      await reqJson<{ data: FeePaymentDto }>('/api/v1/fees/payments', token, {
        method: 'POST',
        body: JSON.stringify(input),
      })
    ).data;
  },
  async reversePayment(
    token: string,
    paymentId: string,
    reason: string,
  ): Promise<FeePaymentDto> {
    return (
      await reqJson<{ data: FeePaymentDto }>(
        `/api/v1/fees/payments/${encodeURIComponent(paymentId)}/reverse`,
        token,
        {
          method: 'POST',
          body: JSON.stringify({ reason }),
        },
      )
    ).data;
  },

  // Phase 5 — Subscriptions
  async listSubscriptionPlans(token: string): Promise<SubscriptionPlanDto[]> {
    return (await reqJson<{ data: SubscriptionPlanDto[] }>('/api/v1/subscriptions/plans', token))
      .data;
  },
  async createSubscriptionPlan(
    token: string,
    input: SubscriptionPlanInput,
  ): Promise<SubscriptionPlanDto> {
    return (
      await reqJson<{ data: SubscriptionPlanDto }>('/api/v1/subscriptions/plans', token, {
        method: 'POST',
        body: JSON.stringify(input),
      })
    ).data;
  },
  async listAllSubscriptions(token: string): Promise<SchoolSubscriptionDto[]> {
    return (
      await reqJson<{ data: SchoolSubscriptionDto[] }>('/api/v1/subscriptions/schools', token)
    ).data;
  },
  async listMySchoolSubscriptions(token: string): Promise<SchoolSubscriptionDto[]> {
    return (
      await reqJson<{ data: SchoolSubscriptionDto[] }>('/api/v1/subscriptions/my-school', token)
    ).data;
  },
  async assignSubscription(
    token: string,
    input: AssignSubscriptionInput,
  ): Promise<SchoolSubscriptionDto> {
    return (
      await reqJson<{ data: SchoolSubscriptionDto }>('/api/v1/subscriptions/schools', token, {
        method: 'POST',
        body: JSON.stringify(input),
      })
    ).data;
  },
  async updateSubscriptionStatus(
    token: string,
    subscriptionId: string,
    status: SubscriptionStatus,
  ): Promise<SchoolSubscriptionDto> {
    return (
      await reqJson<{ data: SchoolSubscriptionDto }>(
        `/api/v1/subscriptions/schools/${encodeURIComponent(subscriptionId)}/status`,
        token,
        {
          method: 'PATCH',
          body: JSON.stringify({ status }),
        },
      )
    ).data;
  },
};
