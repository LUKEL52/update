# Phase 6 Checklist — Communications, SMS Billing & Certificates

## Implemented (Code & Automated Tests)

### 1. Communication & Notifications (`communications`)
- [x] MySQL Prisma model `Notice` (`notices`) with tenant-scoped composite InnoDB FKs to `schools`, `academic_terms`, and `school_classes`
- [x] Notice targeting for `all`, `parents`, `teachers`, and `class`, with categories (`general`, `exam`, `fee_reminder`, `event`, `urgent`)
- [x] Lifecycle management (`draft`, `published`, `archived`) via `PATCH /api/v1/communications/:noticeId/status`
- [x] Strict audience & ward-class scoping on `GET /api/v1/communications/my-notices` (teachers see published `all`/`teachers`; parents see published `all`/`parents` + linked wards' classes)
- [x] Wired into School Admin (`Communications`), Teacher (`Notices & Exam Updates`), and Parent (`School & Exam Notices`) portals

### 2. SMS Usage Tracking & Billing (`sms`) — Hardened
- [x] MySQL Prisma models `SmsWallet` (`sms_wallets`), `SmsTransaction` (`sms_transactions`), and `SmsDispatchLog` (`sms_dispatch_logs`) with unique `idempotency_key`, `provider_message_id`, `provider_error_code`, `provider_metadata_json`, and `reconciled_at`
- [x] Platform Super Admin wallet oversight (`GET /api/v1/sms/wallets`) and GHS credit top-ups (`POST /api/v1/sms/top-up`, guarded by `platform.sms.manage`)
- [x] Provider-adapter architecture (`src/server/modules/sms/provider.ts`) distinguishing `queued`, `queued_no_gateway`, `accepted_by_provider`, `sent`, `delivered`, `failed`, and `unknown_pending`
- [x] Safe `UnconfiguredSmsProviderAdapter` default: never fakes `sent` even if `SMS_PROVIDER`/`SMS_API_KEY` are set to an unregistered provider
- [x] Atomic conditional credit deduction (`creditBalance >= creditsNeeded`), transactional `USAGE_DEBIT` + `QUEUED` log, per-school idempotency deduplication, and automatic idempotent `REFUND` on definitive pre-accept failure
- [x] Error classification: timeouts become `unknown_pending` (credits retained pending reconciliation); invalid credentials, rate limits, network errors, and rejections become `failed` (credits refunded)
- [x] HMAC-SHA256 verified webhook route (`POST /api/v1/sms/webhooks/:provider`) with monotonic delivery-status reconciliation (`canTransitionSmsStatus`) and secret-stripped metadata
- [x] `GET /api/health` reports `smsConfigured` boolean without exposing secrets
- [x] Wired into Platform Super Admin (`SMS Billing`) and School Admin (`SMS & Credits`) portals with client-generated per-dispatch idempotency keys

### 3. Certificates & Academic Awards (`certificates`)
- [x] MySQL Prisma models `AwardDefinition` (`award_definitions`) and `StudentCertificate` (`student_certificates`) with composite tenant-scoped InnoDB FKs
- [x] School award definitions (`GET / POST /api/v1/certificates/awards`)
- [x] Verifiable certificate issuance (`CERT-YYYY-XXXXXX`) via `POST /api/v1/certificates`
- [x] Non-destructive revocation with required reason and audit log (`POST /api/v1/certificates/:certificateId/revoke`)
- [x] Parent ward-only issued certificate endpoint (`GET /api/v1/certificates/my-certificates`)
- [x] Printable formal certificate component (`CertificateView.tsx` with `window.print()` and revoked watermark banner)
- [x] Wired into School Admin (`Certificates & Awards`) and Parent (`Certificates & Awards`) portals

### 4. Security, Migration History & Cleanup
- [x] Committed initial MySQL Prisma migration (`prisma/migrations/20261222000000_init_eduvo_complete/migration.sql` + `migration_lock.toml`)
- [x] Optional DBA hardening SQL (`prisma/sql/mysql_hardening.sql`) for `CHECK (credit_balance >= 0)`, `audit_logs` immutability triggers, and least-privilege grants
- [x] Append-only audit repository, `sanitizeAuditMetadata()` secret redaction, and explicit `405 AUDIT_LOG_IMMUTABLE` HTTP guards
- [x] Tenant mismatch enforcement across header, param, query, and body (`schoolId`/`school_id`), plus cross-school `FeeItem.classId` and `ExamScore` student-in-class checks
- [x] Hardened membership validation rejecting `platform_super_admin` escalation in school membership requests
- [x] All 14 domain modules marked `implemented` in `src/shared/constants.ts`; zero `501 NOT_IMPLEMENTED_PHASE_6` routes remain
- [x] Automated test suites: original Phase 1–6 suites plus `tests/sms_hardening.test.ts` and `tests/security_hardening.test.ts`

## Awaiting Local Environment / Live Credentials
- [ ] Run MySQL 8.0+ locally on Windows 11 and set `DATABASE_URL` in `.env`
- [ ] Apply committed migrations: `npm run prisma:migrate:deploy` and verify with `npx prisma migrate status`
- [ ] *(Optional DBA)* Apply `prisma/sql/mysql_hardening.sql` with a privileged MySQL account
- [ ] Run live MySQL concurrency test for simultaneous `POST /api/v1/sms/dispatch` requests
- [ ] *(Optional for live SMS)* Select a verified SMS carrier, implement its adapter in `src/server/modules/sms/provider.ts`, and configure `SMS_PROVIDER`, `SMS_API_KEY`, `SMS_SENDER_ID`, and `SMS_WEBHOOK_SECRET` in server `.env`

