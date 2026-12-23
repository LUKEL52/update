/**
 * Runtime validation helpers shared across frontend forms and backend API routes.
 */

import type { MembershipStatus, RoleKey, SchoolStatus } from './types.ts';

export interface ValidationResult<T> {
  ok: boolean;
  value?: T;
  errors: Record<string, string>;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const SCHOOL_CODE_REGEX = /^[A-Z0-9-]{3,20}$/;

export const SCHOOL_ROLE_KEYS: readonly RoleKey[] = [
  'proprietor',
  'headteacher',
  'accountant',
  'secretary',
  'academic_officer',
  'teacher',
  'parent_guardian',
];

const VALID_SCHOOL_STATUSES: readonly SchoolStatus[] = [
  'pending_activation',
  'active',
  'suspended',
];

const VALID_MEMBERSHIP_STATUSES: readonly MembershipStatus[] = [
  'invited',
  'active',
  'revoked',
];

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

export function isValidEmail(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length <= 254 && EMAIL_REGEX.test(value.trim());
}

export function isValidSchoolCode(value: unknown): value is string {
  return typeof value === 'string' && SCHOOL_CODE_REGEX.test(value.trim().toUpperCase());
}

export function sanitizePlainText(value: unknown, maxLength = 200): string {
  if (typeof value !== 'string') {
    return '';
  }
  return value.trim().slice(0, maxLength);
}

export interface SchoolDraftInput {
  name: string;
  code: string;
  region: string;
  contactEmail: string;
  phone?: string;
  address?: string;
  proprietorName?: string;
  proprietorPhone?: string;
  proprietorEmail?: string;
  logoDataUrl?: string;
}

export interface SchoolUpdateInput {
  name: string;
  code?: string;
  region: string;
  contactEmail: string;
  phone?: string;
  address?: string;
  proprietorName?: string;
  proprietorPhone?: string;
  proprietorEmail?: string;
}

export const ALLOWED_IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type AllowedImageMimeType = (typeof ALLOWED_IMAGE_MIME_TYPES)[number];
export const MAX_IMAGE_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MB

export function getUserAvatarInitial(fullName: string | null | undefined): string | null {
  const cleaned = typeof fullName === 'string' ? fullName.trim() : '';
  if (!cleaned) return null;
  const firstWord = cleaned.split(/\s+/)[0] ?? '';
  const firstChar = firstWord.charAt(0);
  return firstChar ? firstChar.toUpperCase() : null;
}

export function getSchoolInitials(schoolName: string | null | undefined): string {
  const cleaned = typeof schoolName === 'string' ? schoolName.trim() : '';
  if (!cleaned) return 'ED';
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length === 1) {
    return words[0].slice(0, 2).toUpperCase();
  }
  return `${words[0].charAt(0)}${words[1].charAt(0)}`.toUpperCase();
}

export function validateSchoolDraft(
  input: Partial<SchoolDraftInput>,
  options?: { requireLogo?: boolean; requireProprietor?: boolean },
): ValidationResult<SchoolDraftInput> {
  const errors: Record<string, string> = {};
  const name = sanitizePlainText(input.name, 120);
  const code = sanitizePlainText(input.code, 20).toUpperCase();
  const region = sanitizePlainText(input.region, 80);
  const contactEmail = sanitizePlainText(input.contactEmail, 254).toLowerCase();
  const phone = sanitizePlainText(input.phone, 40);
  const address = sanitizePlainText(input.address, 255);
  const proprietorName = sanitizePlainText(input.proprietorName, 150);
  const proprietorPhone = sanitizePlainText(input.proprietorPhone, 40);
  const proprietorEmail = sanitizePlainText(input.proprietorEmail, 254).toLowerCase();
  const logoDataUrl = typeof input.logoDataUrl === 'string' ? input.logoDataUrl.trim() : '';

  if (name.length < 3) {
    errors.name = "Please enter the school's official name (at least 3 characters).";
  }
  if (!isValidSchoolCode(code)) {
    errors.code = 'Use 3 to 20 uppercase letters, numbers, or hyphens.';
  }
  if (region.length < 2) {
    errors.region = 'Select a Ghana administrative region.';
  }
  if (!isValidEmail(contactEmail)) {
    errors.contactEmail = 'Enter a valid administrative email address.';
  }
  if (options?.requireProprietor) {
    if (proprietorName.length < 2) {
      errors.proprietorName = "Enter the proprietor's full name.";
    }
    if (proprietorPhone.length < 7) {
      errors.proprietorPhone = "Enter the proprietor's contact phone number.";
    }
    if (!isValidEmail(proprietorEmail)) {
      errors.proprietorEmail = "Enter a valid proprietor email address.";
    }
  } else {
    if (proprietorEmail && !isValidEmail(proprietorEmail)) {
      errors.proprietorEmail = "Enter a valid proprietor email address.";
    }
  }
  if (options?.requireLogo && !logoDataUrl) {
    errors.logo = 'Please upload a school logo (JPG, PNG, or WebP, max 2 MB).';
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  const value: SchoolDraftInput = {
    name,
    code,
    region,
    contactEmail,
    ...(phone ? { phone } : {}),
    ...(address ? { address } : {}),
    ...(proprietorName ? { proprietorName } : {}),
    ...(proprietorPhone ? { proprietorPhone } : {}),
    ...(proprietorEmail ? { proprietorEmail } : {}),
    ...(logoDataUrl ? { logoDataUrl } : {}),
  };

  return {
    ok: true,
    value,
    errors: {},
  };
}

export function validateSchoolUpdate(
  input: Partial<SchoolUpdateInput>,
): ValidationResult<SchoolUpdateInput> {
  const errors: Record<string, string> = {};
  const name = sanitizePlainText(input.name, 120);
  const code = sanitizePlainText(input.code, 20).toUpperCase();
  const region = sanitizePlainText(input.region, 80);
  const contactEmail = sanitizePlainText(input.contactEmail, 254).toLowerCase();
  const phone = sanitizePlainText(input.phone, 40);
  const address = sanitizePlainText(input.address, 255);
  const proprietorName = sanitizePlainText(input.proprietorName, 150);
  const proprietorPhone = sanitizePlainText(input.proprietorPhone, 40);
  const proprietorEmail = sanitizePlainText(input.proprietorEmail, 254).toLowerCase();

  if (name.length < 3) {
    errors.name = "Please enter the school's official name (at least 3 characters).";
  }
  if (input.code !== undefined && !isValidSchoolCode(code)) {
    errors.code = 'Use 3 to 20 uppercase letters, numbers, or hyphens.';
  }
  if (region.length < 2) {
    errors.region = 'Select a Ghana administrative region.';
  }
  if (!isValidEmail(contactEmail)) {
    errors.contactEmail = 'Enter a valid administrative email address.';
  }
  if (proprietorEmail && !isValidEmail(proprietorEmail)) {
    errors.proprietorEmail = "Enter a valid proprietor email address.";
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    value: {
      name,
      ...(input.code !== undefined ? { code } : {}),
      region,
      contactEmail,
      ...(phone ? { phone } : {}),
      ...(address ? { address } : {}),
      ...(proprietorName ? { proprietorName } : {}),
      ...(proprietorPhone ? { proprietorPhone } : {}),
      ...(proprietorEmail ? { proprietorEmail } : {}),
    },
    errors: {},
  };
}

export interface SchoolSettingsInput {
  name: string;
  region: string;
  contactEmail: string;
  phone?: string;
  address?: string;
}

export function validateSchoolSettings(
  input: Partial<SchoolSettingsInput>,
): ValidationResult<SchoolSettingsInput> {
  const errors: Record<string, string> = {};
  const name = sanitizePlainText(input.name, 120);
  const region = sanitizePlainText(input.region, 80);
  const contactEmail = sanitizePlainText(input.contactEmail, 254).toLowerCase();
  const phone = sanitizePlainText(input.phone, 40);
  const address = sanitizePlainText(input.address, 255);

  if (name.length < 3) {
    errors.name = 'Enter a school name of at least 3 characters.';
  }
  if (region.length < 2) {
    errors.region = 'Select a Ghana administrative region.';
  }
  if (!isValidEmail(contactEmail)) {
    errors.contactEmail = 'Enter a valid contact email address.';
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  const value: SchoolSettingsInput = {
    name,
    region,
    contactEmail,
    ...(phone ? { phone } : {}),
    ...(address ? { address } : {}),
  };

  return {
    ok: true,
    value,
    errors: {},
  };
}

export function validatePasswordStrength(password: unknown): string | null {
  if (typeof password !== 'string') {
    return 'Password is required.';
  }
  if (password.length < 10) {
    return 'Password must be at least 10 characters long.';
  }
  if (password.length > 128) {
    return 'Password must be 128 characters or fewer.';
  }
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Use uppercase, lowercase, and at least one number.';
  }
  return null;
}

export interface BootstrapAdminInput {
  fullName: string;
  email: string;
  password: string;
}

export function validateBootstrapAdmin(
  input: Partial<BootstrapAdminInput>,
): ValidationResult<BootstrapAdminInput> {
  const errors: Record<string, string> = {};
  const fullName = sanitizePlainText(input.fullName, 150);
  const email = sanitizePlainText(input.email, 254).toLowerCase();
  const passwordError = validatePasswordStrength(input.password);

  if (fullName.length < 2) {
    errors.fullName = 'Enter the full name of the Platform Super Admin.';
  }
  if (!isValidEmail(email)) {
    errors.email = 'Enter a valid email address.';
  }
  if (passwordError) {
    errors.password = passwordError;
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    value: {
      fullName,
      email,
      password: input.password as string,
    },
    errors: {},
  };
}

export interface LoginInput {
  email: string;
  password: string;
}

export function validateLoginInput(input: Partial<LoginInput>): ValidationResult<LoginInput> {
  const errors: Record<string, string> = {};
  const email = sanitizePlainText(input.email, 254).toLowerCase();
  const password = typeof input.password === 'string' ? input.password : '';

  if (!isValidEmail(email)) {
    errors.email = 'Enter a valid email address.';
  }
  if (password.length === 0) {
    errors.password = 'Enter your password.';
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, value: { email, password }, errors: {} };
}

export function isValidSchoolStatus(value: unknown): value is SchoolStatus {
  return typeof value === 'string' && VALID_SCHOOL_STATUSES.includes(value as SchoolStatus);
}

export function isValidMembershipStatus(value: unknown): value is MembershipStatus {
  return (
    typeof value === 'string' &&
    VALID_MEMBERSHIP_STATUSES.includes(value as MembershipStatus)
  );
}

export interface CreateSchoolMembershipInput {
  email: string;
  fullName: string;
  roleKeys: RoleKey[];
  temporaryPassword?: string;
}

export function validateCreateSchoolMembership(
  input: Partial<CreateSchoolMembershipInput>,
): ValidationResult<CreateSchoolMembershipInput> {
  const errors: Record<string, string> = {};
  const email = sanitizePlainText(input.email, 254).toLowerCase();
  const fullName = sanitizePlainText(input.fullName, 150);
  const rawRoles = Array.isArray(input.roleKeys) ? input.roleKeys : [];
  const hasDisallowedRole = rawRoles.some(
    (role) => typeof role !== 'string' || !SCHOOL_ROLE_KEYS.includes(role as RoleKey),
  );
  const uniqueRoles = Array.from(
    new Set(rawRoles.filter((role): role is RoleKey => SCHOOL_ROLE_KEYS.includes(role))),
  );

  if (!isValidEmail(email)) {
    errors.email = 'Enter a valid email address.';
  }
  if (fullName.length < 2) {
    errors.fullName = 'Enter the member’s full name.';
  }
  if (hasDisallowedRole) {
    errors.roleKeys = 'Only school-scoped roles may be assigned to a school membership.';
  } else if (uniqueRoles.length === 0) {
    errors.roleKeys = 'Select at least one valid school role.';
  }
  if (input.temporaryPassword !== undefined && input.temporaryPassword !== '') {
    const pwErr = validatePasswordStrength(input.temporaryPassword);
    if (pwErr) {
      errors.temporaryPassword = pwErr;
    }
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    value: {
      email,
      fullName,
      roleKeys: uniqueRoles,
      temporaryPassword: input.temporaryPassword || undefined,
    },
    errors: {},
  };
}
