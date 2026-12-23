/**
 * Authentication and password handling architecture boundary.
 * Passwords must NEVER be stored in plain text. Phase 2 wires scrypt/Argon2id
 * hashing or federated identity verification against MySQL user records via Prisma.
 */

export interface PasswordHasher {
  hash(plainPassword: string): Promise<string>;
  verify(plainPassword: string, storedHash: string): Promise<boolean>;
}

export interface SessionRecord {
  sessionId: string;
  userId: string;
  activeMembershipId: string | null;
  expiresAt: string;
  revokedAt: string | null;
}

export const AUTH_ARCHITECTURE_NOTES = {
  multiMembershipSupport: true,
  plainTextPasswordsAllowed: false,
  publicSchoolSelfSignup: false,
  browserSchoolOverrideAllowed: false,
} as const;
