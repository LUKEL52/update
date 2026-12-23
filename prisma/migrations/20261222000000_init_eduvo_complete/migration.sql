-- CreateTable
CREATE TABLE `schools` (
    `id` CHAR(36) NOT NULL,
    `code` VARCHAR(20) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `region` VARCHAR(80) NOT NULL,
    `contact_email` VARCHAR(254) NULL,
    `phone` VARCHAR(40) NULL,
    `address` VARCHAR(255) NULL,
    `status` ENUM('PENDING_ACTIVATION', 'ACTIVE', 'SUSPENDED') NOT NULL DEFAULT 'PENDING_ACTIVATION',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `schools_code_key`(`code`),
    INDEX `schools_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `users` (
    `id` CHAR(36) NOT NULL,
    `email` VARCHAR(254) NOT NULL,
    `full_name` VARCHAR(150) NOT NULL,
    `password_hash` TEXT NULL,
    `is_platform_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `users_email_key`(`email`),
    INDEX `users_is_platform_active_idx`(`is_platform_active`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `school_memberships` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `school_id` CHAR(36) NULL,
    `tenant_key` VARCHAR(36) NOT NULL,
    `scope` ENUM('PLATFORM', 'SCHOOL') NOT NULL,
    `status` ENUM('INVITED', 'ACTIVE', 'REVOKED') NOT NULL DEFAULT 'INVITED',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `school_memberships_school_id_status_idx`(`school_id`, `status`),
    INDEX `school_memberships_user_id_status_idx`(`user_id`, `status`),
    UNIQUE INDEX `school_memberships_user_id_tenant_key_scope_key`(`user_id`, `tenant_key`, `scope`),
    UNIQUE INDEX `school_memberships_school_id_id_key`(`school_id`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `role_assignments` (
    `id` CHAR(36) NOT NULL,
    `membership_id` CHAR(36) NOT NULL,
    `role_key` ENUM('PLATFORM_SUPER_ADMIN', 'PROPRIETOR', 'HEADTEACHER', 'ACCOUNTANT', 'SECRETARY', 'ACADEMIC_OFFICER', 'TEACHER', 'PARENT_GUARDIAN') NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `role_assignments_role_key_idx`(`role_key`),
    UNIQUE INDEX `role_assignments_membership_id_role_key_key`(`membership_id`, `role_key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sessions` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `token_hash` CHAR(64) NOT NULL,
    `active_membership_id` CHAR(36) NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `revoked_at` DATETIME(3) NULL,
    `user_agent` VARCHAR(255) NULL,
    `ip_address` VARCHAR(64) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `sessions_token_hash_key`(`token_hash`),
    INDEX `sessions_user_id_expires_at_idx`(`user_id`, `expires_at`),
    INDEX `sessions_active_membership_id_idx`(`active_membership_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `audit_logs` (
    `id` CHAR(36) NOT NULL,
    `actor_user_id` CHAR(36) NOT NULL,
    `school_id` CHAR(36) NULL,
    `action` VARCHAR(100) NOT NULL,
    `resource_type` VARCHAR(64) NOT NULL,
    `resource_id` VARCHAR(64) NULL,
    `metadata_json` TEXT NULL,
    `request_id` VARCHAR(64) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `audit_logs_school_id_created_at_idx`(`school_id`, `created_at`),
    INDEX `audit_logs_actor_user_id_created_at_idx`(`actor_user_id`, `created_at`),
    INDEX `audit_logs_action_idx`(`action`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `academic_years` (
    `id` CHAR(36) NOT NULL,
    `school_id` CHAR(36) NOT NULL,
    `label` VARCHAR(32) NOT NULL,
    `start_date` DATE NOT NULL,
    `end_date` DATE NOT NULL,
    `is_current` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `academic_years_school_id_is_current_idx`(`school_id`, `is_current`),
    UNIQUE INDEX `academic_years_school_id_label_key`(`school_id`, `label`),
    UNIQUE INDEX `academic_years_school_id_id_key`(`school_id`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `academic_terms` (
    `id` CHAR(36) NOT NULL,
    `school_id` CHAR(36) NOT NULL,
    `academic_year_id` CHAR(36) NOT NULL,
    `name` ENUM('TERM_1', 'TERM_2', 'TERM_3') NOT NULL,
    `start_date` DATE NOT NULL,
    `end_date` DATE NOT NULL,
    `is_current` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `academic_terms_school_id_is_current_idx`(`school_id`, `is_current`),
    UNIQUE INDEX `academic_terms_school_id_academic_year_id_name_key`(`school_id`, `academic_year_id`, `name`),
    UNIQUE INDEX `academic_terms_school_id_id_key`(`school_id`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `school_classes` (
    `id` CHAR(36) NOT NULL,
    `school_id` CHAR(36) NOT NULL,
    `name` VARCHAR(80) NOT NULL,
    `level` VARCHAR(40) NOT NULL,
    `stream` VARCHAR(20) NULL,
    `capacity` INTEGER NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `school_classes_school_id_level_idx`(`school_id`, `level`),
    UNIQUE INDEX `school_classes_school_id_name_key`(`school_id`, `name`),
    UNIQUE INDEX `school_classes_school_id_id_key`(`school_id`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `subjects` (
    `id` CHAR(36) NOT NULL,
    `school_id` CHAR(36) NOT NULL,
    `code` VARCHAR(20) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `is_core` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `subjects_school_id_code_key`(`school_id`, `code`),
    UNIQUE INDEX `subjects_school_id_id_key`(`school_id`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `teacher_profiles` (
    `id` CHAR(36) NOT NULL,
    `school_id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NULL,
    `staff_code` VARCHAR(32) NOT NULL,
    `full_name` VARCHAR(150) NOT NULL,
    `email` VARCHAR(254) NULL,
    `phone` VARCHAR(40) NULL,
    `qualification` VARCHAR(120) NULL,
    `photo_object_key` VARCHAR(255) NULL,
    `status` ENUM('ACTIVE', 'ON_LEAVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `teacher_profiles_school_id_user_id_idx`(`school_id`, `user_id`),
    INDEX `teacher_profiles_school_id_status_idx`(`school_id`, `status`),
    UNIQUE INDEX `teacher_profiles_school_id_staff_code_key`(`school_id`, `staff_code`),
    UNIQUE INDEX `teacher_profiles_school_id_id_key`(`school_id`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `class_subject_assignments` (
    `id` CHAR(36) NOT NULL,
    `school_id` CHAR(36) NOT NULL,
    `class_id` CHAR(36) NOT NULL,
    `subject_id` CHAR(36) NOT NULL,
    `teacher_id` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `class_subject_assignments_school_id_teacher_id_idx`(`school_id`, `teacher_id`),
    UNIQUE INDEX `class_subject_assignments_school_id_class_id_subject_id_key`(`school_id`, `class_id`, `subject_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `students` (
    `id` CHAR(36) NOT NULL,
    `school_id` CHAR(36) NOT NULL,
    `admission_number` VARCHAR(32) NOT NULL,
    `first_name` VARCHAR(80) NOT NULL,
    `last_name` VARCHAR(80) NOT NULL,
    `gender` ENUM('FEMALE', 'MALE', 'OTHER') NOT NULL,
    `date_of_birth` DATE NULL,
    `class_id` CHAR(36) NOT NULL,
    `house` VARCHAR(60) NULL,
    `photo_object_key` VARCHAR(255) NULL,
    `status` ENUM('ACTIVE', 'GRADUATED', 'TRANSFERRED', 'WITHDRAWN') NOT NULL DEFAULT 'ACTIVE',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `students_school_id_class_id_idx`(`school_id`, `class_id`),
    INDEX `students_school_id_status_idx`(`school_id`, `status`),
    UNIQUE INDEX `students_school_id_admission_number_key`(`school_id`, `admission_number`),
    UNIQUE INDEX `students_school_id_id_key`(`school_id`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `guardians` (
    `id` CHAR(36) NOT NULL,
    `school_id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NULL,
    `full_name` VARCHAR(150) NOT NULL,
    `email` VARCHAR(254) NULL,
    `phone` VARCHAR(40) NOT NULL,
    `occupation` VARCHAR(100) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `guardians_school_id_user_id_idx`(`school_id`, `user_id`),
    INDEX `guardians_school_id_phone_idx`(`school_id`, `phone`),
    UNIQUE INDEX `guardians_school_id_id_key`(`school_id`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `student_guardian_links` (
    `id` CHAR(36) NOT NULL,
    `school_id` CHAR(36) NOT NULL,
    `student_id` CHAR(36) NOT NULL,
    `guardian_id` CHAR(36) NOT NULL,
    `relationship` VARCHAR(40) NOT NULL,
    `is_primary` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `student_guardian_links_school_id_guardian_id_idx`(`school_id`, `guardian_id`),
    UNIQUE INDEX `student_guardian_links_school_id_student_id_guardian_id_key`(`school_id`, `student_id`, `guardian_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `grading_scale_bands` (
    `id` CHAR(36) NOT NULL,
    `school_id` CHAR(36) NOT NULL,
    `label` VARCHAR(16) NOT NULL,
    `min_score` DECIMAL(5, 2) NOT NULL,
    `max_score` DECIMAL(5, 2) NOT NULL,
    `grade_point` INTEGER NOT NULL,
    `remark` VARCHAR(60) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `grading_scale_bands_school_id_grade_point_idx`(`school_id`, `grade_point`),
    UNIQUE INDEX `grading_scale_bands_school_id_label_key`(`school_id`, `label`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `exams` (
    `id` CHAR(36) NOT NULL,
    `school_id` CHAR(36) NOT NULL,
    `term_id` CHAR(36) NOT NULL,
    `class_id` CHAR(36) NOT NULL,
    `subject_id` CHAR(36) NOT NULL,
    `title` VARCHAR(120) NOT NULL,
    `ca_max_score` DECIMAL(5, 2) NOT NULL DEFAULT 30.00,
    `exam_max_score` DECIMAL(5, 2) NOT NULL DEFAULT 70.00,
    `status` ENUM('DRAFT', 'OPEN', 'CLOSED', 'PUBLISHED') NOT NULL DEFAULT 'DRAFT',
    `published_at` DATETIME(3) NULL,
    `published_by_user_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `exams_school_id_status_idx`(`school_id`, `status`),
    UNIQUE INDEX `exams_school_id_term_id_class_id_subject_id_key`(`school_id`, `term_id`, `class_id`, `subject_id`),
    UNIQUE INDEX `exams_school_id_id_key`(`school_id`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `exam_scores` (
    `id` CHAR(36) NOT NULL,
    `school_id` CHAR(36) NOT NULL,
    `exam_id` CHAR(36) NOT NULL,
    `student_id` CHAR(36) NOT NULL,
    `ca_score` DECIMAL(5, 2) NOT NULL,
    `exam_score` DECIMAL(5, 2) NOT NULL,
    `total_score` DECIMAL(5, 2) NOT NULL,
    `grade_label` VARCHAR(16) NOT NULL,
    `remark` VARCHAR(60) NOT NULL,
    `entered_by_user_id` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `exam_scores_school_id_student_id_idx`(`school_id`, `student_id`),
    UNIQUE INDEX `exam_scores_school_id_exam_id_student_id_key`(`school_id`, `exam_id`, `student_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `report_card_remarks` (
    `id` CHAR(36) NOT NULL,
    `school_id` CHAR(36) NOT NULL,
    `term_id` CHAR(36) NOT NULL,
    `student_id` CHAR(36) NOT NULL,
    `class_teacher_remark` VARCHAR(500) NULL,
    `headteacher_remark` VARCHAR(500) NULL,
    `next_term_begins` DATE NULL,
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `report_card_remarks_school_id_term_id_student_id_key`(`school_id`, `term_id`, `student_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `fee_items` (
    `id` CHAR(36) NOT NULL,
    `school_id` CHAR(36) NOT NULL,
    `term_id` CHAR(36) NOT NULL,
    `class_id` CHAR(36) NULL,
    `name` VARCHAR(120) NOT NULL,
    `amount_ghs` DECIMAL(12, 2) NOT NULL,
    `is_mandatory` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `fee_items_school_id_term_id_idx`(`school_id`, `term_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `student_fee_invoices` (
    `id` CHAR(36) NOT NULL,
    `school_id` CHAR(36) NOT NULL,
    `term_id` CHAR(36) NOT NULL,
    `student_id` CHAR(36) NOT NULL,
    `invoice_number` VARCHAR(40) NOT NULL,
    `total_amount_ghs` DECIMAL(12, 2) NOT NULL,
    `paid_amount_ghs` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    `status` ENUM('UNPAID', 'PARTIAL', 'PAID', 'VOID') NOT NULL DEFAULT 'UNPAID',
    `due_date` DATE NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `student_fee_invoices_school_id_term_id_status_idx`(`school_id`, `term_id`, `status`),
    INDEX `student_fee_invoices_school_id_student_id_idx`(`school_id`, `student_id`),
    UNIQUE INDEX `student_fee_invoices_school_id_invoice_number_key`(`school_id`, `invoice_number`),
    UNIQUE INDEX `student_fee_invoices_school_id_id_key`(`school_id`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `fee_payments` (
    `id` CHAR(36) NOT NULL,
    `school_id` CHAR(36) NOT NULL,
    `invoice_id` CHAR(36) NOT NULL,
    `receipt_number` VARCHAR(40) NOT NULL,
    `amount_ghs` DECIMAL(12, 2) NOT NULL,
    `method` ENUM('CASH', 'MOBILE_MONEY', 'BANK_TRANSFER', 'CHEQUE') NOT NULL,
    `reference` VARCHAR(80) NULL,
    `paid_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `recorded_by_user_id` CHAR(36) NOT NULL,
    `reversed_at` DATETIME(3) NULL,
    `reversed_by_user_id` CHAR(36) NULL,
    `reversal_reason` VARCHAR(255) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `fee_payments_school_id_invoice_id_idx`(`school_id`, `invoice_id`),
    INDEX `fee_payments_school_id_paid_at_idx`(`school_id`, `paid_at`),
    UNIQUE INDEX `fee_payments_school_id_receipt_number_key`(`school_id`, `receipt_number`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `subscription_plans` (
    `id` CHAR(36) NOT NULL,
    `code` VARCHAR(32) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `billing_cycle` ENUM('TERMLY', 'ANNUAL') NOT NULL,
    `price_ghs` DECIMAL(12, 2) NOT NULL,
    `max_students` INTEGER NOT NULL,
    `max_staff` INTEGER NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `subscription_plans_code_key`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `school_subscriptions` (
    `id` CHAR(36) NOT NULL,
    `school_id` CHAR(36) NOT NULL,
    `plan_id` CHAR(36) NOT NULL,
    `status` ENUM('TRIAL', 'ACTIVE', 'PAST_DUE', 'EXPIRED', 'CANCELLED') NOT NULL DEFAULT 'TRIAL',
    `start_date` DATE NOT NULL,
    `end_date` DATE NOT NULL,
    `amount_ghs` DECIMAL(12, 2) NOT NULL,
    `notes` VARCHAR(255) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `school_subscriptions_school_id_status_idx`(`school_id`, `status`),
    INDEX `school_subscriptions_end_date_idx`(`end_date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `notices` (
    `id` CHAR(36) NOT NULL,
    `school_id` CHAR(36) NOT NULL,
    `title` VARCHAR(140) NOT NULL,
    `body` TEXT NOT NULL,
    `category` ENUM('ANNOUNCEMENT', 'EXAM_NOTICE', 'FEE_REMINDER', 'GENERAL') NOT NULL DEFAULT 'ANNOUNCEMENT',
    `audience` ENUM('ALL', 'PARENTS', 'TEACHERS', 'CLASS') NOT NULL DEFAULT 'ALL',
    `target_class_id` CHAR(36) NULL,
    `status` ENUM('DRAFT', 'PUBLISHED', 'ARCHIVED') NOT NULL DEFAULT 'DRAFT',
    `published_at` DATETIME(3) NULL,
    `created_by_user_id` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `notices_school_id_status_published_at_idx`(`school_id`, `status`, `published_at`),
    INDEX `notices_school_id_audience_idx`(`school_id`, `audience`),
    UNIQUE INDEX `notices_school_id_id_key`(`school_id`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sms_wallets` (
    `id` CHAR(36) NOT NULL,
    `school_id` CHAR(36) NOT NULL,
    `sender_id` VARCHAR(11) NULL,
    `credit_balance` INTEGER NOT NULL DEFAULT 0,
    `unit_cost_ghs` DECIMAL(6, 4) NOT NULL DEFAULT 0.0500,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `sms_wallets_school_id_key`(`school_id`),
    UNIQUE INDEX `sms_wallets_school_id_id_key`(`school_id`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sms_transactions` (
    `id` CHAR(36) NOT NULL,
    `school_id` CHAR(36) NOT NULL,
    `wallet_id` CHAR(36) NOT NULL,
    `type` ENUM('TOP_UP', 'USAGE_DEBIT', 'REFUND') NOT NULL,
    `credits` INTEGER NOT NULL,
    `amount_ghs` DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    `reference` VARCHAR(80) NULL,
    `idempotency_key` VARCHAR(128) NULL,
    `notes` VARCHAR(255) NULL,
    `recorded_by_user_id` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `sms_transactions_school_id_created_at_idx`(`school_id`, `created_at`),
    UNIQUE INDEX `sms_transactions_school_id_idempotency_key_key`(`school_id`, `idempotency_key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sms_dispatch_logs` (
    `id` CHAR(36) NOT NULL,
    `school_id` CHAR(36) NOT NULL,
    `wallet_id` CHAR(36) NOT NULL,
    `idempotency_key` VARCHAR(128) NULL,
    `audience` ENUM('ALL', 'PARENTS', 'TEACHERS', 'CLASS') NOT NULL DEFAULT 'PARENTS',
    `recipient_count` INTEGER NOT NULL,
    `segments` INTEGER NOT NULL DEFAULT 1,
    `credits_used` INTEGER NOT NULL,
    `unit_cost_ghs` DECIMAL(6, 4) NOT NULL,
    `total_cost_ghs` DECIMAL(12, 2) NOT NULL,
    `message_preview` VARCHAR(320) NOT NULL,
    `sender_id` VARCHAR(11) NULL,
    `status` ENUM('QUEUED', 'QUEUED_NO_GATEWAY', 'ACCEPTED_BY_PROVIDER', 'SENT', 'DELIVERED', 'FAILED', 'UNKNOWN_PENDING') NOT NULL DEFAULT 'QUEUED_NO_GATEWAY',
    `provider_name` VARCHAR(40) NOT NULL,
    `provider_message_id` VARCHAR(128) NULL,
    `provider_error_code` VARCHAR(64) NULL,
    `provider_note` VARCHAR(255) NULL,
    `provider_metadata_json` TEXT NULL,
    `reconciled_at` DATETIME(3) NULL,
    `created_by_user_id` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `sms_dispatch_logs_school_id_created_at_idx`(`school_id`, `created_at`),
    INDEX `sms_dispatch_logs_school_id_status_idx`(`school_id`, `status`),
    INDEX `sms_dispatch_logs_provider_message_id_idx`(`provider_message_id`),
    UNIQUE INDEX `sms_dispatch_logs_school_id_idempotency_key_key`(`school_id`, `idempotency_key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `award_definitions` (
    `id` CHAR(36) NOT NULL,
    `school_id` CHAR(36) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `category` ENUM('ACADEMIC_EXCELLENCE', 'MOST_IMPROVED', 'SUBJECT_AWARD', 'LEADERSHIP', 'GRADUATION', 'SPECIAL_HONOUR') NOT NULL,
    `description` VARCHAR(255) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `award_definitions_school_id_name_key`(`school_id`, `name`),
    UNIQUE INDEX `award_definitions_school_id_id_key`(`school_id`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `student_certificates` (
    `id` CHAR(36) NOT NULL,
    `school_id` CHAR(36) NOT NULL,
    `student_id` CHAR(36) NOT NULL,
    `term_id` CHAR(36) NOT NULL,
    `award_id` CHAR(36) NULL,
    `certificate_number` VARCHAR(40) NOT NULL,
    `title` VARCHAR(140) NOT NULL,
    `category` ENUM('ACADEMIC_EXCELLENCE', 'MOST_IMPROVED', 'SUBJECT_AWARD', 'LEADERSHIP', 'GRADUATION', 'SPECIAL_HONOUR') NOT NULL,
    `citation` VARCHAR(500) NULL,
    `status` ENUM('ISSUED', 'REVOKED') NOT NULL DEFAULT 'ISSUED',
    `issued_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `issued_by_user_id` CHAR(36) NOT NULL,
    `revoked_at` DATETIME(3) NULL,
    `revoked_by_user_id` CHAR(36) NULL,
    `revocation_reason` VARCHAR(255) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `student_certificates_school_id_student_id_idx`(`school_id`, `student_id`),
    INDEX `student_certificates_school_id_term_id_idx`(`school_id`, `term_id`),
    INDEX `student_certificates_school_id_status_idx`(`school_id`, `status`),
    UNIQUE INDEX `student_certificates_school_id_certificate_number_key`(`school_id`, `certificate_number`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `school_memberships` ADD CONSTRAINT `school_memberships_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `school_memberships` ADD CONSTRAINT `school_memberships_school_id_fkey` FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `role_assignments` ADD CONSTRAINT `role_assignments_membership_id_fkey` FOREIGN KEY (`membership_id`) REFERENCES `school_memberships`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sessions` ADD CONSTRAINT `sessions_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sessions` ADD CONSTRAINT `sessions_active_membership_id_fkey` FOREIGN KEY (`active_membership_id`) REFERENCES `school_memberships`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `audit_logs` ADD CONSTRAINT `audit_logs_actor_user_id_fkey` FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `audit_logs` ADD CONSTRAINT `audit_logs_school_id_fkey` FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `academic_years` ADD CONSTRAINT `academic_years_school_id_fkey` FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `academic_terms` ADD CONSTRAINT `academic_terms_school_id_fkey` FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `academic_terms` ADD CONSTRAINT `academic_terms_school_id_academic_year_id_fkey` FOREIGN KEY (`school_id`, `academic_year_id`) REFERENCES `academic_years`(`school_id`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `school_classes` ADD CONSTRAINT `school_classes_school_id_fkey` FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `subjects` ADD CONSTRAINT `subjects_school_id_fkey` FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `teacher_profiles` ADD CONSTRAINT `teacher_profiles_school_id_fkey` FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `teacher_profiles` ADD CONSTRAINT `teacher_profiles_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `class_subject_assignments` ADD CONSTRAINT `class_subject_assignments_school_id_fkey` FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `class_subject_assignments` ADD CONSTRAINT `class_subject_assignments_school_id_class_id_fkey` FOREIGN KEY (`school_id`, `class_id`) REFERENCES `school_classes`(`school_id`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `class_subject_assignments` ADD CONSTRAINT `class_subject_assignments_school_id_subject_id_fkey` FOREIGN KEY (`school_id`, `subject_id`) REFERENCES `subjects`(`school_id`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `class_subject_assignments` ADD CONSTRAINT `class_subject_assignments_school_id_teacher_id_fkey` FOREIGN KEY (`school_id`, `teacher_id`) REFERENCES `teacher_profiles`(`school_id`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `students` ADD CONSTRAINT `students_school_id_fkey` FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `students` ADD CONSTRAINT `students_school_id_class_id_fkey` FOREIGN KEY (`school_id`, `class_id`) REFERENCES `school_classes`(`school_id`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `guardians` ADD CONSTRAINT `guardians_school_id_fkey` FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `guardians` ADD CONSTRAINT `guardians_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `student_guardian_links` ADD CONSTRAINT `student_guardian_links_school_id_fkey` FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `student_guardian_links` ADD CONSTRAINT `student_guardian_links_school_id_student_id_fkey` FOREIGN KEY (`school_id`, `student_id`) REFERENCES `students`(`school_id`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `student_guardian_links` ADD CONSTRAINT `student_guardian_links_school_id_guardian_id_fkey` FOREIGN KEY (`school_id`, `guardian_id`) REFERENCES `guardians`(`school_id`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `grading_scale_bands` ADD CONSTRAINT `grading_scale_bands_school_id_fkey` FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `exams` ADD CONSTRAINT `exams_school_id_fkey` FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `exams` ADD CONSTRAINT `exams_school_id_term_id_fkey` FOREIGN KEY (`school_id`, `term_id`) REFERENCES `academic_terms`(`school_id`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `exams` ADD CONSTRAINT `exams_school_id_class_id_fkey` FOREIGN KEY (`school_id`, `class_id`) REFERENCES `school_classes`(`school_id`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `exams` ADD CONSTRAINT `exams_school_id_subject_id_fkey` FOREIGN KEY (`school_id`, `subject_id`) REFERENCES `subjects`(`school_id`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `exam_scores` ADD CONSTRAINT `exam_scores_school_id_fkey` FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `exam_scores` ADD CONSTRAINT `exam_scores_school_id_exam_id_fkey` FOREIGN KEY (`school_id`, `exam_id`) REFERENCES `exams`(`school_id`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `exam_scores` ADD CONSTRAINT `exam_scores_school_id_student_id_fkey` FOREIGN KEY (`school_id`, `student_id`) REFERENCES `students`(`school_id`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `report_card_remarks` ADD CONSTRAINT `report_card_remarks_school_id_fkey` FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `report_card_remarks` ADD CONSTRAINT `report_card_remarks_school_id_term_id_fkey` FOREIGN KEY (`school_id`, `term_id`) REFERENCES `academic_terms`(`school_id`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `report_card_remarks` ADD CONSTRAINT `report_card_remarks_school_id_student_id_fkey` FOREIGN KEY (`school_id`, `student_id`) REFERENCES `students`(`school_id`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fee_items` ADD CONSTRAINT `fee_items_school_id_fkey` FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fee_items` ADD CONSTRAINT `fee_items_school_id_term_id_fkey` FOREIGN KEY (`school_id`, `term_id`) REFERENCES `academic_terms`(`school_id`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `student_fee_invoices` ADD CONSTRAINT `student_fee_invoices_school_id_fkey` FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `student_fee_invoices` ADD CONSTRAINT `student_fee_invoices_school_id_term_id_fkey` FOREIGN KEY (`school_id`, `term_id`) REFERENCES `academic_terms`(`school_id`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `student_fee_invoices` ADD CONSTRAINT `student_fee_invoices_school_id_student_id_fkey` FOREIGN KEY (`school_id`, `student_id`) REFERENCES `students`(`school_id`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fee_payments` ADD CONSTRAINT `fee_payments_school_id_fkey` FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fee_payments` ADD CONSTRAINT `fee_payments_school_id_invoice_id_fkey` FOREIGN KEY (`school_id`, `invoice_id`) REFERENCES `student_fee_invoices`(`school_id`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `school_subscriptions` ADD CONSTRAINT `school_subscriptions_school_id_fkey` FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `school_subscriptions` ADD CONSTRAINT `school_subscriptions_plan_id_fkey` FOREIGN KEY (`plan_id`) REFERENCES `subscription_plans`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notices` ADD CONSTRAINT `notices_school_id_fkey` FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notices` ADD CONSTRAINT `notices_school_id_target_class_id_fkey` FOREIGN KEY (`school_id`, `target_class_id`) REFERENCES `school_classes`(`school_id`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sms_wallets` ADD CONSTRAINT `sms_wallets_school_id_fkey` FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sms_transactions` ADD CONSTRAINT `sms_transactions_school_id_fkey` FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sms_transactions` ADD CONSTRAINT `sms_transactions_school_id_wallet_id_fkey` FOREIGN KEY (`school_id`, `wallet_id`) REFERENCES `sms_wallets`(`school_id`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sms_dispatch_logs` ADD CONSTRAINT `sms_dispatch_logs_school_id_fkey` FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sms_dispatch_logs` ADD CONSTRAINT `sms_dispatch_logs_school_id_wallet_id_fkey` FOREIGN KEY (`school_id`, `wallet_id`) REFERENCES `sms_wallets`(`school_id`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `award_definitions` ADD CONSTRAINT `award_definitions_school_id_fkey` FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `student_certificates` ADD CONSTRAINT `student_certificates_school_id_fkey` FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `student_certificates` ADD CONSTRAINT `student_certificates_school_id_student_id_fkey` FOREIGN KEY (`school_id`, `student_id`) REFERENCES `students`(`school_id`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `student_certificates` ADD CONSTRAINT `student_certificates_school_id_term_id_fkey` FOREIGN KEY (`school_id`, `term_id`) REFERENCES `academic_terms`(`school_id`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `student_certificates` ADD CONSTRAINT `student_certificates_school_id_award_id_fkey` FOREIGN KEY (`school_id`, `award_id`) REFERENCES `award_definitions`(`school_id`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

