import crypto from 'node:crypto';

export const SESSION_TTL_HOURS = 12;

export function generateOpaqueSessionToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

export function extractBearerToken(authorizationHeader: string | undefined): string | null {
  if (!authorizationHeader) {
    return null;
  }
  const [scheme, token] = authorizationHeader.trim().split(/\s+/);
  if (!scheme || scheme.toLowerCase() !== 'bearer' || !token || token.length < 16) {
    return null;
  }
  return token;
}

export function computeSessionExpiry(now = new Date(), ttlHours = SESSION_TTL_HOURS): Date {
  return new Date(now.getTime() + ttlHours * 60 * 60 * 1000);
}
