# Phase 2 Completion Checklist — Identity, Tenancy, Schools, RBAC & Audit

- [x] Expanded MySQL Prisma schema (`Session`, `AuditLog`, `SchoolMembership.tenantKey`, `School` contact fields)
- [x] Granular RBAC permission catalog & 8-role matrix (`src/shared/permissions.ts`)
- [x] Salted `scrypt` password hashing with constant-time verification (`src/server/modules/auth/password.ts`)
- [x] Opaque session tokens stored only as SHA-256 hashes in MySQL (`src/server/modules/auth/tokens.ts`)
- [x] One-time first-run Platform Super Admin bootstrap with permanent lock (`409 BOOTSTRAP_LOCKED`)
- [x] Login, current session (`/me`), multi-membership switching, and logout revocation endpoints
- [x] Manual Platform Super Admin school onboarding, status lifecycle, and initial leadership assignment
- [x] Tenant-scoped School Administration APIs (`/api/v1/school/settings`, `/api/v1/school/memberships*`)
- [x] Immutable platform and tenant-scoped audit logs (`/api/v1/audit-logs/*`)
- [x] Honest `503 DATABASE_NOT_CONFIGURED` behavior when `DATABASE_URL` is unset (no fake runtime persistence)
- [x] Frontend `AuthContext` (in-memory Bearer token only — zero `localStorage`/`sessionStorage`)
- [x] `AuthModal`, `PortalShell` account/membership switcher, `SuperAdminPortal`, and `SchoolAdminPortal` wired to Phase 2 APIs
- [x] Automated Phase 2 unit & HTTP integration test suite (`tests/phase2.test.ts`)
- [x] Zero attendance references anywhere in the codebase or documentation
- [ ] Local MySQL `.env` configuration and `npm run prisma:migrate:dev -- --name init_phase2` (manual step on developer machine)
