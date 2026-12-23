import { Router } from 'express';
import {
  isValidIsoDate,
  validateFeeItem,
  validateRecordPayment,
} from '../../../shared/domainValidation.ts';
import { isValidUuid, sanitizePlainText } from '../../../shared/validation.ts';
import { HttpError } from '../../middleware/errorHandler.ts';
import {
  createRequireAuth,
  requirePermission,
  type RequestWithAuth,
} from '../../middleware/requireAuth.ts';
import { resolveTenantContext } from '../../middleware/tenantContext.ts';
import type { AuditRepository } from '../audit/repository.ts';
import type { AuthService } from '../auth/service.ts';
import type { PeopleRepository } from '../people/repository.ts';
import type { FinanceRepository } from './repository.ts';

function assertDb(configured: boolean) {
  if (!configured) {
    throw new HttpError(
      503,
      'DATABASE_NOT_CONFIGURED',
      'MySQL is not configured yet. Set DATABASE_URL in .env and run Prisma migrations.',
    );
  }
}

function readRequestId(res: { locals: Record<string, unknown> }): string | undefined {
  return typeof res.locals.requestId === 'string' ? res.locals.requestId : undefined;
}

export function createFinanceRouter(deps: {
  authService: AuthService;
  financeRepo: FinanceRepository;
  peopleRepo: PeopleRepository;
  auditRepo: AuditRepository;
  databaseConfigured: boolean;
}) {
  const router = Router();
  router.use(createRequireAuth(deps.authService), resolveTenantContext);

  // Parent self-service: invoices strictly for linked children
  router.get('/my-invoices', requirePermission('parent.fees.read'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const wards = await deps.peopleRepo.listWardsForGuardianUser(
        req.tenantContext!.schoolId,
        req.auth!.userId,
      );
      const data = await deps.financeRepo.listInvoices(req.tenantContext!.schoolId, {
        studentIds: wards.map((w) => w.id),
      });
      res.status(200).json({ data });
    } catch (err) {
      next(err);
    }
  });

  // Fee items
  router.get('/items', requirePermission('school.fees.read'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const termId = typeof req.query.termId === 'string' && isValidUuid(req.query.termId)
        ? req.query.termId
        : undefined;
      const data = await deps.financeRepo.listFeeItems(req.tenantContext!.schoolId, termId);
      res.status(200).json({ data });
    } catch (err) {
      next(err);
    }
  });

  router.post('/items', requirePermission('school.fees.manage'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const v = validateFeeItem(req.body ?? {});
      if (!v.ok || !v.value) {
        next(new HttpError(400, 'VALIDATION_ERROR', 'Check fee item fields.', v.errors));
        return;
      }
      try {
        const created = await deps.financeRepo.createFeeItem(req.tenantContext!.schoolId, v.value);
        await deps.auditRepo.append({
          actorUserId: req.auth!.userId,
          schoolId: req.tenantContext!.schoolId,
          action: 'fees.item.created',
          resourceType: 'fee_item',
          resourceId: created.id,
          metadata: { name: created.name, amountGhs: created.amountGhs },
          requestId: readRequestId(res),
        });
        res.status(201).json({ data: created });
      } catch (err) {
        if (err instanceof Error && err.message === 'CLASS_NOT_FOUND') {
          next(new HttpError(404, 'CLASS_NOT_FOUND', 'Selected class was not found in this school.'));
          return;
        }
        throw err;
      }
    } catch (err) {
      next(err);
    }
  });

  // Invoices
  router.get('/invoices', requirePermission('school.fees.read'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const termId = typeof req.query.termId === 'string' && isValidUuid(req.query.termId)
        ? req.query.termId
        : undefined;
      const studentId = typeof req.query.studentId === 'string' && isValidUuid(req.query.studentId)
        ? req.query.studentId
        : undefined;
      const data = await deps.financeRepo.listInvoices(req.tenantContext!.schoolId, {
        termId,
        studentId,
      });
      res.status(200).json({ data });
    } catch (err) {
      next(err);
    }
  });

  router.post('/invoices/generate', requirePermission('school.fees.manage'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const body = req.body as { termId?: unknown; dueDate?: unknown };
      if (!isValidUuid(body?.termId)) {
        next(new HttpError(400, 'VALIDATION_ERROR', 'Select a valid term.'));
        return;
      }
      const dueDate =
        typeof body?.dueDate === 'string' && isValidIsoDate(body.dueDate)
          ? body.dueDate.trim()
          : undefined;

      try {
        const created = await deps.financeRepo.generateInvoicesForTerm(
          req.tenantContext!.schoolId,
          body.termId.trim(),
          dueDate,
        );
        await deps.auditRepo.append({
          actorUserId: req.auth!.userId,
          schoolId: req.tenantContext!.schoolId,
          action: 'fees.invoices.generated',
          resourceType: 'student_fee_invoice',
          resourceId: null,
          metadata: { termId: body.termId.trim(), count: created.length },
          requestId: readRequestId(res),
        });
        res.status(201).json({ data: created });
      } catch (err) {
        if (err instanceof Error && err.message === 'NO_FEE_ITEMS') {
          next(
            new HttpError(
              400,
              'NO_FEE_ITEMS',
              'Add at least one mandatory fee item for this term before generating invoices.',
            ),
          );
          return;
        }
        throw err;
      }
    } catch (err) {
      next(err);
    }
  });

  // Payments & reversals
  router.get('/payments', requirePermission('school.fees.read'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const invoiceId = typeof req.query.invoiceId === 'string' && isValidUuid(req.query.invoiceId)
        ? req.query.invoiceId
        : undefined;
      const data = await deps.financeRepo.listPayments(req.tenantContext!.schoolId, invoiceId);
      res.status(200).json({ data });
    } catch (err) {
      next(err);
    }
  });

  router.post('/payments', requirePermission('school.fees.manage'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const v = validateRecordPayment(req.body ?? {});
      if (!v.ok || !v.value) {
        next(new HttpError(400, 'VALIDATION_ERROR', 'Check payment details.', v.errors));
        return;
      }

      try {
        const payment = await deps.financeRepo.recordPayment(req.tenantContext!.schoolId, {
          ...v.value,
          recordedByUserId: req.auth!.userId,
        });
        await deps.auditRepo.append({
          actorUserId: req.auth!.userId,
          schoolId: req.tenantContext!.schoolId,
          action: 'fees.payment.recorded',
          resourceType: 'fee_payment',
          resourceId: payment.id,
          metadata: { amountGhs: payment.amountGhs, receiptNumber: payment.receiptNumber },
          requestId: readRequestId(res),
        });
        res.status(201).json({ data: payment });
      } catch (err) {
        if (err instanceof Error && err.message === 'INVOICE_NOT_FOUND') {
          next(new HttpError(404, 'INVOICE_NOT_FOUND', 'Invoice was not found in this school.'));
          return;
        }
        if (err instanceof Error && err.message === 'INVOICE_VOID') {
          next(new HttpError(409, 'INVOICE_VOID', 'Cannot record payment against a void invoice.'));
          return;
        }
        if (err instanceof Error && err.message === 'OVERPAYMENT') {
          next(
            new HttpError(409, 'OVERPAYMENT', 'Payment amount exceeds the remaining invoice balance.'),
          );
          return;
        }
        throw err;
      }
    } catch (err) {
      next(err);
    }
  });

  router.post('/payments/:paymentId/reverse', requirePermission('school.fees.manage'), async (req: RequestWithAuth, res, next) => {
    try {
      assertDb(deps.databaseConfigured);
      const { paymentId } = req.params;
      if (!isValidUuid(paymentId)) {
        next(new HttpError(400, 'VALIDATION_ERROR', 'Invalid paymentId.'));
        return;
      }
      const reason = sanitizePlainText((req.body as { reason?: unknown })?.reason, 255);
      if (reason.length < 3) {
        next(new HttpError(400, 'VALIDATION_ERROR', 'Enter a reversal reason (minimum 3 characters).'));
        return;
      }

      try {
        const reversed = await deps.financeRepo.reversePayment(
          req.tenantContext!.schoolId,
          paymentId,
          req.auth!.userId,
          reason,
        );
        await deps.auditRepo.append({
          actorUserId: req.auth!.userId,
          schoolId: req.tenantContext!.schoolId,
          action: 'fees.payment.reversed',
          resourceType: 'fee_payment',
          resourceId: reversed.id,
          metadata: { receiptNumber: reversed.receiptNumber, reason },
          requestId: readRequestId(res),
        });
        res.status(200).json({ data: reversed });
      } catch (err) {
        if (err instanceof Error && err.message === 'PAYMENT_NOT_FOUND') {
          next(new HttpError(404, 'PAYMENT_NOT_FOUND', 'Payment was not found in this school.'));
          return;
        }
        if (err instanceof Error && err.message === 'ALREADY_REVERSED') {
          next(new HttpError(409, 'ALREADY_REVERSED', 'This payment has already been reversed.'));
          return;
        }
        throw err;
      }
    } catch (err) {
      next(err);
    }
  });

  return router;
}
