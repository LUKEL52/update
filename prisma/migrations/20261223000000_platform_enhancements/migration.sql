-- EDUVO Incremental Safe Migration: Platform Enhancements (Avatars, School Identity & Proprietor Contacts)
-- Strictly additive: preserves all existing schools, users, students, and relational constraints.
-- Apply with: npm run prisma:migrate:deploy

ALTER TABLE `schools`
    ADD COLUMN `logo_object_key` VARCHAR(255) NULL AFTER `region`,
    ADD COLUMN `proprietor_name` VARCHAR(150) NULL AFTER `address`,
    ADD COLUMN `proprietor_phone` VARCHAR(40) NULL AFTER `proprietor_name`,
    ADD COLUMN `proprietor_email` VARCHAR(254) NULL AFTER `proprietor_phone`;

ALTER TABLE `users`
    ADD COLUMN `avatar_object_key` VARCHAR(255) NULL AFTER `full_name`;
