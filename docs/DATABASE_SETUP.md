# Database Setup & Migration Guide (MySQL + Prisma)

## Strategy

- **Database:** MySQL (InnoDB, recommended MySQL 8.0+)
- **ORM:** Prisma (`@prisma/client` and `prisma`, both pinned to `6.19.3`)
- **Schema:** `prisma/schema.prisma` (30 models across Phases 2–6)
- **Connection Variable:** `DATABASE_URL` (server-side only, never committed)

Having `DATABASE_URL` present in `.env` marks configuration as present (`databaseConfigured: true`), **not** connected (`databaseConnectionStatus: "not_checked"`). Live connectivity is verified only when running Prisma migrations or queries against a running MySQL server. When `DATABASE_URL` is unset, EDUVO returns an honest `503 DATABASE_NOT_CONFIGURED` on database-backed endpoints.

---

## Schema Overview (30 Models)

### Phase 2 — Core Identity, Tenancy & Audit
1. `schools` (`School`) — Central tenant identity (`id` `CHAR(36)`, `code`, `name`, `region`, `contact_email`, `phone`, `address`, `status`, timestamps).
2. `users` (`User`) — Central user identity with salted `scrypt` `password_hash`.
3. `school_memberships` (`SchoolMembership`) — Connects `users` and `schools` (`tenant_key` solves MySQL NULL uniqueness for platform scope).
4. `role_assignments` (`RoleAssignment`) — Assigns one or more `RoleKey` values to a membership.
5. `sessions` (`Session`) — Stores only SHA-256 `token_hash`, `active_membership_id`, expiry, and revocation.
6. `audit_logs` (`AuditLog`) — Immutable audit records for privileged platform and tenant actions.

### Phase 3 — People & Academics
7. `academic_years` (`AcademicYear`) — School-scoped academic year ranges.
8. `academic_terms` (`AcademicTerm`) — Ghana 3-term calendar (`term_1`, `term_2`, `term_3`) linked by `(school_id, academic_year_id)`.
9. `school_classes` (`SchoolClass`) — Class levels and streams.
10. `subjects` (`Subject`) — Core and elective subject catalog.
11. `teacher_profiles` (`TeacherProfile`) — Staff rosters, qualifications, optional `user_id`, and tenant-scoped photo object key.
12. `class_subject_assignments` (`ClassSubjectAssignment`) — Verifies teacher authorization for class + subject score entry.
13. `students` (`Student`) — Admissions, class assignment, and tenant-scoped photo object key.
14. `guardians` (`Guardian`) — Parent/guardian contact records and optional `user_id`.
15. `student_guardian_links` (`StudentGuardianLink`) — Verified ward links scoped by `school_id`.

### Phase 4 — Examinations, Results & Report Cards
16. `grading_scale_bands` (`GradingScaleBand`) — Custom or default Ghana (`1`–`9`) grading bands.
17. `exams` (`Exam`) — Assessment definitions with CA/Exam max weights and lifecycle (`draft`, `open`, `closed`, `published`).
18. `exam_scores` (`ExamScore`) — Server-calculated totals, grade labels, and remarks per student/exam.
19. `report_card_remarks` (`ReportCardRemark`) — Class teacher, headteacher, and next-term-begins entries.

### Phase 5 — Fees, Payments (GHS) & SaaS Subscriptions
20. `fee_items` (`FeeItem`) — Mandatory/optional term fees in GHS (`DECIMAL(12,2)`).
21. `student_fee_invoices` (`StudentFeeInvoice`) — Generated term invoices with unique `invoice_number`, paid amount, and status.
22. `fee_payments` (`FeePayment`) — Official receipts (`RCP-YYYY-XXXXXX`) with non-destructive reversal columns (`reversed_at`, `reversal_reason`).
23. `subscription_plans` (`SubscriptionPlan`) — Platform SaaS plan catalog.
24. `school_subscriptions` (`SchoolSubscription`) — School subscription assignments and status.

### Phase 6 — Communications, SMS Billing & Certificates
25. `notices` (`Notice`) — School-wide, role, and class-targeted notices/announcements (`draft`, `published`, `archived`).
26. `sms_wallets` (`SmsWallet`) — Per-school SMS credit balance, `sender_id`, and `unit_cost_ghs`.
27. `sms_transactions` (`SmsTransaction`) — Immutable ledger of top-ups, metered debits, and idempotent refunds (`@@unique([schoolId, idempotencyKey])`).
28. `sms_dispatch_logs` (`SmsDispatchLog`) — SMS dispatch history with expanded status enum (`QUEUED`, `QUEUED_NO_GATEWAY`, `ACCEPTED_BY_PROVIDER`, `SENT`, `DELIVERED`, `FAILED`, `UNKNOWN_PENDING`), `idempotency_key`, `provider_message_id`, `provider_error_code`, sanitized `provider_metadata_json`, and `reconciled_at`.
29. `award_definitions` (`AwardDefinition`) — School-scoped academic, leadership, and conduct award definitions.
30. `student_certificates` (`StudentCertificate`) — Verifiable certificates (`CERT-YYYY-XXXXXX`) with non-destructive revocation.

*(6 Phase 2 + 9 Phase 3 + 4 Phase 4 + 5 Phase 5 + 6 Phase 6 = 30 tables in total; run `npm run prisma:studio` after migration to inspect every table.)*

---

## Committed Migration History

This repository includes a committed initial MySQL migration generated from `prisma/schema.prisma`:

- `prisma/migrations/migration_lock.toml` (`provider = "mysql"`)
- `prisma/migrations/20261222000000_init_eduvo_complete/migration.sql` (30 `CREATE TABLE` statements, composite tenant-scoped InnoDB FKs, indexes, and unique constraints)

An optional DBA defense-in-depth script is also included at **`prisma/sql/mysql_hardening.sql`** (not executed automatically by Prisma). It provides:
- `CHECK (credit_balance >= 0)` constraint template on `sms_wallets`
- `BEFORE UPDATE` and `BEFORE DELETE` immutability triggers on `audit_logs`
- Least-privilege MySQL application user `GRANT` template (no passwords included)

> **Never** commit real database credentials into migration files, SQL scripts, or GitHub.
> **Never** run destructive reset commands (`prisma migrate reset`) against an existing or production database.

---

## Local Setup on Windows 11 PowerShell (MySQL + Prisma)

1. Confirm MySQL 8.0+ is installed and running as a Windows service (`mysql --version`).
2. Create an empty database named `eduvo_dev` with UTF-8 (`utf8mb4`):
   ```sql
   CREATE DATABASE eduvo_dev
     CHARACTER SET utf8mb4
     COLLATE utf8mb4_unicode_ci;
   ```
3. Copy `.env.example` to `.env` in PowerShell:
   ```powershell
   Copy-Item .env.example .env
   ```
4. Edit `.env` and set `DATABASE_URL` with your **own local** MySQL credentials:
   ```env
   DATABASE_URL=mysql://YOUR_LOCAL_USER:YOUR_LOCAL_PASSWORD@localhost:3306/eduvo_dev
   ```
   Never commit `.env` to GitHub. URL-encode special characters in passwords (`@`, `#`, `/`, `:`).
5. Validate the Prisma schema and generate the client:
   ```powershell
   npm run prisma:validate
   npm run prisma:generate
   ```
6. Apply the **committed** migration history to your clean database:
   ```powershell
   npm run prisma:migrate:deploy
   ```
   Check status afterward:
   ```powershell
   npx prisma migrate status
   ```
7. *(Optional DBA hardening)* Review and apply `prisma/sql/mysql_hardening.sql` using a privileged MySQL account on your local/staging/production server.
8. Start the server (`npm run dev`), open `http://localhost:3000`, and complete the one-time **Initial setup** for Platform Super Admin.
9. Inspect tables visually with `npm run prisma:studio`.

### Development vs Production Migration Rules

- **Local development (only when creating a new migration after editing `prisma/schema.prisma`):**
  ```powershell
  npm run prisma:migrate:dev -- --name describe_your_change
  ```
- **Staging and production (always use committed migrations):**
  ```powershell
  npm run prisma:migrate:deploy
  ```

### Verification Still Requiring a Live MySQL Server

Because no live MySQL instance is available inside the cloud build environment, the following checks must be run on your local Windows 11 MySQL server before production go-live:
- Applying `20261222000000_init_eduvo_complete/migration.sql` to a clean MySQL 8.0+ database via `npm run prisma:migrate:deploy`
- Confirming `npx prisma migrate status` reports the schema is up to date
- Executing `prisma/sql/mysql_hardening.sql` and verifying `audit_logs` rejects direct `UPDATE`/`DELETE` and `sms_wallets` rejects negative balances
- Running two concurrent HTTP `POST /api/v1/sms/dispatch` requests against live MySQL InnoDB to confirm row-level locking prevents double-spending

