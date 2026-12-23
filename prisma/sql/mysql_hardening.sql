-- EDUVO MySQL Database-Level Hardening Script (Reference — Apply as DBA)
--
-- IMPORTANT:
-- - This file is NOT executed automatically by `prisma migrate deploy` so that
--   Prisma's schema diff and migration history remain cleanly managed.
-- - Review with your database administrator before applying to staging/production.
-- - Never store real database passwords or credentials in this file.
-- - Replace `eduvo_prod` and `eduvo_app` with your target database and app user.
--
-- Trust boundary note:
-- Triggers and restricted app-user privileges protect against accidental or
-- unauthorized application-level mutations. They do NOT protect against a
-- privileged MySQL root/database-owner account dropping triggers or altering
-- tables directly. For stronger compliance, ship audit logs continuously to an
-- external write-once (WORM) / append-only log store controlled by a separate role.

-- 1. Enforce non-negative SMS credit wallet balance at the MySQL storage layer
--    (Requires MySQL 8.0.16+ where CHECK constraints are actively enforced).
ALTER TABLE `sms_wallets`
  ADD CONSTRAINT `chk_sms_wallets_non_negative_balance`
  CHECK (`credit_balance` >= 0);

-- 2. Append-only protection triggers on `audit_logs`
--    Blocks accidental or application-initiated UPDATE and DELETE statements.
DELIMITER $$

CREATE TRIGGER `trg_audit_logs_prevent_update`
BEFORE UPDATE ON `audit_logs`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'EDUVO audit_logs records are append-only and cannot be updated.';
END$$

CREATE TRIGGER `trg_audit_logs_prevent_delete`
BEFORE DELETE ON `audit_logs`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'EDUVO audit_logs records are append-only and cannot be deleted.';
END$$

DELIMITER ;

-- 3. Least-privilege application user GRANT template (run as DBA, NOT app user)
--    The runtime application user only needs SELECT and INSERT on `audit_logs`,
--    never UPDATE, DELETE, DROP, or ALTER.
--
-- Example (uncomment and substitute your own user/host/database outside Git):
--   REVOKE ALL PRIVILEGES ON `eduvo_prod`.* FROM 'eduvo_app'@'%';
--   GRANT SELECT, INSERT, UPDATE, DELETE ON `eduvo_prod`.* TO 'eduvo_app'@'%';
--   REVOKE UPDATE, DELETE ON `eduvo_prod`.`audit_logs` FROM 'eduvo_app'@'%';
--   GRANT SELECT, INSERT ON `eduvo_prod`.`audit_logs` TO 'eduvo_app'@'%';
--   FLUSH PRIVILEGES;
--
-- Note: Use a separate migration-deployer DB user for `prisma migrate deploy`.
