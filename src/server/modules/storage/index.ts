import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_IMAGE_UPLOAD_BYTES,
  type AllowedImageMimeType,
} from '../../../shared/validation.ts';

/**
 * Photo & media storage abstraction boundary for students, teachers,
 * user profile avatars, and school logos.
 * Implementations: Local disk adapter for dev/self-hosted deployments,
 * GCS/S3 adapters can be swapped in without changing calling services.
 */

export type PhotoOwnerType = 'student' | 'teacher' | 'user_avatar' | 'school_logo';

export interface UploadPhotoRequest {
  schoolId: string | null; // null for platform-level user avatars
  ownerType: PhotoOwnerType;
  ownerId: string;
  contentType: AllowedImageMimeType;
  sizeBytes: number;
  buffer: Uint8Array;
}

export interface StoredPhotoMetadata {
  objectKey: string;
  schoolId: string | null;
  contentType: AllowedImageMimeType;
  sizeBytes: number;
  uploadedAt: string;
}

export interface StoredPhotoReadResult {
  buffer: Buffer;
  contentType: AllowedImageMimeType;
}

export interface PhotoStorageAdapter {
  readonly providerName: 'local' | 'gcs' | 's3';
  uploadPhoto(request: UploadPhotoRequest): Promise<StoredPhotoMetadata>;
  readPhoto(objectKey: string): Promise<StoredPhotoReadResult | null>;
  getSignedReadUrl(schoolId: string, objectKey: string, ttlSeconds: number): Promise<string>;
  deletePhoto(objectKey: string): Promise<void>;
}

export function extensionForMime(mime: AllowedImageMimeType): 'jpg' | 'png' | 'webp' {
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  return 'jpg';
}

export function mimeForExtension(ext: string): AllowedImageMimeType | null {
  const lower = ext.toLowerCase();
  if (lower === 'png') return 'image/png';
  if (lower === 'webp') return 'image/webp';
  if (lower === 'jpg' || lower === 'jpeg') return 'image/jpeg';
  return null;
}

/**
 * Generates a strictly scoped storage key preventing directory traversal
 * and separating school assets by schoolId prefix.
 */
export function buildTenantPhotoKey(
  schoolId: string,
  ownerType: PhotoOwnerType,
  ownerId: string,
  extension: 'jpg' | 'png' | 'webp',
): string {
  const safeSchool = schoolId.replace(/[^a-zA-Z0-9-]/g, '');
  const safeOwner = ownerId.replace(/[^a-zA-Z0-9-]/g, '');
  if (!safeSchool || !safeOwner) {
    throw new Error('Invalid schoolId or ownerId for photo object key.');
  }
  if (ownerType === 'school_logo') {
    return `schools/${safeSchool}/identity/logo.${extension}`;
  }
  if (ownerType === 'user_avatar') {
    return `users/${safeOwner}/avatar.${extension}`;
  }
  return `schools/${safeSchool}/${ownerType}s/${safeOwner}.${extension}`;
}

export function buildUserAvatarKey(
  userId: string,
  extension: 'jpg' | 'png' | 'webp',
): string {
  const safeUser = userId.replace(/[^a-zA-Z0-9-]/g, '');
  if (!safeUser) {
    throw new Error('Invalid userId for avatar object key.');
  }
  return `users/${safeUser}/avatar.${extension}`;
}

/**
 * Validates that a storage object key strictly stays inside the tenant-isolated
 * `schools/` or `users/` prefixes and has an allowed image extension.
 */
export function assertSafeStorageKey(objectKey: string): string {
  const normalized = objectKey.replace(/\\/g, '/').replace(/^\/+/, '');
  if (
    !normalized ||
    normalized.includes('..') ||
    normalized.includes('\0') ||
    !/^(schools|users)\/[a-zA-Z0-9-/_]+\.(jpg|jpeg|png|webp)$/.test(normalized)
  ) {
    throw new Error('INVALID_OBJECT_KEY');
  }
  return normalized;
}

/**
 * Verifies magic bytes of uploaded image buffers to stop spoofed MIME types,
 * SVG/HTML XSS payloads, or disguised executables from being stored or served.
 */
export function sniffImageMimeFromBytes(bytes: Uint8Array): AllowedImageMimeType | null {
  if (bytes.length < 12) return null;
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

export interface DecodedImageUpload {
  buffer: Buffer;
  contentType: AllowedImageMimeType;
  extension: 'jpg' | 'png' | 'webp';
  sizeBytes: number;
}

export type ImageValidationOutcome =
  | { ok: true; value: DecodedImageUpload }
  | { ok: false; code: 'INVALID_IMAGE_FORMAT' | 'IMAGE_TOO_LARGE' | 'IMAGE_EMPTY'; message: string };

/**
 * Safely parses and validates a base64 data URL image (`data:image/png;base64,...`).
 * Enforces allowed MIME types, byte size cap (2 MB), and magic-byte match.
 */
export function validateAndDecodeImageDataUrl(raw: unknown): ImageValidationOutcome {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return {
      ok: false,
      code: 'IMAGE_EMPTY',
      message: 'Please select a valid image file (JPG, PNG, or WebP).',
    };
  }

  const trimmed = raw.trim();
  const match = /^data:(image\/[a-zA-Z0-9+.-]+);base64,([A-Za-z0-9+/=]+)$/.exec(trimmed);
  if (!match) {
    return {
      ok: false,
      code: 'INVALID_IMAGE_FORMAT',
      message: 'Unsupported image format. Upload a JPG, JPEG, PNG, or WebP file.',
    };
  }

  const declaredMime = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  if (!ALLOWED_IMAGE_MIME_TYPES.includes(declaredMime as AllowedImageMimeType)) {
    return {
      ok: false,
      code: 'INVALID_IMAGE_FORMAT',
      message: 'Only JPG, JPEG, PNG, and WebP images are allowed.',
    };
  }

  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0) {
    return {
      ok: false,
      code: 'IMAGE_EMPTY',
      message: 'Uploaded image file is empty.',
    };
  }
  if (buffer.length > MAX_IMAGE_UPLOAD_BYTES) {
    return {
      ok: false,
      code: 'IMAGE_TOO_LARGE',
      message: 'Image file must be 2 MB or smaller.',
    };
  }

  const sniffedMime = sniffImageMimeFromBytes(buffer);
  if (!sniffedMime || sniffedMime !== declaredMime) {
    return {
      ok: false,
      code: 'INVALID_IMAGE_FORMAT',
      message: 'Image content does not match a valid JPG, PNG, or WebP file.',
    };
  }

  return {
    ok: true,
    value: {
      buffer,
      contentType: sniffedMime,
      extension: extensionForMime(sniffedMime),
      sizeBytes: buffer.length,
    },
  };
}
