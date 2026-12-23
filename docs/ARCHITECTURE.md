# EDUVO Architecture Guide

## 1. Architectural Style: Modular Monolith

EDUVO is structured as a **modular monolith** rather than disconnected microservices. One Express + TypeScript backend and one React + TypeScript frontend share clean domain contracts (`src/shared/`), while each business domain owns an isolated boundary under `src/server/modules/`.

### Domain Modules (14)

1. Authentication & User Management (`auth`) — **Implemented (Phase 2)**
2. School & Tenant Management (`schools`) — **Implemented (Phase 2)**
3. Role & Permission Management (`rbac`) — **Implemented (Phase 2)**
4. Student Management (`people`) — **Implemented (Phase 3)**
5. Teacher Management (`people`) — **Implemented (Phase 3)**
6. Parent & Guardian Management (`people`) — **Implemented (Phase 3)**
7. Class & Subject Management (`academics`) — **Implemented (Phase 3)**
8. Examination & Result Management (`exams`) — **Implemented (Phase 4)**
9. Report Card Generation (`exams`) — **Implemented (Phase 4)**
10. Fee & Payment Management (`finance`) — **Implemented (Phase 5)**
11. Subscription Management (`subscriptions`) — **Implemented (Phase 5)**
12. Communication & Notifications (`communications`) — **Implemented (Phase 6)**
13. SMS Usage Tracking & Billing (`sms`) — **Implemented (Phase 6)**
14. Certificates & Academic Awards (`certificates`) — **Implemented (Phase 6)**

## 2. Database & ORM Strategy

- **Database:** MySQL (InnoDB, single central database for all schools).
- **ORM:** Prisma (`@prisma/client` runtime dependency + `prisma` development dependency, pinned to `6.19.3`).
- **Schema location:** `prisma/schema.prisma` (30 models across Phases 2–6 using `@db.Char(36)` UUID identifiers and composite tenant-scoped InnoDB foreign keys).
- **Lazy client:** `src/server/db/prisma.ts` avoids opening a database connection during server startup. Without `DATABASE_URL`, database-backed routes return `503 DATABASE_NOT_CONFIGURED`.

## 3. Authentication & Session Design (Phase 2)

- **Password hashing:** `scrypt` with random salt and constant-time comparison (`crypto.timingSafeEqual`).
- **Sessions:** Opaque random tokens generated per sign-in. Only the SHA-256 hash is persisted in the MySQL `sessions` table with expiry and revocation tracking.
- **Browser token handling:** The React frontend holds the Bearer token strictly in memory (`AuthContext`) and never writes credentials or tokens to `localStorage` or `sessionStorage`.
- **First-run setup:** One-time `POST /api/v1/auth/bootstrap-admin` creates the initial `platform_super_admin` and locks permanently (`409 BOOTSTRAP_LOCKED`).

## 4. Multi-Tenant Isolation Strategy (MySQL)

MySQL does **not** provide native Row-Level Security (RLS). Tenant isolation relies on strict enforcement across schema, middleware, and repositories:

1. **Tenant Column (`school_id`):** Every school-owned record carries a non-null `school_id` referencing `schools(id)`.
2. **Unique Platform/School Membership Constraint:** `SchoolMembership.tenantKey` stores `'__PLATFORM__'` for platform scope and `schoolId` for school scope so `@@unique([userId, tenantKey, scope])` prevents duplicates in MySQL InnoDB even when `school_id IS NULL`.
3. **Composite Foreign Keys (InnoDB):** Every cross-table relationship within a school references `(school_id, ref_id)` backed by `@@unique([schoolId, id])` on the parent table, preventing accidental cross-tenant links at the database level.
4. **Server-Authoritative Context:** `src/server/middleware/tenantContext.ts` resolves the active `schoolId` strictly from the authenticated user's verified active membership and rejects mismatched `x-school-id` headers, route params (`schoolId`), query params (`school_id`/`schoolId`), or body fields (`schoolId`/`school_id`) with `403 TENANT_MISMATCH`.
5. **Cross-School Relation Checks & Tests:** Relations without composite FKs (such as optional `FeeItem.classId`) and cross-entity invariants (`ExamScore` student membership in the exam's class and `academics` nested `teacher` filter) are explicitly verified in repositories inside `withTenantTransaction()`. School membership creation rejects disallowed/platform role keys such as `platform_super_admin`. Verified by `tests/phase2.test.ts`, `tests/phases3to5.test.ts`, `tests/phase6.test.ts`, and `tests/security_hardening.test.ts`.
6. **Parent Ward & Audience Isolation:** Guardian self-service endpoints (`/parents/my-children`, `/fees/my-invoices`, `/report-cards/student/:studentId/term/:termId`, `/certificates/my-certificates`) verify an active link in `student_guardian_links` within the same school. Parents receive only `published` examination scores, `issued` certificates, and published `all`/`parents`/ward-class notices. Teachers receive only published `all`/`teachers` notices.

## 5. Multi-Membership RBAC

One central user identity can hold multiple active memberships (for example, `teacher` in School A and `parent_guardian` in School B) and switch between them via `POST /api/v1/auth/switch-membership`.

Granular permission keys and the 8-role matrix live in `src/shared/permissions.ts` and are enforced on every protected route via `requirePermission(...)`.

## 6. Security Baseline, Audit Immutability & SMS Adapter

- Secrets live strictly in server-side `process.env` (never prefixed with `VITE_`).
- `DATABASE_URL` (`mysql://`) and `CORS_ALLOWED_ORIGIN` are validated on the server; wildcard CORS (`*`) is rejected.
- HTTP security headers (`X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `X-Request-Id`) are enabled.
- Malformed JSON requests return `400 INVALID_JSON`; unexpected errors return sanitized `500 INTERNAL_ERROR` payloads without stack traces or database details.
- **Audit-log immutability:** `src/server/modules/audit/repository.ts` is strictly append-only (no update/delete methods) and provides `appendWithTx` for transactional recording. Direct HTTP mutation routes (`POST`, `PUT`, `PATCH`, `DELETE`) return `405 AUDIT_LOG_IMMUTABLE`. `sanitizeAuditMetadata()` redacts sensitive keys (`password`, `secret`, `token`, `apiKey`, `authorization`, `cookie`, `hash`, etc.) before persistence. Optional DB triggers and least-privilege SQL templates live in `prisma/sql/mysql_hardening.sql`.
  - *Remaining trust boundary:* Database owners or infrastructure administrators with direct MySQL root/DDL privileges can still bypass triggers or alter tables. Production compliance requiring tamper-proof logs against privileged DB owners needs external WORM log shipping or separate-account immutable backups.
- **SMS provider-adapter architecture (`src/server/modules/sms/provider.ts`):**
  - Defines `SmsProviderAdapter` with strict lifecycle statuses: `queued`, `queued_no_gateway`, `accepted_by_provider`, `sent`, `delivered`, `failed`, and `unknown_pending`.
  - No unverified carrier endpoints are invented. When no verified live adapter is registered, `UnconfiguredSmsProviderAdapter` records `queued_no_gateway` even if `SMS_PROVIDER`/`SMS_API_KEY` env vars are populated.
  - Provider acceptance (`accepted_by_provider`) is never reported as confirmed delivery (`delivered`). Delivery updates arrive via `POST /api/v1/sms/webhooks/:provider`, verified in constant time with HMAC-SHA256 (`verifyHmacSha256Webhook`, failing closed with `503`/`401`), and applied monotonically via `canTransitionSmsStatus()`.
  - Sensitive keys are stripped from stored provider metadata (`sanitizeSmsProviderMetadata()`).
- **Concurrency-safe SMS wallet (`src/server/modules/sms/repository.ts`):**
  - Reserves credits atomically inside `withTenantTransaction()` using conditional `updateMany({ where: { creditBalance: { gte: creditsNeeded } }, data: { creditBalance: { decrement: creditsNeeded } } })`, preventing negative balances and double-spending across concurrent requests and multiple server instances.
  - Writes the `USAGE_DEBIT` ledger entry and `QUEUED` dispatch log in the same transaction; uses per-school unique `idempotencyKey` constraints to deduplicate retries safely.
  - Network I/O executes outside the DB transaction. Definitive pre-accept failures (`invalid_credentials`, `rate_limited`, `network_error`, `rejected`) trigger an atomic idempotent `REFUND` ledger entry; ambiguous timeouts (`unknown_pending`) retain the reservation pending reconciliation.
- **No unimplemented placeholder routes remain:** All 14 domain modules are implemented and enforce authentication and RBAC.

