# Folder Structure Guide

```text
/
├── docs/                          # Architecture, database, folder structure, and phase checklists
│   ├── ARCHITECTURE.md
│   ├── DATABASE_SETUP.md
│   ├── FOLDER_STRUCTURE.md
│   ├── PHASE_1_CHECKLIST.md
│   ├── PHASE_2_CHECKLIST.md
│   ├── PHASES_3_TO_5_CHECKLIST.md
│   └── PHASE_6_CHECKLIST.md
├── prisma/
│   └── schema.prisma              # MySQL Prisma schema (30 models, Phases 2–6, InnoDB composite FKs)
├── public/
│   └── favicon.svg                # EDUVO vector browser tab icon
├── src/
│   ├── config/
│   │   └── appConfig.ts           # Frontend-safe app metadata, Ghana regions, and portal lookups
│   ├── context/
│   │   └── AuthContext.tsx        # React auth state (Bearer token held strictly in memory)
│   ├── shared/                    # Shared between React client and Express server (no secrets)
│   │   ├── types.ts               # Core identity/membership/audit DTOs
│   │   ├── domainTypes.ts         # Phase 3–5 domain DTOs & enums
│   │   ├── domainValidation.ts    # Phase 3–5 runtime validation & Ghana grading helpers
│   │   ├── phase6Types.ts         # Phase 6 DTOs & enums (notices, SMS, certificates)
│   │   ├── phase6Validation.ts    # Phase 6 runtime validation & SMS segment calculator
│   │   ├── permissions.ts         # Granular RBAC permission catalog & 8-role matrix
│   │   ├── constants.ts           # 4 portals, 14 modules, 8 roles, checklist
│   │   └── validation.ts          # Shared runtime validation helpers
│   ├── components/
│   │   ├── academics/
│   │   │   ├── CertificateView.tsx # Printable formal certificate view with revocation banner
│   │   │   └── ReportCardView.tsx # Printable terminal report card layout
│   │   ├── auth/
│   │   │   └── AuthModal.tsx      # Sign in, one-time Super Admin bootstrap, MySQL setup view
│   │   ├── layout/
│   │   │   └── PortalShell.tsx    # Responsive sidebar, membership switcher, Sign In/Out header
│   │   └── ui/                    # Reusable design system components
│   ├── portals/                   # Separate portal workspaces + entry selector
│   │   ├── admin/
│   │   │   ├── SmsBillingView.tsx # Super Admin SMS wallets & top-up modal
│   │   │   └── SubscriptionsView.tsx
│   │   ├── school/
│   │   │   ├── SchoolAcademicsViews.tsx
│   │   │   ├── SchoolExamsFeesViews.tsx
│   │   │   └── SchoolPhase6Views.tsx # Notices, SMS wallet/dispatch, certificates & awards
│   │   ├── PortalSelector.tsx
│   │   ├── SuperAdminPortal.tsx   # Schools, SaaS subscriptions, SMS billing, audit logs, RBAC
│   │   ├── SchoolAdminPortal.tsx  # Full Phase 2–6 school administration workspace
│   │   ├── TeacherPortal.tsx      # Assigned classes, open-exam score entry, remarks, notices
│   │   └── ParentPortal.tsx       # Linked wards, report cards, fees, notices, certificates
│   ├── services/
│   │   ├── apiClient.ts           # Phase 1–2 typed REST client
│   │   ├── domainApi.ts           # Phase 3–5 typed REST client
│   │   └── phase6Api.ts           # Phase 6 typed REST client
│   ├── server/                    # Backend-only Node.js/Express code
│   │   ├── config/
│   │   │   └── env.ts             # Server-side env loader & DATABASE_URL/CORS validator
│   │   ├── db/
│   │   │   └── prisma.ts          # Lazy PrismaClient singleton & MySQL tenant transaction helper
│   │   ├── middleware/
│   │   │   ├── errorHandler.ts
│   │   │   ├── requireAuth.ts
│   │   │   ├── securityHeaders.ts
│   │   │   └── tenantContext.ts
│   │   ├── modules/               # Modular monolith boundaries
│   │   │   ├── academics/         # Years, Ghana terms, classes, subjects, teacher assignments
│   │   │   ├── audit/
│   │   │   ├── auth/
│   │   │   ├── certificates/      # Award definitions, issuance, revocation, parent ward view
│   │   │   ├── communications/    # Notices, targeting, role/class scoping
│   │   │   ├── exams/             # Grading scale, exams, scores, locks, report cards
│   │   │   ├── finance/           # GHS fee items, term invoices, payments, reversals
│   │   │   ├── people/            # Students, teachers, guardians, verified ward links
│   │   │   ├── rbac/
│   │   │   ├── schools/
│   │   │   ├── sms/               # SMS wallets, top-ups, metered deductions, dispatch log
│   │   │   ├── storage/           # Tenant-scoped photo object keys
│   │   │   ├── subscriptions/     # Platform SaaS plans & school subscriptions
│   │   │   └── domainModules.ts
│   │   ├── routes/
│   │   │   ├── architectureRoutes.ts
│   │   │   └── healthRoutes.ts
│   │   └── app.ts                 # Testable Express app factory with injectable repos
│   ├── App.tsx
│   ├── index.css
│   └── main.tsx
├── tests/
│   ├── api.test.ts                # REST API contract & honest 503/401 tests
│   ├── phase2.test.ts             # Phase 2 auth, RBAC, tenancy, schools, and audit tests
│   ├── phases3to5.test.ts         # Phase 3–5 end-to-end workflow & isolation tests
│   ├── phase6.test.ts             # Phase 6 notices, SMS billing, and certificates tests
│   └── validation.test.ts         # Validation, tenant-context, RBAC, scope, and env tests
├── server.ts
├── .env.example
├── package.json
├── tsconfig.json
└── vite.config.ts
```
