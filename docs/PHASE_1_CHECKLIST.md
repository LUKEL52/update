# Phase 1 Foundation Checklist

Status legend:
- **Implemented:** Built and verified in this repository.
- **Prepared architecturally:** Interfaces, schema, or contracts defined; business logic waits for Phase 2+.
- **Awaiting configuration:** Requires your local Windows 11 environment setup before running.
- **Not yet implemented:** Explicitly deferred to later phases.

## Implemented

- [x] Consistent **EDUVO** branding, custom geometric SVG logo (`EduvoLogo`, `EduvoMark`), browser tab favicon, and `package.json` name `eduvo`.
- [x] Attendance references removed across UI navigation, descriptions, roles, docs, and constants (examination management, score entry, report cards, and notices preserved).
- [x] Modular monolith folder structure prepared for VS Code and GitHub.
- [x] React 19 + TypeScript + Tailwind CSS v4 frontend running.
- [x] Node.js + Express + TypeScript backend running (`npm run dev`) and compiling cleanly to `dist-server/server.js` (`npm run build` / `npm run start`).
- [x] Cross-platform Windows 11 PowerShell-compatible `clean` script.
- [x] Four responsive portal layout shells: Platform Super Admin, School Administration, Teacher, and Parent/Guardian.
- [x] Reusable UI component library (`Button`, `Card`, `FormField`, `Input`, `Select`, `Textarea`, `DataTable`, `Modal`, `Tabs`, `PageHeader`, `TableLoadingSkeleton`, `EmptyState`, `ErrorState`, `EduvoLogo`).
- [x] Interactive UI Foundation Kit inside the Super Admin portal (`#/admin` → UI Foundation Kit).
- [x] Safe REST API endpoints (`/api/health`, `/api/v1/architecture/*`) and explicit `501 NOT_IMPLEMENTED_PHASE_1` guards for all reserved `/api/v1/*` business paths.
- [x] Safe error handling (malformed JSON returns `400 INVALID_JSON`; unexpected errors never leak stack traces or DB internals).
- [x] Server-side environment validation for `DATABASE_URL` (`mysql://`) and explicit `CORS_ALLOWED_ORIGIN` (wildcards rejected).
- [x] Prisma (`6.19.3`) + `@prisma/client` (`6.19.3`) configured for **MySQL**, schema validated (`prisma/schema.prisma`), and client generated.
- [x] Documentation updated to match actual code (`README.md`, `ARCHITECTURE.md`, `DATABASE_SETUP.md`, `FOLDER_STRUCTURE.md`).
- [x] Automated tests passing for validation, tenant-isolation guards, RBAC helpers, env checks, scope rules, and REST API contracts.

## Prepared Architecturally (Phase 2+)

- [x] Multi-tenant identity schema (`School`, `User`, `SchoolMembership`, `RoleAssignment`) in `prisma/schema.prisma` (`mysql`, `@db.Char(36)` UUID keys).
- [x] Lazy `PrismaClient` singleton and server-enforced `withTenantTransaction()` helper in `src/server/db/prisma.ts`.
- [x] Fail-closed middleware contracts: `requireAuth`, `requireRoles`, and `resolveTenantContext` (rejects header and query `school_id` spoofing).
- [x] Tenant-prefixed photo storage abstraction (`PhotoStorageAdapter`, `buildTenantPhotoKey`).
- [x] Immutable audit logger interface (`AuditLogger`).

## Awaiting Local Configuration (Windows 11)

- [ ] Copy `.env.example` to `.env` and set your local MySQL `DATABASE_URL`.
- [ ] Create the local `eduvo_dev` database (`utf8mb4`) and confirm the MySQL service is running.
- [ ] Run initial Prisma migration (`npm run prisma:migrate:dev -- --name init_identity_foundation`) once Phase 1 is approved.

## Not Yet Implemented (Deferred to Phase 2+)

- [ ] Authentication flows, password hashing implementation, session persistence, and account recovery (Phase 2).
- [ ] Manual Super Admin school onboarding and audit log persistence (Phase 2).
- [ ] Students, teachers, parents/guardians, classes, and subjects (Phase 3).
- [ ] Examinations, score entry, and report card generation (Phase 4).
- [ ] Fees, payments, and subscriptions (Phase 5).
- [ ] Communications, SMS usage tracking/billing, and certificates/awards (Phase 6).
