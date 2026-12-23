/**
 * Shared DTOs for Phases 3, 4, and 5 of EDUVO.
 * No server imports; safe for both React frontend and Express backend.
 */

export type TermName = 'term_1' | 'term_2' | 'term_3';
export type Gender = 'female' | 'male' | 'other';
export type StudentStatus = 'active' | 'graduated' | 'transferred' | 'withdrawn';
export type StaffStatus = 'active' | 'on_leave' | 'inactive';
export type ExamStatus = 'draft' | 'open' | 'closed' | 'published';
export type InvoiceStatus = 'unpaid' | 'partial' | 'paid' | 'void';
export type PaymentMethod = 'cash' | 'mobile_money' | 'bank_transfer' | 'cheque';
export type BillingCycle = 'termly' | 'annual';
export type SubscriptionStatus = 'trial' | 'active' | 'past_due' | 'expired' | 'cancelled';

// Phase 3 — Academics & People
export interface AcademicYearDto {
  id: string;
  schoolId: string;
  label: string;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
  createdAt: string;
}

export interface AcademicTermDto {
  id: string;
  schoolId: string;
  academicYearId: string;
  academicYearLabel?: string;
  name: TermName;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
  createdAt: string;
}

export interface SchoolClassDto {
  id: string;
  schoolId: string;
  name: string;
  level: string;
  stream: string | null;
  capacity: number | null;
  studentCount?: number;
  createdAt: string;
}

export interface SubjectDto {
  id: string;
  schoolId: string;
  code: string;
  name: string;
  isCore: boolean;
  createdAt: string;
}

export interface TeacherProfileDto {
  id: string;
  schoolId: string;
  userId: string | null;
  staffCode: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  qualification: string | null;
  photoObjectKey: string | null;
  status: StaffStatus;
  createdAt: string;
}

export interface ClassSubjectAssignmentDto {
  id: string;
  schoolId: string;
  classId: string;
  className?: string;
  subjectId: string;
  subjectName?: string;
  subjectCode?: string;
  teacherId: string;
  teacherName?: string;
  createdAt: string;
}

export interface StudentDto {
  id: string;
  schoolId: string;
  admissionNumber: string;
  firstName: string;
  lastName: string;
  fullName: string;
  gender: Gender;
  dateOfBirth: string | null;
  classId: string;
  className?: string;
  house: string | null;
  photoObjectKey: string | null;
  status: StudentStatus;
  createdAt: string;
}

export interface GuardianDto {
  id: string;
  schoolId: string;
  userId: string | null;
  fullName: string;
  email: string | null;
  phone: string;
  occupation: string | null;
  createdAt: string;
}

export interface StudentGuardianLinkDto {
  id: string;
  schoolId: string;
  studentId: string;
  studentName?: string;
  guardianId: string;
  guardianName?: string;
  guardianPhone?: string;
  relationship: string;
  isPrimary: boolean;
  createdAt: string;
}

// Phase 4 — Examinations, Results & Report Cards
export interface GradingScaleBandDto {
  id: string;
  schoolId: string;
  label: string;
  minScore: number;
  maxScore: number;
  gradePoint: number;
  remark: string;
}

export interface ExamDto {
  id: string;
  schoolId: string;
  termId: string;
  termName?: TermName;
  classId: string;
  className?: string;
  subjectId: string;
  subjectName?: string;
  subjectCode?: string;
  title: string;
  caMaxScore: number;
  examMaxScore: number;
  status: ExamStatus;
  publishedAt: string | null;
  createdAt: string;
}

export interface ExamScoreDto {
  id: string;
  schoolId: string;
  examId: string;
  studentId: string;
  studentName?: string;
  admissionNumber?: string;
  caScore: number;
  examScore: number;
  totalScore: number;
  gradeLabel: string;
  remark: string;
  enteredByUserId: string;
  updatedAt: string;
}

export interface ReportCardSubjectLineDto {
  examId: string;
  subjectName: string;
  subjectCode: string;
  caScore: number;
  examScore: number;
  totalScore: number;
  maxPossible: number;
  gradeLabel: string;
  remark: string;
}

export interface ReportCardDto {
  schoolId?: string;
  studentId: string;
  admissionNumber: string;
  studentName: string;
  classId: string;
  className: string;
  schoolName: string;
  termId: string;
  termName: TermName;
  academicYearLabel: string;
  subjects: ReportCardSubjectLineDto[];
  totalScore: number;
  averageScore: number;
  classPosition: number | null;
  classSize: number;
  classTeacherRemark: string | null;
  headteacherRemark: string | null;
  nextTermBegins: string | null;
}

// Phase 5 — Fees, Payments (GHS) & SaaS Subscriptions
export interface FeeItemDto {
  id: string;
  schoolId: string;
  termId: string;
  termName?: TermName;
  classId: string | null;
  className?: string | null;
  name: string;
  amountGhs: number;
  isMandatory: boolean;
  createdAt: string;
}

export interface StudentFeeInvoiceDto {
  id: string;
  schoolId: string;
  termId: string;
  termName?: TermName;
  studentId: string;
  studentName?: string;
  admissionNumber?: string;
  invoiceNumber: string;
  totalAmountGhs: number;
  paidAmountGhs: number;
  balanceGhs: number;
  status: InvoiceStatus;
  dueDate: string | null;
  createdAt: string;
}

export interface FeePaymentDto {
  id: string;
  schoolId: string;
  invoiceId: string;
  invoiceNumber?: string;
  studentName?: string;
  receiptNumber: string;
  amountGhs: number;
  method: PaymentMethod;
  reference: string | null;
  paidAt: string;
  recordedByUserId: string;
  reversedAt: string | null;
  reversalReason: string | null;
}

export interface SubscriptionPlanDto {
  id: string;
  code: string;
  name: string;
  billingCycle: BillingCycle;
  priceGhs: number;
  maxStudents: number;
  maxStaff: number;
  isActive: boolean;
  createdAt: string;
}

export interface SchoolSubscriptionDto {
  id: string;
  schoolId: string;
  schoolName?: string;
  schoolCode?: string;
  planId: string;
  planName?: string;
  planCode?: string;
  billingCycle?: BillingCycle;
  status: SubscriptionStatus;
  startDate: string;
  endDate: string;
  amountGhs: number;
  notes: string | null;
  createdAt: string;
}
