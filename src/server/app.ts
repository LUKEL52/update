import express from 'express';
import { loadServerEnv, type ServerEnvConfig } from './config/env.ts';
import { errorHandler, notFoundApiHandler } from './middleware/errorHandler.ts';
import { createSecurityMiddleware } from './middleware/securityHeaders.ts';
import {
  PrismaAcademicsRepository,
  type AcademicsRepository,
} from './modules/academics/repository.ts';
import { createAcademicsRouter } from './modules/academics/routes.ts';
import { PrismaAuditRepository, type AuditRepository } from './modules/audit/repository.ts';
import { createAuditRouter } from './modules/audit/routes.ts';
import { PrismaAuthRepository, type AuthRepository } from './modules/auth/repository.ts';
import { createAuthRouter } from './modules/auth/routes.ts';
import { AuthService } from './modules/auth/service.ts';
import { PrismaExamsRepository, type ExamsRepository } from './modules/exams/repository.ts';
import { createExamsRouter, createReportCardsRouter } from './modules/exams/routes.ts';
import { PrismaFinanceRepository, type FinanceRepository } from './modules/finance/repository.ts';
import { createFinanceRouter } from './modules/finance/routes.ts';
import { PrismaPeopleRepository, type PeopleRepository } from './modules/people/repository.ts';
import {
  createParentsRouter,
  createStudentsRouter,
  createTeachersRouter,
} from './modules/people/routes.ts';
import { PrismaSchoolRepository, type SchoolRepository } from './modules/schools/repository.ts';
import {
  createPlatformSchoolsRouter,
  createTenantSchoolRouter,
} from './modules/schools/routes.ts';
import { SchoolService } from './modules/schools/service.ts';
import {
  PrismaCertificatesRepository,
  type CertificatesRepository,
} from './modules/certificates/repository.ts';
import { createCertificatesRouter } from './modules/certificates/routes.ts';
import {
  PrismaCommunicationsRepository,
  type CommunicationsRepository,
} from './modules/communications/repository.ts';
import { createCommunicationsRouter } from './modules/communications/routes.ts';
import { PrismaSmsRepository, type SmsRepository } from './modules/sms/repository.ts';
import type { SmsProviderAdapter } from './modules/sms/provider.ts';
import { createSmsRouter } from './modules/sms/routes.ts';
import {
  PrismaSubscriptionsRepository,
  type SubscriptionsRepository,
} from './modules/subscriptions/repository.ts';
import { createSubscriptionsRouter } from './modules/subscriptions/routes.ts';
import type { PhotoStorageAdapter } from './modules/storage/index.ts';
import { LocalDiskPhotoStorageAdapter } from './modules/storage/localAdapter.ts';
import { createMediaRouter } from './modules/storage/routes.ts';
import { createArchitectureRouter } from './routes/architectureRoutes.ts';
import { createHealthRouter } from './routes/healthRoutes.ts';

export interface ApiAppOverrides {
  authRepo?: AuthRepository;
  schoolRepo?: SchoolRepository;
  auditRepo?: AuditRepository;
  academicsRepo?: AcademicsRepository;
  peopleRepo?: PeopleRepository;
  examsRepo?: ExamsRepository;
  financeRepo?: FinanceRepository;
  subscriptionsRepo?: SubscriptionsRepository;
  communicationsRepo?: CommunicationsRepository;
  smsRepo?: SmsRepository;
  smsProvider?: SmsProviderAdapter;
  certificatesRepo?: CertificatesRepository;
  storage?: PhotoStorageAdapter;
}

export function createApiApp(
  env: ServerEnvConfig = loadServerEnv(),
  overrides: ApiAppOverrides = {},
) {
  const app = express();

  const authRepo = overrides.authRepo ?? new PrismaAuthRepository();
  const schoolRepo = overrides.schoolRepo ?? new PrismaSchoolRepository();
  const auditRepo = overrides.auditRepo ?? new PrismaAuditRepository();
  const academicsRepo = overrides.academicsRepo ?? new PrismaAcademicsRepository();
  const peopleRepo = overrides.peopleRepo ?? new PrismaPeopleRepository();
  const examsRepo = overrides.examsRepo ?? new PrismaExamsRepository();
  const financeRepo = overrides.financeRepo ?? new PrismaFinanceRepository();
  const subscriptionsRepo = overrides.subscriptionsRepo ?? new PrismaSubscriptionsRepository();
  const communicationsRepo = overrides.communicationsRepo ?? new PrismaCommunicationsRepository();
  const smsRepo = overrides.smsRepo ?? new PrismaSmsRepository();
  const certificatesRepo = overrides.certificatesRepo ?? new PrismaCertificatesRepository();
  const storage = overrides.storage ?? new LocalDiskPhotoStorageAdapter(env.storageLocalDir);

  const authService = new AuthService({
    repo: authRepo,
    auditRepo,
    databaseConfigured: env.databaseConfigured,
    storage,
  });

  const schoolService = new SchoolService({
    repo: schoolRepo,
    auditRepo,
    databaseConfigured: env.databaseConfigured,
    storage,
  });

  app.disable('x-powered-by');
  app.use(createSecurityMiddleware(env));
  app.use(
    express.json({
      limit: '4mb',
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: Buffer }).rawBody = Buffer.from(buf);
      },
    }),
  );

  // Health & architecture metadata
  app.use('/api', createHealthRouter(env));
  app.use('/api/v1/architecture', createArchitectureRouter());

  // Phase 2 — Identity, Tenancy, Schools & Audit
  app.use('/api/v1/auth', createAuthRouter(authService));
  app.use(
    '/api/v1/media',
    createMediaRouter({
      authService,
      authRepo,
      schoolRepo,
      storage,
      databaseConfigured: env.databaseConfigured,
    }),
  );
  app.use('/api/v1/schools', createPlatformSchoolsRouter(authService, schoolService));
  app.use('/api/v1/school', createTenantSchoolRouter(authService, schoolService));
  app.use(
    '/api/v1/audit-logs',
    createAuditRouter({
      authService,
      auditRepo,
      databaseConfigured: env.databaseConfigured,
    }),
  );

  // Phase 3 — Academics & People
  app.use(
    '/api/v1/classes',
    createAcademicsRouter({
      authService,
      academicsRepo,
      auditRepo,
      databaseConfigured: env.databaseConfigured,
    }),
  );
  app.use(
    '/api/v1/students',
    createStudentsRouter({
      authService,
      peopleRepo,
      auditRepo,
      databaseConfigured: env.databaseConfigured,
    }),
  );
  app.use(
    '/api/v1/teachers',
    createTeachersRouter({
      authService,
      peopleRepo,
      auditRepo,
      databaseConfigured: env.databaseConfigured,
    }),
  );
  app.use(
    '/api/v1/parents',
    createParentsRouter({
      authService,
      peopleRepo,
      auditRepo,
      databaseConfigured: env.databaseConfigured,
    }),
  );

  // Phase 4 — Examinations, Score Entry & Report Cards
  app.use(
    '/api/v1/exams',
    createExamsRouter({
      authService,
      examsRepo,
      auditRepo,
      databaseConfigured: env.databaseConfigured,
    }),
  );
  app.use(
    '/api/v1/report-cards',
    createReportCardsRouter({
      authService,
      examsRepo,
      peopleRepo,
      auditRepo,
      databaseConfigured: env.databaseConfigured,
    }),
  );

  // Phase 5 — Fees, Payments (GHS) & SaaS Subscriptions
  app.use(
    '/api/v1/fees',
    createFinanceRouter({
      authService,
      financeRepo,
      peopleRepo,
      auditRepo,
      databaseConfigured: env.databaseConfigured,
    }),
  );
  app.use(
    '/api/v1/subscriptions',
    createSubscriptionsRouter({
      authService,
      subscriptionsRepo,
      auditRepo,
      databaseConfigured: env.databaseConfigured,
    }),
  );

  // Phase 6 — Communications, SMS Usage & Billing, Certificates & Awards
  app.use(
    '/api/v1/communications',
    createCommunicationsRouter({
      authService,
      communicationsRepo,
      peopleRepo,
      auditRepo,
      databaseConfigured: env.databaseConfigured,
    }),
  );
  app.use(
    '/api/v1/sms',
    createSmsRouter({
      authService,
      smsRepo,
      auditRepo,
      env,
      smsProvider: overrides.smsProvider,
    }),
  );
  app.use(
    '/api/v1/certificates',
    createCertificatesRouter({
      authService,
      certificatesRepo,
      peopleRepo,
      auditRepo,
      databaseConfigured: env.databaseConfigured,
    }),
  );

  // Catch any unknown /api route before falling through to SPA index.html
  app.use('/api', notFoundApiHandler);
  app.use(errorHandler);

  return app;
}
