import {
  BillingCycle as PrismaBillingCycle,
  SubscriptionStatus as PrismaSubscriptionStatus,
} from '@prisma/client';
import type {
  BillingCycle,
  SchoolSubscriptionDto,
  SubscriptionPlanDto,
  SubscriptionStatus,
} from '../../../shared/domainTypes.ts';
import { getPrismaClient } from '../../db/prisma.ts';

function toNum(v: { toString(): string } | number): number {
  return typeof v === 'number' ? v : Number(v.toString());
}

export interface SubscriptionsRepository {
  listPlans(): Promise<SubscriptionPlanDto[]>;
  createPlan(input: {
    code: string;
    name: string;
    billingCycle: BillingCycle;
    priceGhs: number;
    maxStudents: number;
    maxStaff: number;
  }): Promise<SubscriptionPlanDto>;
  listAllSchoolSubscriptions(): Promise<SchoolSubscriptionDto[]>;
  listSchoolSubscriptions(schoolId: string): Promise<SchoolSubscriptionDto[]>;
  assignSubscription(input: {
    schoolId: string;
    planId: string;
    status: SubscriptionStatus;
    startDate: string;
    endDate: string;
    amountGhs?: number;
    notes?: string;
  }): Promise<SchoolSubscriptionDto>;
  updateSubscriptionStatus(
    subscriptionId: string,
    status: SubscriptionStatus,
  ): Promise<SchoolSubscriptionDto>;
}

export class PrismaSubscriptionsRepository implements SubscriptionsRepository {
  async listPlans(): Promise<SubscriptionPlanDto[]> {
    const prisma = getPrismaClient();
    const rows = await prisma.subscriptionPlan.findMany({ orderBy: { priceGhs: 'asc' } });
    return rows.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      billingCycle: r.billingCycle.toLowerCase() as BillingCycle,
      priceGhs: toNum(r.priceGhs),
      maxStudents: r.maxStudents,
      maxStaff: r.maxStaff,
      isActive: r.isActive,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async createPlan(input: {
    code: string;
    name: string;
    billingCycle: BillingCycle;
    priceGhs: number;
    maxStudents: number;
    maxStaff: number;
  }): Promise<SubscriptionPlanDto> {
    const prisma = getPrismaClient();
    const r = await prisma.subscriptionPlan.create({
      data: {
        code: input.code,
        name: input.name,
        billingCycle: input.billingCycle.toUpperCase() as PrismaBillingCycle,
        priceGhs: input.priceGhs,
        maxStudents: input.maxStudents,
        maxStaff: input.maxStaff,
      },
    });
    return {
      id: r.id,
      code: r.code,
      name: r.name,
      billingCycle: r.billingCycle.toLowerCase() as BillingCycle,
      priceGhs: toNum(r.priceGhs),
      maxStudents: r.maxStudents,
      maxStaff: r.maxStaff,
      isActive: r.isActive,
      createdAt: r.createdAt.toISOString(),
    };
  }

  async listAllSchoolSubscriptions(): Promise<SchoolSubscriptionDto[]> {
    const prisma = getPrismaClient();
    const rows = await prisma.schoolSubscription.findMany({
      include: {
        school: { select: { name: true, code: true } },
        plan: { select: { name: true, code: true, billingCycle: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => ({
      id: r.id,
      schoolId: r.schoolId,
      schoolName: r.school.name,
      schoolCode: r.school.code,
      planId: r.planId,
      planName: r.plan.name,
      planCode: r.plan.code,
      billingCycle: r.plan.billingCycle.toLowerCase() as BillingCycle,
      status: r.status.toLowerCase() as SubscriptionStatus,
      startDate: r.startDate.toISOString().slice(0, 10),
      endDate: r.endDate.toISOString().slice(0, 10),
      amountGhs: toNum(r.amountGhs),
      notes: r.notes,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async listSchoolSubscriptions(schoolId: string): Promise<SchoolSubscriptionDto[]> {
    const prisma = getPrismaClient();
    const rows = await prisma.schoolSubscription.findMany({
      where: { schoolId },
      include: {
        school: { select: { name: true, code: true } },
        plan: { select: { name: true, code: true, billingCycle: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => ({
      id: r.id,
      schoolId: r.schoolId,
      schoolName: r.school.name,
      schoolCode: r.school.code,
      planId: r.planId,
      planName: r.plan.name,
      planCode: r.plan.code,
      billingCycle: r.plan.billingCycle.toLowerCase() as BillingCycle,
      status: r.status.toLowerCase() as SubscriptionStatus,
      startDate: r.startDate.toISOString().slice(0, 10),
      endDate: r.endDate.toISOString().slice(0, 10),
      amountGhs: toNum(r.amountGhs),
      notes: r.notes,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async assignSubscription(input: {
    schoolId: string;
    planId: string;
    status: SubscriptionStatus;
    startDate: string;
    endDate: string;
    amountGhs?: number;
    notes?: string;
  }): Promise<SchoolSubscriptionDto> {
    const prisma = getPrismaClient();
    const plan = await prisma.subscriptionPlan.findUnique({ where: { id: input.planId } });
    if (!plan) throw new Error('PLAN_NOT_FOUND');

    const r = await prisma.schoolSubscription.create({
      data: {
        schoolId: input.schoolId,
        planId: input.planId,
        status: input.status.toUpperCase() as PrismaSubscriptionStatus,
        startDate: new Date(`${input.startDate}T00:00:00.000Z`),
        endDate: new Date(`${input.endDate}T00:00:00.000Z`),
        amountGhs: input.amountGhs ?? toNum(plan.priceGhs),
        notes: input.notes ?? null,
      },
      include: {
        school: { select: { name: true, code: true } },
        plan: { select: { name: true, code: true, billingCycle: true } },
      },
    });
    return {
      id: r.id,
      schoolId: r.schoolId,
      schoolName: r.school.name,
      schoolCode: r.school.code,
      planId: r.planId,
      planName: r.plan.name,
      planCode: r.plan.code,
      billingCycle: r.plan.billingCycle.toLowerCase() as BillingCycle,
      status: r.status.toLowerCase() as SubscriptionStatus,
      startDate: r.startDate.toISOString().slice(0, 10),
      endDate: r.endDate.toISOString().slice(0, 10),
      amountGhs: toNum(r.amountGhs),
      notes: r.notes,
      createdAt: r.createdAt.toISOString(),
    };
  }

  async updateSubscriptionStatus(
    subscriptionId: string,
    status: SubscriptionStatus,
  ): Promise<SchoolSubscriptionDto> {
    const prisma = getPrismaClient();
    const r = await prisma.schoolSubscription.update({
      where: { id: subscriptionId },
      data: { status: status.toUpperCase() as PrismaSubscriptionStatus },
      include: {
        school: { select: { name: true, code: true } },
        plan: { select: { name: true, code: true, billingCycle: true } },
      },
    });
    return {
      id: r.id,
      schoolId: r.schoolId,
      schoolName: r.school.name,
      schoolCode: r.school.code,
      planId: r.planId,
      planName: r.plan.name,
      planCode: r.plan.code,
      billingCycle: r.plan.billingCycle.toLowerCase() as BillingCycle,
      status: r.status.toLowerCase() as SubscriptionStatus,
      startDate: r.startDate.toISOString().slice(0, 10),
      endDate: r.endDate.toISOString().slice(0, 10),
      amountGhs: toNum(r.amountGhs),
      notes: r.notes,
      createdAt: r.createdAt.toISOString(),
    };
  }
}
