/**
 * Photo storage abstraction boundary for students and teachers.
 * Implementations (Local disk for dev, GCS/S3 for production) will be plugged in
 * during Phase 3 without changing calling business services.
 */

export type PhotoOwnerType = 'student' | 'teacher';

export interface UploadPhotoRequest {
  schoolId: string;
  ownerType: PhotoOwnerType;
  ownerId: string;
  contentType: 'image/jpeg' | 'image/png' | 'image/webp';
  sizeBytes: number;
  buffer: Uint8Array;
}

export interface StoredPhotoMetadata {
  objectKey: string;
  schoolId: string;
  contentType: string;
  sizeBytes: number;
  uploadedAt: string;
}

export interface PhotoStorageAdapter {
  readonly providerName: 'local' | 'gcs' | 's3';
  uploadPhoto(request: UploadPhotoRequest): Promise<StoredPhotoMetadata>;
  getSignedReadUrl(schoolId: string, objectKey: string, ttlSeconds: number): Promise<string>;
  deletePhoto(schoolId: string, objectKey: string): Promise<void>;
}

/**
 * Generates a tenant-prefixed storage key so School A and School B photos
 * are strictly isolated at the path/prefix level.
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
  return `schools/${safeSchool}/${ownerType}s/${safeOwner}.${extension}`;
}
