import {
  InvoiceStatus as PrismaInvoiceStatus,
  PaymentMethod as PrismaPaymentMethod,
} from '@prisma/client';
import type {
  FeeItemDto,
  FeePaymentDto,
  InvoiceStatus,
  PaymentMethod,
  StudentFeeInvoiceDto,
  TermName,
} from '../../../shared/domainTypes.ts';
import { roundMoney } from '../../../shared/domainValidation.ts';
import { withTenantTransaction } from '../../db/prisma.ts';

function toNum(v: { toString(): string } | number): number {
  return typeof v === 'number' ? v : Number(v.toString());
}

function makeCode(prefix: string): string {
  const year = new Date().getUTCFullYear();
  const suffix = Math.floor(100000 + Math.random() * 900000);
  return `${prefix}-${year}-${suffix}`;
}

export interface FinanceRepository {
  listFeeItems(schoolId: string, termId?: string): Promise<FeeItemDto[]>;
  createFeeItem(
    schoolId: string,
    input: { termId: string; classId?: string; name: string; amountGhs: number; isMandatory?: boolean },
  ): Promise<FeeItemDto>;
  listInvoices(
    schoolId: string,
    filter?: { termId?: string; studentId?: string; studentIds?: string[] },
  ): Promise<StudentFeeInvoiceDto[]>;
  generateInvoicesForTerm(
    schoolId: string,
    termId: string,
    dueDate?: string,
  ): Promise<StudentFeeInvoiceDto[]>;
  listPayments(schoolId: string, invoiceId?: string): Promise<FeePaymentDto[]>;
  recordPayment(
    schoolId: string,
    input: {
      invoiceId: string;
      amountGhs: number;
      method: PaymentMethod;
      reference?: string;
      recordedByUserId: string;
    },
  ): Promise<FeePaymentDto>;
  reversePayment(
    schoolId: string,
    paymentId: string,
    actorUserId: string,
    reason: string,
  ): Promise<FeePaymentDto>;
}

export class PrismaFinanceRepository implements FinanceRepository {
  async listFeeItems(schoolId: string, termId?: string): Promise<FeeItemDto[]> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const rows = await tx.feeItem.findMany({
        where: {
          schoolId: verifiedSchoolId,
          ...(termId ? { termId } : {}),
        },
        include: { term: { select: { name: true } } },
        orderBy: { createdAt: 'desc' },
      });
      return rows.map((r) => ({
        id: r.id,
        schoolId: r.schoolId,
        termId: r.termId,
        termName: r.term.name.toLowerCase() as TermName,
        classId: r.classId,
        name: r.name,
        amountGhs: toNum(r.amountGhs),
        isMandatory: r.isMandatory,
        createdAt: r.createdAt.toISOString(),
      }));
    });
  }

  async createFeeItem(
    schoolId: string,
    input: { termId: string; classId?: string; name: string; amountGhs: number; isMandatory?: boolean },
  ): Promise<FeeItemDto> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      if (input.classId) {
        const cls = await tx.schoolClass.findFirst({
          where: { id: input.classId, schoolId: verifiedSchoolId },
          select: { id: true },
        });
        if (!cls) {
          throw new Error('CLASS_NOT_FOUND');
        }
      }
      const r = await tx.feeItem.create({
        data: {
          schoolId: verifiedSchoolId,
          termId: input.termId,
          classId: input.classId ?? null,
          name: input.name,
          amountGhs: input.amountGhs,
          isMandatory: input.isMandatory ?? true,
        },
        include: { term: { select: { name: true } } },
      });
      return {
        id: r.id,
        schoolId: r.schoolId,
        termId: r.termId,
        termName: r.term.name.toLowerCase() as TermName,
        classId: r.classId,
        name: r.name,
        amountGhs: toNum(r.amountGhs),
        isMandatory: r.isMandatory,
        createdAt: r.createdAt.toISOString(),
      };
    });
  }

  async listInvoices(
    schoolId: string,
    filter?: { termId?: string; studentId?: string; studentIds?: string[] },
  ): Promise<StudentFeeInvoiceDto[]> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      if (filter?.studentIds && filter.studentIds.length === 0) {
        return [];
      }
      const rows = await tx.studentFeeInvoice.findMany({
        where: {
          schoolId: verifiedSchoolId,
          ...(filter?.termId ? { termId: filter.termId } : {}),
          ...(filter?.studentId ? { studentId: filter.studentId } : {}),
          ...(filter?.studentIds ? { studentId: { in: filter.studentIds } } : {}),
        },
        include: {
          term: { select: { name: true } },
          student: { select: { firstName: true, lastName: true, admissionNumber: true } },
        },
        orderBy: { createdAt: 'desc' },
      });
      return rows.map((r) => {
        const total = toNum(r.totalAmountGhs);
        const paid = toNum(r.paidAmountGhs);
        return {
          id: r.id,
          schoolId: r.schoolId,
          termId: r.termId,
          termName: r.term.name.toLowerCase() as TermName,
          studentId: r.studentId,
          studentName: `${r.student.firstName} ${r.student.lastName}`,
          admissionNumber: r.student.admissionNumber,
          invoiceNumber: r.invoiceNumber,
          totalAmountGhs: total,
          paidAmountGhs: paid,
          balanceGhs: roundMoney(Math.max(0, total - paid)),
          status: r.status.toLowerCase() as InvoiceStatus,
          dueDate: r.dueDate ? r.dueDate.toISOString().slice(0, 10) : null,
          createdAt: r.createdAt.toISOString(),
        };
      });
    });
  }

  async generateInvoicesForTerm(
    schoolId: string,
    termId: string,
    dueDate?: string,
  ): Promise<StudentFeeInvoiceDto[]> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const feeItems = await tx.feeItem.findMany({
        where: { schoolId: verifiedSchoolId, termId, isMandatory: true },
      });
      if (feeItems.length === 0) {
        throw new Error('NO_FEE_ITEMS');
      }

      const students = await tx.student.findMany({
        where: { schoolId: verifiedSchoolId, status: 'ACTIVE' },
        select: { id: true, classId: true, firstName: true, lastName: true, admissionNumber: true },
      });

      const created: StudentFeeInvoiceDto[] = [];
      for (const student of students) {
        const existing = await tx.studentFeeInvoice.findFirst({
          where: { schoolId: verifiedSchoolId, termId, studentId: student.id },
        });
        if (existing) continue;

        const total = roundMoney(
          feeItems
            .filter((item) => !item.classId || item.classId === student.classId)
            .reduce((sum, item) => sum + toNum(item.amountGhs), 0),
        );
        if (total <= 0) continue;

        const inv = await tx.studentFeeInvoice.create({
          data: {
            schoolId: verifiedSchoolId,
            termId,
            studentId: student.id,
            invoiceNumber: makeCode('INV'),
            totalAmountGhs: total,
            paidAmountGhs: 0,
            status: PrismaInvoiceStatus.UNPAID,
            dueDate: dueDate ? new Date(`${dueDate}T00:00:00.000Z`) : null,
          },
          include: { term: { select: { name: true } } },
        });

        created.push({
          id: inv.id,
          schoolId: inv.schoolId,
          termId: inv.termId,
          termName: inv.term.name.toLowerCase() as TermName,
          studentId: inv.studentId,
          studentName: `${student.firstName} ${student.lastName}`,
          admissionNumber: student.admissionNumber,
          invoiceNumber: inv.invoiceNumber,
          totalAmountGhs: total,
          paidAmountGhs: 0,
          balanceGhs: total,
          status: 'unpaid',
          dueDate: inv.dueDate ? inv.dueDate.toISOString().slice(0, 10) : null,
          createdAt: inv.createdAt.toISOString(),
        });
      }
      return created;
    });
  }

  async listPayments(schoolId: string, invoiceId?: string): Promise<FeePaymentDto[]> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const rows = await tx.feePayment.findMany({
        where: {
          schoolId: verifiedSchoolId,
          ...(invoiceId ? { invoiceId } : {}),
        },
        include: {
          invoice: {
            select: {
              invoiceNumber: true,
              student: { select: { firstName: true, lastName: true } },
            },
          },
        },
        orderBy: { paidAt: 'desc' },
      });
      return rows.map((r) => ({
        id: r.id,
        schoolId: r.schoolId,
        invoiceId: r.invoiceId,
        invoiceNumber: r.invoice.invoiceNumber,
        studentName: `${r.invoice.student.firstName} ${r.invoice.student.lastName}`,
        receiptNumber: r.receiptNumber,
        amountGhs: toNum(r.amountGhs),
        method: r.method.toLowerCase() as PaymentMethod,
        reference: r.reference,
        paidAt: r.paidAt.toISOString(),
        recordedByUserId: r.recordedByUserId,
        reversedAt: r.reversedAt?.toISOString() ?? null,
        reversalReason: r.reversalReason,
      }));
    });
  }

  async recordPayment(
    schoolId: string,
    input: {
      invoiceId: string;
      amountGhs: number;
      method: PaymentMethod;
      reference?: string;
      recordedByUserId: string;
    },
  ): Promise<FeePaymentDto> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const invoice = await tx.studentFeeInvoice.findFirst({
        where: { id: input.invoiceId, schoolId: verifiedSchoolId },
        include: { student: { select: { firstName: true, lastName: true } } },
      });
      if (!invoice) throw new Error('INVOICE_NOT_FOUND');
      if (invoice.status === PrismaInvoiceStatus.VOID) throw new Error('INVOICE_VOID');

      const total = toNum(invoice.totalAmountGhs);
      const alreadyPaid = toNum(invoice.paidAmountGhs);
      const remaining = roundMoney(total - alreadyPaid);
      if (input.amountGhs > remaining) {
        throw new Error('OVERPAYMENT');
      }

      const payment = await tx.feePayment.create({
        data: {
          schoolId: verifiedSchoolId,
          invoiceId: invoice.id,
          receiptNumber: makeCode('RCP'),
          amountGhs: input.amountGhs,
          method: input.method.toUpperCase() as PrismaPaymentMethod,
          reference: input.reference ?? null,
          recordedByUserId: input.recordedByUserId,
        },
      });

      const nextPaid = roundMoney(alreadyPaid + input.amountGhs);
      const nextStatus =
        nextPaid >= total ? PrismaInvoiceStatus.PAID : PrismaInvoiceStatus.PARTIAL;

      await tx.studentFeeInvoice.update({
        where: { id: invoice.id },
        data: { paidAmountGhs: nextPaid, status: nextStatus },
      });

      return {
        id: payment.id,
        schoolId: payment.schoolId,
        invoiceId: payment.invoiceId,
        invoiceNumber: invoice.invoiceNumber,
        studentName: `${invoice.student.firstName} ${invoice.student.lastName}`,
        receiptNumber: payment.receiptNumber,
        amountGhs: toNum(payment.amountGhs),
        method: payment.method.toLowerCase() as PaymentMethod,
        reference: payment.reference,
        paidAt: payment.paidAt.toISOString(),
        recordedByUserId: payment.recordedByUserId,
        reversedAt: null,
        reversalReason: null,
      };
    });
  }

  async reversePayment(
    schoolId: string,
    paymentId: string,
    actorUserId: string,
    reason: string,
  ): Promise<FeePaymentDto> {
    return withTenantTransaction(schoolId, async (tx, verifiedSchoolId) => {
      const payment = await tx.feePayment.findFirst({
        where: { id: paymentId, schoolId: verifiedSchoolId },
        include: {
          invoice: {
            include: { student: { select: { firstName: true, lastName: true } } },
          },
        },
      });
      if (!payment) throw new Error('PAYMENT_NOT_FOUND');
      if (payment.reversedAt) throw new Error('ALREADY_REVERSED');

      const updatedPayment = await tx.feePayment.update({
        where: { id: payment.id },
        data: {
          reversedAt: new Date(),
          reversedByUserId: actorUserId,
          reversalReason: reason.slice(0, 255),
        },
      });

      const nextPaid = roundMoney(
        Math.max(0, toNum(payment.invoice.paidAmountGhs) - toNum(payment.amountGhs)),
      );
      const total = toNum(payment.invoice.totalAmountGhs);
      const nextStatus =
        nextPaid <= 0
          ? PrismaInvoiceStatus.UNPAID
          : nextPaid >= total
            ? PrismaInvoiceStatus.PAID
            : PrismaInvoiceStatus.PARTIAL;

      await tx.studentFeeInvoice.update({
        where: { id: payment.invoice.id },
        data: { paidAmountGhs: nextPaid, status: nextStatus },
      });

      return {
        id: updatedPayment.id,
        schoolId: updatedPayment.schoolId,
        invoiceId: updatedPayment.invoiceId,
        invoiceNumber: payment.invoice.invoiceNumber,
        studentName: `${payment.invoice.student.firstName} ${payment.invoice.student.lastName}`,
        receiptNumber: updatedPayment.receiptNumber,
        amountGhs: toNum(updatedPayment.amountGhs),
        method: updatedPayment.method.toLowerCase() as PaymentMethod,
        reference: updatedPayment.reference,
        paidAt: updatedPayment.paidAt.toISOString(),
        recordedByUserId: updatedPayment.recordedByUserId,
        reversedAt: updatedPayment.reversedAt?.toISOString() ?? null,
        reversalReason: updatedPayment.reversalReason,
      };
    });
  }
}
