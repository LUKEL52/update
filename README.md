# EDUVO — Multi-Tenant School Management SaaS

EDUVO is a modular monolith, multi-tenant School Management SaaS platform designed for schools in Ghana.

This repository includes **Phases 1–6 (all 14 modules)**:
- **Phase 1:** Modular monolith foundation, UI design system, MySQL + Prisma setup, and four portal shells.
- **Phase 2:** Authentication (`scrypt` + hashed DB sessions), one-time Super Admin bootstrap locking, manual school onboarding, multi-membership switching, 8-role RBAC, and immutable audit logs.
- **Phase 3:** Academic years & Ghana 3-term calendars, classes/streams, subjects, teacher-class-subject assignments, students & admissions (with tenant-scoped photo object keys), teachers & staff profiles, parents/guardians, and verified ward links.
- **Phase 4:** Ghana grading scale (`1`–`9`), examinations (CA + Exam max = 100), teacher score entry restricted to assigned subjects and open exams, server-side grade calculation, `published` lock (`409 EXAM_PUBLISHED_LOCKED`), printable terminal report cards with class rankings & remarks, and parent ward-only published report access.
- **Phase 5:** Fee items per term in GHS, student term invoice generation, payment recording (rejecting overpayment and issuing `RCP-YYYY-XXXXXX`), non-destructive payment reversals, Platform Super Admin SaaS plans & school subscriptions, and school read-only subscription status.
- **Phase 6:** Communication & notices (school-wide, role, and class-targeted notices with draft/published/archived lifecycle), SMS credit wallets, Super Admin top-ups, concurrency-safe atomic credit deductions with idempotency keys and refund compensation, provider-adapter SMS dispatch architecture (`queued_no_gateway` unless a verified live adapter is registered) with HMAC-verified webhook reconciliation, plus award definitions, verifiable certificates (`CERT-YYYY-XXXXXX`), printable formal certificate view, and non-destructive revocation.

## Portals

1. **Platform Super Admin** (`#/admin`) — One-time bootstrap setup, manual school onboarding, school activation/suspension, leadership assignments, SaaS subscription plans & school assignments, SMS wallet top-ups, platform audit logs, RBAC permission matrix, module registry, and reusable UI kit.
2. **School Administration** (`#/school`) — Settings, memberships & roles, subscription status, school audit logs, students & admissions, teachers & staff, parents & guardians, classes/subjects/years/assignments, exams & results, printable report cards, GHS fees/invoices/payments/reversals, notices & communications, SMS wallet/dispatch ledger, and certificates & academic awards.
3. **Teacher Portal** (`#/teacher`) — Assigned classes and subjects, open-exam score entry, student list, terminal report card generation with teacher remarks, and published school/teacher/exam notices.
4. **Parent & Guardian Portal** (`#/parent`) — Linked children, published terminal report cards, GHS fee statements, published school/parent/class notices, and verifiable issued certificates for linked wards.

Schools cannot self-register publicly. The Platform Super Admin creates and activates each school manually.

## Technology Stack

- **Frontend:** React 19, TypeScript, Tailwind CSS v4, Vite
- **Backend:** Node.js, Express 4, TypeScript (`tsx` in dev, `esbuild` bundle to `dist-server/server.js` in production)
- **Database:** MySQL (InnoDB)
- **ORM:** Prisma (`@prisma/client` + `prisma` CLI, pinned to `6.19.3`)
- **Authentication:** `scrypt` password hashing with random salt + SHA-256 hashed opaque database sessions (`Authorization: Bearer` kept strictly in React memory)
- **SMS Gateway:** Server-side provider-adapter interface (`src/server/modules/sms/provider.ts`) with safe `UnconfiguredSmsProviderAdapter` default, accurate delivery states, idempotency keys, and HMAC-SHA256 webhook verification (`SMS_PROVIDER`, `SMS_API_KEY`, `SMS_SENDER_ID`, `SMS_WEBHOOK_SECRET`, `SMS_TIMEOUT_MS`); never fakes `sent` without a verified live adapter
- **API Style:** REST API (`/api/*`)
- **Testing:** Node built-in test runner (`tsx --test`)
- **Version Control:** Git & GitHub (ready for VS Code on Windows 11)

## Quick Start (Windows 11 PowerShell / VS Code)

1. Install dependencies:
   ```powershell
   npm install
   ```
2. Copy the environment template (never commit `.env`):
   ```powershell
   Copy-Item .env.example .env
   ```
3. Configure `DATABASE_URL` in `.env` with your local MySQL credentials. Optionally configure SMS placeholders only after registering a verified provider adapter. See [`docs/DATABASE_SETUP.md`](docs/DATABASE_SETUP.md).
4. Validate the Prisma schema, generate the client, and apply the committed migration:
   ```powershell
   npm run prisma:validate
   npm run prisma:generate
   npm run prisma:migrate:deploy
   ```
   *(For local schema development after editing `prisma/schema.prisma`, use `npm run prisma:migrate:dev`. Never run destructive reset commands against an existing database.)*
5. Start the development server (Express API + Vite frontend on port 3000):
   ```powershell
   npm run dev
   ```
6. Open `http://localhost:3000` and click **Initial setup** to create the single Platform Super Admin account.

## Available Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Starts the Express + Vite TypeScript server on port 3000 |
| `npm run build` | Builds client (`dist/`) and bundles server (`dist-server/server.js`) |
| `npm run start` | Runs the compiled production server (`node dist-server/server.js`) |
| `npm run clean` | Cross-platform cleanup of `dist`, `dist-server`, and `server.js` (Windows PowerShell safe) |
| `npm run lint` | Runs TypeScript type checking (`tsc --noEmit`) |
| `npm run test` | Runs Phase 1–6 validation, auth, RBAC, tenancy, SMS hardening, audit immutability, security regression, academics, exams, finance, subscriptions, notices, and certificates tests |
| `npm run prisma:validate` | Validates `prisma/schema.prisma` |
| `npm run prisma:generate` | Generates `@prisma/client` |
| `npm run prisma:migrate:dev` | Creates and applies a new local MySQL migration (development only; requires live MySQL) |
| `npm run prisma:migrate:deploy` | Applies committed migrations in `prisma/migrations/` (staging/production and clean initial setup) |
| `npm run prisma:studio` | Opens Prisma Studio against your configured MySQL database |

## REST API Summary (Phases 2–6)

| Method & Path | Access | Purpose |
| --- | --- | --- |
| `GET /api/health` | Public | Safe readiness flags (`database: "mysql"`, `orm: "prisma"`, `databaseConfigured`, `databaseConnectionStatus`, `authConfigured`, `smsConfigured`) |
| `GET /api/v1/architecture/*` | Public | Module registry, RBAC roles, and readiness checklist |
| `GET /api/v1/auth/bootstrap-status` | Public | Reports whether MySQL is configured and one-time Super Admin setup is open |
| `POST /api/v1/auth/bootstrap-admin` | One-time setup | Creates the first Platform Super Admin and locks permanently (`409 BOOTSTRAP_LOCKED`) |
| `POST /api/v1/auth/login` | Public | Verifies credentials via `scrypt` and returns an opaque Bearer token (stored hashed in MySQL) |
| `GET /api/v1/auth/me` | Authenticated | Current user identity, active membership, all memberships, and resolved permissions |
| `POST /api/v1/auth/switch-membership` | Authenticated | Switches active membership strictly among the caller's own active memberships |
| `POST /api/v1/auth/logout` | Authenticated | Revokes the active session in MySQL |
| `GET / POST /api/v1/schools`, `PATCH /:schoolId/status`, `GET / POST /:schoolId/memberships` | Platform Super Admin | Manual school onboarding, activation/suspension, and leadership assignment |
| `GET / PATCH /api/v1/school/settings`, `GET / POST / PATCH /api/v1/school/memberships*` | Tenant-scoped (`school.*`) | Settings and membership management strictly for active school |
| `GET /api/v1/audit-logs/platform`, `GET /api/v1/audit-logs/school` | Super Admin / School leadership | Append-only audit trails (direct `POST`/`PUT`/`PATCH`/`DELETE` return `405 AUDIT_LOG_IMMUTABLE`) |
| `GET / POST /api/v1/classes/{years,terms,classes,subjects,assignments}` | Tenant-scoped (`school.classes.*`) | Academic years, Ghana 3-term calendars, classes, subjects, and teacher allocations |
| `GET / POST /api/v1/students`, `/api/v1/teachers`, `/api/v1/parents`, `/api/v1/parents/links` | Tenant-scoped (`school.*`) | Student admissions, staff rosters, guardian profiles, and verified ward links |
| `GET /api/v1/parents/my-children` | Parent (`parent.wards.read`) | Linked wards strictly for the authenticated guardian |
| `GET /api/v1/exams/grading-scale`, `GET / POST /api/v1/exams`, `PATCH /api/v1/exams/:examId/status` | Tenant-scoped | Ghana grading scale and examination lifecycle (`draft` / `open` / `closed` / `published`) |
| `GET / POST /api/v1/exams/:examId/scores` | Assigned teacher / leadership | Score entry with server-computed total, grade, remark, class/school validation, and `published` lock |
| `GET / PUT /api/v1/report-cards/student/:studentId/term/:termId[/remarks]` | Staff / linked parent | Printable terminal report card (published-only & ward-only for parents) and remarks |
| `GET / POST /api/v1/fees/{items,invoices,invoices/generate,payments}`, `POST /payments/:paymentId/reverse` | Tenant-scoped (`school.fees.*`) | GHS fee items, term invoices, receipts, overpayment checks, and non-destructive reversals |
| `GET /api/v1/fees/my-invoices` | Parent (`parent.fees.read`) | GHS invoices strictly for the guardian's linked children |
| `GET /api/v1/subscriptions/my-school` | School leadership (`school.subscriptions.read`) | Read-only subscription status for the caller's active school |
| `GET / POST /api/v1/subscriptions/{plans,schools}`, `PATCH /schools/:subscriptionId/status` | Platform Super Admin | SaaS plan catalog and school subscription assignments |
| `GET /api/v1/communications/my-notices` | Teacher / Parent | Published notices scoped to role and guardian linked-ward classes |
| `GET / POST /api/v1/communications`, `PATCH /:noticeId/status` | Tenant-scoped (`school.communications.*`) | School notices/announcements (`draft` / `published` / `archived`) |
| `GET /api/v1/sms/wallets`, `POST /api/v1/sms/top-up` | Platform Super Admin (`platform.sms.manage`) | SMS credit wallet oversight and GHS top-ups |
| `GET /api/v1/sms/my-wallet`, `POST /api/v1/sms/dispatch` | Tenant-scoped (`school.sms.*`) | School SMS wallet, atomic credit deductions, idempotency deduplication, refund compensation, and accurate delivery states |
| `POST /api/v1/sms/webhooks/:provider` | HMAC-SHA256 verified provider | Delivery-status webhook reconciliation (monotonic state updates; fails closed `503`/`401`) |
| `GET /api/v1/certificates/my-certificates` | Parent (`parent.certificates.read`) | Verifiable issued certificates strictly for the guardian's linked wards |
| `GET / POST /api/v1/certificates/awards`, `GET / POST /api/v1/certificates`, `POST /:certificateId/revoke` | Tenant-scoped (`school.certificates.*`) | Award definitions, `CERT-YYYY-XXXXXX` issuance, and non-destructive revocation |

Without `DATABASE_URL` configured, database-backed routes honestly return `503 DATABASE_NOT_CONFIGURED`.

## Documentation

- [Architecture Guide](docs/ARCHITECTURE.md)
- [Database Setup & Migration Guide (MySQL + Prisma)](docs/DATABASE_SETUP.md)
- [Folder Structure](docs/FOLDER_STRUCTURE.md)
- [Phase 1 Checklist](docs/PHASE_1_CHECKLIST.md)
- [Phase 2 Checklist](docs/PHASE_2_CHECKLIST.md)
- [Phases 3–5 Checklist](docs/PHASES_3_TO_5_CHECKLIST.md)
- [Phase 6 Checklist](docs/PHASE_6_CHECKLIST.md)
