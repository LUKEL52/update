/**
 * Shared validation & grading calculation helpers for Phases 3, 4, and 5.
 */

import type {
  BillingCycle,
  ExamStatus,
  Gender,
  GradingScaleBandDto,
  PaymentMethod,
  StaffStatus,
  StudentStatus,
  SubscriptionStatus,
  TermName,
} from './domainTypes.ts';
import { isValidEmail, isValidUuid, sanitizePlainText, type ValidationResult } from './validation.ts';

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const VALID_TERMS: readonly TermName[] = ['term_1', 'term_2', 'term_3'];
const VALID_GENDERS: readonly Gender[] = ['female', 'male', 'other'];
const VALID_STUDENT_STATUSES: readonly StudentStatus[] = [
  'active',
  'graduated',
  'transferred',
  'withdrawn',
];
const VALID_STAFF_STATUSES: readonly StaffStatus[] = ['active', 'on_leave', 'inactive'];
const VALID_EXAM_STATUSES: readonly ExamStatus[] = ['draft', 'open', 'closed', 'published'];
const VALID_PAYMENT_METHODS: readonly PaymentMethod[] = [
  'cash',
  'mobile_money',
  'bank_transfer',
  'cheque',
];
const VALID_BILLING_CYCLES: readonly BillingCycle[] = ['termly', 'annual'];
const VALID_SUBSCRIPTION_STATUSES: readonly SubscriptionStatus[] = [
  'trial',
  'active',
  'past_due',
  'expired',
  'cancelled',
];

export function isValidIsoDate(value: unknown): value is string {
  return typeof value === 'string' && ISO_DATE_REGEX.test(value.trim());
}

export function isValidTermName(value: unknown): value is TermName {
  return typeof value === 'string' && VALID_TERMS.includes(value as TermName);
}

export function isValidExamStatus(value: unknown): value is ExamStatus {
  return typeof value === 'string' && VALID_EXAM_STATUSES.includes(value as ExamStatus);
}

export function isValidSubscriptionStatus(value: unknown): value is SubscriptionStatus {
  return (
    typeof value === 'string' &&
    VALID_SUBSCRIPTION_STATUSES.includes(value as SubscriptionStatus)
  );
}

export function formatGhs(amount: number): string {
  return `GHS ${amount.toLocaleString('en-GH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function roundMoney(amount: number): number {
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

export const DEFAULT_GHANA_GRADING_SCALE: ReadonlyArray<
  Omit<GradingScaleBandDto, 'id' | 'schoolId'>
> = [
  { label: '1', minScore: 80, maxScore: 100, gradePoint: 1, remark: 'Highest' },
  { label: '2', minScore: 70, maxScore: 79.99, gradePoint: 2, remark: 'Higher' },
  { label: '3', minScore: 65, maxScore: 69.99, gradePoint: 3, remark: 'High' },
  { label: '4', minScore: 60, maxScore: 64.99, gradePoint: 4, remark: 'High Average' },
  { label: '5', minScore: 55, maxScore: 59.99, gradePoint: 5, remark: 'Average' },
  { label: '6', minScore: 50, maxScore: 54.99, gradePoint: 6, remark: 'Low Average' },
  { label: '7', minScore: 45, maxScore: 49.99, gradePoint: 7, remark: 'Low' },
  { label: '8', minScore: 40, maxScore: 44.99, gradePoint: 8, remark: 'Lower' },
  { label: '9', minScore: 0, maxScore: 39.99, gradePoint: 9, remark: 'Lowest' },
];

export function computeGradeFromScale(
  totalScore: number,
  bands: ReadonlyArray<{ label: string; minScore: number; maxScore: number; remark: string }>,
): { gradeLabel: string; remark: string } {
  const effective = bands.length > 0 ? bands : DEFAULT_GHANA_GRADING_SCALE;
  const rounded = roundMoney(totalScore);
  const matched = effective.find((b) => rounded >= b.minScore && rounded <= b.maxScore);
  if (matched) {
    return { gradeLabel: matched.label, remark: matched.remark };
  }
  return { gradeLabel: '9', remark: 'Lowest' };
}

export interface AcademicYearInput {
  label: string;
  startDate: string;
  endDate: string;
  isCurrent?: boolean;
}

export function validateAcademicYear(
  input: Partial<AcademicYearInput>,
): ValidationResult<AcademicYearInput> {
  const errors: Record<string, string> = {};
  const label = sanitizePlainText(input.label, 32);
  if (label.length < 4) errors.label = 'Enter a label such as 2025/2026.';
  if (!isValidIsoDate(input.startDate)) errors.startDate = 'Enter a valid start date (YYYY-MM-DD).';
  if (!isValidIsoDate(input.endDate)) errors.endDate = 'Enter a valid end date (YYYY-MM-DD).';
  if (input.startDate && input.endDate && input.startDate >= input.endDate) {
    errors.endDate = 'End date must be after start date.';
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      label,
      startDate: input.startDate!.trim(),
      endDate: input.endDate!.trim(),
      isCurrent: Boolean(input.isCurrent),
    },
    errors: {},
  };
}

export interface AcademicTermInput {
  academicYearId: string;
  name: TermName;
  startDate: string;
  endDate: string;
  isCurrent?: boolean;
}

export function validateAcademicTerm(
  input: Partial<AcademicTermInput>,
): ValidationResult<AcademicTermInput> {
  const errors: Record<string, string> = {};
  if (!isValidUuid(input.academicYearId)) errors.academicYearId = 'Select a valid academic year.';
  if (!isValidTermName(input.name)) errors.name = 'Select term_1, term_2, or term_3.';
  if (!isValidIsoDate(input.startDate)) errors.startDate = 'Enter a valid start date (YYYY-MM-DD).';
  if (!isValidIsoDate(input.endDate)) errors.endDate = 'Enter a valid end date (YYYY-MM-DD).';
  if (input.startDate && input.endDate && input.startDate >= input.endDate) {
    errors.endDate = 'End date must be after start date.';
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      academicYearId: input.academicYearId!.trim(),
      name: input.name!,
      startDate: input.startDate!.trim(),
      endDate: input.endDate!.trim(),
      isCurrent: Boolean(input.isCurrent),
    },
    errors: {},
  };
}

export interface SchoolClassInput {
  name: string;
  level: string;
  stream?: string;
  capacity?: number;
}

export function validateSchoolClass(
  input: Partial<SchoolClassInput>,
): ValidationResult<SchoolClassInput> {
  const errors: Record<string, string> = {};
  const name = sanitizePlainText(input.name, 80);
  const level = sanitizePlainText(input.level, 40);
  const stream = sanitizePlainText(input.stream, 20);
  if (name.length < 2) errors.name = 'Enter a class name (e.g. JHS 1A).';
  if (level.length < 2) errors.level = 'Enter a level (e.g. JHS 1 or Primary 4).';
  let capacity: number | undefined;
  if (input.capacity !== undefined && input.capacity !== null && String(input.capacity) !== '') {
    const parsed = Number(input.capacity);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 500) {
      errors.capacity = 'Capacity must be a whole number between 1 and 500.';
    } else {
      capacity = parsed;
    }
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: { name, level, ...(stream ? { stream } : {}), ...(capacity ? { capacity } : {}) },
    errors: {},
  };
}

export interface SubjectInput {
  code: string;
  name: string;
  isCore?: boolean;
}

export function validateSubject(input: Partial<SubjectInput>): ValidationResult<SubjectInput> {
  const errors: Record<string, string> = {};
  const code = sanitizePlainText(input.code, 20).toUpperCase();
  const name = sanitizePlainText(input.name, 100);
  if (!/^[A-Z0-9-]{2,20}$/.test(code)) errors.code = 'Use 2–20 uppercase letters, digits, or hyphens.';
  if (name.length < 2) errors.name = 'Enter a subject name.';
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, value: { code, name, isCore: input.isCore ?? true }, errors: {} };
}

export interface TeacherProfileInput {
  staffCode: string;
  fullName: string;
  email?: string;
  phone?: string;
  qualification?: string;
  userId?: string;
  status?: StaffStatus;
}

export function validateTeacherProfile(
  input: Partial<TeacherProfileInput>,
): ValidationResult<TeacherProfileInput> {
  const errors: Record<string, string> = {};
  const staffCode = sanitizePlainText(input.staffCode, 32).toUpperCase();
  const fullName = sanitizePlainText(input.fullName, 150);
  const email = sanitizePlainText(input.email, 254).toLowerCase();
  const phone = sanitizePlainText(input.phone, 40);
  const qualification = sanitizePlainText(input.qualification, 120);
  const userId = sanitizePlainText(input.userId, 36);
  const status: StaffStatus =
    input.status && VALID_STAFF_STATUSES.includes(input.status) ? input.status : 'active';

  if (staffCode.length < 2) errors.staffCode = 'Enter a staff code (e.g. TCH-001).';
  if (fullName.length < 2) errors.fullName = 'Enter the teacher’s full name.';
  if (email && !isValidEmail(email)) errors.email = 'Enter a valid email address.';
  if (userId && !isValidUuid(userId)) errors.userId = 'Invalid linked user ID.';
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  return {
    ok: true,
    value: {
      staffCode,
      fullName,
      ...(email ? { email } : {}),
      ...(phone ? { phone } : {}),
      ...(qualification ? { qualification } : {}),
      ...(userId ? { userId } : {}),
      status,
    },
    errors: {},
  };
}

export interface StudentInput {
  admissionNumber: string;
  firstName: string;
  lastName: string;
  gender: Gender;
  dateOfBirth?: string;
  classId: string;
  house?: string;
  status?: StudentStatus;
}

export function validateStudent(input: Partial<StudentInput>): ValidationResult<StudentInput> {
  const errors: Record<string, string> = {};
  const admissionNumber = sanitizePlainText(input.admissionNumber, 32).toUpperCase();
  const firstName = sanitizePlainText(input.firstName, 80);
  const lastName = sanitizePlainText(input.lastName, 80);
  const house = sanitizePlainText(input.house, 60);
  const status: StudentStatus =
    input.status && VALID_STUDENT_STATUSES.includes(input.status) ? input.status : 'active';

  if (admissionNumber.length < 2) errors.admissionNumber = 'Enter an admission number.';
  if (firstName.length < 2) errors.firstName = 'Enter the student’s first name.';
  if (lastName.length < 2) errors.lastName = 'Enter the student’s last name.';
  if (!input.gender || !VALID_GENDERS.includes(input.gender)) {
    errors.gender = 'Select female, male, or other.';
  }
  if (input.dateOfBirth && !isValidIsoDate(input.dateOfBirth)) {
    errors.dateOfBirth = 'Use YYYY-MM-DD format.';
  }
  if (!isValidUuid(input.classId)) errors.classId = 'Select a valid class.';
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  return {
    ok: true,
    value: {
      admissionNumber,
      firstName,
      lastName,
      gender: input.gender!,
      ...(input.dateOfBirth ? { dateOfBirth: input.dateOfBirth.trim() } : {}),
      classId: input.classId!.trim(),
      ...(house ? { house } : {}),
      status,
    },
    errors: {},
  };
}

export interface GuardianInput {
  fullName: string;
  phone: string;
  email?: string;
  occupation?: string;
  userId?: string;
}

export function validateGuardian(input: Partial<GuardianInput>): ValidationResult<GuardianInput> {
  const errors: Record<string, string> = {};
  const fullName = sanitizePlainText(input.fullName, 150);
  const phone = sanitizePlainText(input.phone, 40);
  const email = sanitizePlainText(input.email, 254).toLowerCase();
  const occupation = sanitizePlainText(input.occupation, 100);
  const userId = sanitizePlainText(input.userId, 36);

  if (fullName.length < 2) errors.fullName = 'Enter the guardian’s full name.';
  if (phone.length < 7) errors.phone = 'Enter a valid contact phone number.';
  if (email && !isValidEmail(email)) errors.email = 'Enter a valid email address.';
  if (userId && !isValidUuid(userId)) errors.userId = 'Invalid linked user ID.';
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  return {
    ok: true,
    value: {
      fullName,
      phone,
      ...(email ? { email } : {}),
      ...(occupation ? { occupation } : {}),
      ...(userId ? { userId } : {}),
    },
    errors: {},
  };
}

export interface ExamInput {
  termId: string;
  classId: string;
  subjectId: string;
  title: string;
  caMaxScore?: number;
  examMaxScore?: number;
}

export function validateExam(input: Partial<ExamInput>): ValidationResult<ExamInput> {
  const errors: Record<string, string> = {};
  const title = sanitizePlainText(input.title, 120);
  const caMaxScore = input.caMaxScore === undefined ? 30 : Number(input.caMaxScore);
  const examMaxScore = input.examMaxScore === undefined ? 70 : Number(input.examMaxScore);

  if (!isValidUuid(input.termId)) errors.termId = 'Select a valid term.';
  if (!isValidUuid(input.classId)) errors.classId = 'Select a valid class.';
  if (!isValidUuid(input.subjectId)) errors.subjectId = 'Select a valid subject.';
  if (title.length < 3) errors.title = 'Enter an exam title.';
  if (!Number.isFinite(caMaxScore) || caMaxScore < 0 || caMaxScore > 100) {
    errors.caMaxScore = 'CA max score must be between 0 and 100.';
  }
  if (!Number.isFinite(examMaxScore) || examMaxScore <= 0 || examMaxScore > 100) {
    errors.examMaxScore = 'Exam max score must be between 1 and 100.';
  }
  if (Number.isFinite(caMaxScore) && Number.isFinite(examMaxScore) && roundMoney(caMaxScore + examMaxScore) !== 100) {
    errors.examMaxScore = 'CA max + Exam max must total 100.';
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  return {
    ok: true,
    value: {
      termId: input.termId!.trim(),
      classId: input.classId!.trim(),
      subjectId: input.subjectId!.trim(),
      title,
      caMaxScore: roundMoney(caMaxScore),
      examMaxScore: roundMoney(examMaxScore),
    },
    errors: {},
  };
}

export interface ScoreEntryItem {
  studentId: string;
  caScore: number;
  examScore: number;
}

export function validateScoreEntry(
  input: Partial<ScoreEntryItem>,
  caMaxScore: number,
  examMaxScore: number,
): ValidationResult<ScoreEntryItem> {
  const errors: Record<string, string> = {};
  const caScore = Number(input.caScore);
  const examScore = Number(input.examScore);

  if (!isValidUuid(input.studentId)) errors.studentId = 'Invalid student ID.';
  if (!Number.isFinite(caScore) || caScore < 0 || caScore > caMaxScore) {
    errors.caScore = `CA score must be between 0 and ${caMaxScore}.`;
  }
  if (!Number.isFinite(examScore) || examScore < 0 || examScore > examMaxScore) {
    errors.examScore = `Exam score must be between 0 and ${examMaxScore}.`;
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  return {
    ok: true,
    value: {
      studentId: input.studentId!.trim(),
      caScore: roundMoney(caScore),
      examScore: roundMoney(examScore),
    },
    errors: {},
  };
}

export interface FeeItemInput {
  termId: string;
  classId?: string;
  name: string;
  amountGhs: number;
  isMandatory?: boolean;
}

export function validateFeeItem(input: Partial<FeeItemInput>): ValidationResult<FeeItemInput> {
  const errors: Record<string, string> = {};
  const name = sanitizePlainText(input.name, 120);
  const amountGhs = Number(input.amountGhs);
  const classId = sanitizePlainText(input.classId, 36);

  if (!isValidUuid(input.termId)) errors.termId = 'Select a valid term.';
  if (classId && !isValidUuid(classId)) errors.classId = 'Invalid class ID.';
  if (name.length < 2) errors.name = 'Enter a fee item name (e.g. Tuition Fee).';
  if (!Number.isFinite(amountGhs) || amountGhs <= 0 || amountGhs > 1_000_000) {
    errors.amountGhs = 'Enter a valid amount in GHS greater than 0.';
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  return {
    ok: true,
    value: {
      termId: input.termId!.trim(),
      ...(classId ? { classId } : {}),
      name,
      amountGhs: roundMoney(amountGhs),
      isMandatory: input.isMandatory ?? true,
    },
    errors: {},
  };
}

export interface RecordPaymentInput {
  invoiceId: string;
  amountGhs: number;
  method: PaymentMethod;
  reference?: string;
}

export function validateRecordPayment(
  input: Partial<RecordPaymentInput>,
): ValidationResult<RecordPaymentInput> {
  const errors: Record<string, string> = {};
  const amountGhs = Number(input.amountGhs);
  const reference = sanitizePlainText(input.reference, 80);

  if (!isValidUuid(input.invoiceId)) errors.invoiceId = 'Select a valid invoice.';
  if (!Number.isFinite(amountGhs) || amountGhs <= 0 || amountGhs > 1_000_000) {
    errors.amountGhs = 'Payment amount must be greater than GHS 0.00.';
  }
  if (!input.method || !VALID_PAYMENT_METHODS.includes(input.method)) {
    errors.method = 'Select a valid payment method.';
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  return {
    ok: true,
    value: {
      invoiceId: input.invoiceId!.trim(),
      amountGhs: roundMoney(amountGhs),
      method: input.method!,
      ...(reference ? { reference } : {}),
    },
    errors: {},
  };
}

export interface SubscriptionPlanInput {
  code: string;
  name: string;
  billingCycle: BillingCycle;
  priceGhs: number;
  maxStudents: number;
  maxStaff: number;
}

export function validateSubscriptionPlan(
  input: Partial<SubscriptionPlanInput>,
): ValidationResult<SubscriptionPlanInput> {
  const errors: Record<string, string> = {};
  const code = sanitizePlainText(input.code, 32).toUpperCase();
  const name = sanitizePlainText(input.name, 100);
  const priceGhs = Number(input.priceGhs);
  const maxStudents = Number(input.maxStudents);
  const maxStaff = Number(input.maxStaff);

  if (!/^[A-Z0-9-]{2,32}$/.test(code)) errors.code = 'Use 2–32 uppercase letters, digits, or hyphens.';
  if (name.length < 2) errors.name = 'Enter a plan name.';
  if (!input.billingCycle || !VALID_BILLING_CYCLES.includes(input.billingCycle)) {
    errors.billingCycle = 'Select termly or annual billing cycle.';
  }
  if (!Number.isFinite(priceGhs) || priceGhs < 0 || priceGhs > 1_000_000) {
    errors.priceGhs = 'Enter a valid price in GHS.';
  }
  if (!Number.isInteger(maxStudents) || maxStudents < 1) {
    errors.maxStudents = 'Max students must be a positive whole number.';
  }
  if (!Number.isInteger(maxStaff) || maxStaff < 1) {
    errors.maxStaff = 'Max staff must be a positive whole number.';
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  return {
    ok: true,
    value: {
      code,
      name,
      billingCycle: input.billingCycle!,
      priceGhs: roundMoney(priceGhs),
      maxStudents,
      maxStaff,
    },
    errors: {},
  };
}

export interface AssignSubscriptionInput {
  schoolId: string;
  planId: string;
  status?: SubscriptionStatus;
  startDate: string;
  endDate: string;
  amountGhs?: number;
  notes?: string;
}

export function validateAssignSubscription(
  input: Partial<AssignSubscriptionInput>,
): ValidationResult<AssignSubscriptionInput> {
  const errors: Record<string, string> = {};
  const notes = sanitizePlainText(input.notes, 255);
  const status: SubscriptionStatus =
    input.status && VALID_SUBSCRIPTION_STATUSES.includes(input.status) ? input.status : 'active';

  if (!isValidUuid(input.schoolId)) errors.schoolId = 'Select a valid school.';
  if (!isValidUuid(input.planId)) errors.planId = 'Select a valid plan.';
  if (!isValidIsoDate(input.startDate)) errors.startDate = 'Enter a valid start date (YYYY-MM-DD).';
  if (!isValidIsoDate(input.endDate)) errors.endDate = 'Enter a valid end date (YYYY-MM-DD).';
  if (input.startDate && input.endDate && input.startDate >= input.endDate) {
    errors.endDate = 'End date must be after start date.';
  }
  let amountGhs: number | undefined;
  if (input.amountGhs !== undefined && String(input.amountGhs) !== '') {
    const parsed = Number(input.amountGhs);
    if (!Number.isFinite(parsed) || parsed < 0) {
      errors.amountGhs = 'Enter a valid amount in GHS.';
    } else {
      amountGhs = roundMoney(parsed);
    }
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  return {
    ok: true,
    value: {
      schoolId: input.schoolId!.trim(),
      planId: input.planId!.trim(),
      status,
      startDate: input.startDate!.trim(),
      endDate: input.endDate!.trim(),
      ...(amountGhs !== undefined ? { amountGhs } : {}),
      ...(notes ? { notes } : {}),
    },
    errors: {},
  };
}
