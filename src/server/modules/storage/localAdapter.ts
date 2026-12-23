import fs from 'node:fs/promises';
import path from 'node:path';
import {
  buildTenantPhotoKey,
  buildUserAvatarKey,
  extensionForMime,
  mimeForExtension,
  type PhotoStorageAdapter,
  type StoredPhotoMetadata,
  type StoredPhotoReadResult,
  type UploadPhotoRequest,
} from './index.ts';

function assertSafeKey(objectKey: string): string {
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
 * Local filesystem implementation of PhotoStorageAdapter.
 * Stores files safely outside public web root (`STORAGE_LOCAL_DIR`, default `./var/uploads`),
 * prevents path traversal, and serves files exclusively through authorized API endpoints.
 */
export class LocalDiskPhotoStorageAdapter implements PhotoStorageAdapter {
  public readonly providerName = 'local' as const;
  private readonly rootDir: string;

  constructor(storageLocalDir: string) {
    this.rootDir = path.resolve(storageLocalDir);
  }

  private resolveSafePath(objectKey: string): string {
    const safeKey = assertSafeKey(objectKey);
    const fullPath = path.resolve(this.rootDir, safeKey);
    if (!fullPath.startsWith(this.rootDir + path.sep)) {
      throw new Error('PATH_TRAVERSAL_BLOCKED');
    }
    return fullPath;
  }

  async uploadPhoto(request: UploadPhotoRequest): Promise<StoredPhotoMetadata> {
    const ext = extensionForMime(request.contentType);
    const objectKey =
      request.ownerType === 'user_avatar'
        ? buildUserAvatarKey(request.ownerId, ext)
        : buildTenantPhotoKey(request.schoolId ?? '', request.ownerType, request.ownerId, ext);

    const filePath = this.resolveSafePath(objectKey);
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, request.buffer);

    return {
      objectKey,
      schoolId: request.schoolId,
      contentType: request.contentType,
      sizeBytes: request.sizeBytes,
      uploadedAt: new Date().toISOString(),
    };
  }

  async readPhoto(objectKey: string): Promise<StoredPhotoReadResult | null> {
    let filePath: string;
    try {
      filePath = this.resolveSafePath(objectKey);
    } catch {
      return null;
    }

    const ext = path.extname(filePath).slice(1);
    const contentType = mimeForExtension(ext);
    if (!contentType) return null;

    try {
      const buffer = await fs.readFile(filePath);
      return { buffer, contentType };
    } catch {
      return null;
    }
  }

  async getSignedReadUrl(_schoolId: string, objectKey: string, _ttlSeconds: number): Promise<string> {
    return `/api/v1/media/object?key=${encodeURIComponent(objectKey)}`;
  }

  async deletePhoto(objectKey: string): Promise<void> {
    try {
      const filePath = this.resolveSafePath(objectKey);
      await fs.unlink(filePath);
    } catch {
      // Ignore missing files during cleanup
    }
  }
}

/**
 * Lightweight in-memory adapter useful for automated tests so uploads leave zero
 * files behind on disk.
 */
export class InMemoryPhotoStorageAdapter implements PhotoStorageAdapter {
  public readonly providerName = 'local' as const;
  private readonly files = new Map<string, StoredPhotoReadResult>();

  async uploadPhoto(request: UploadPhotoRequest): Promise<StoredPhotoMetadata> {
    const ext = extensionForMime(request.contentType);
    const objectKey =
      request.ownerType === 'user_avatar'
        ? buildUserAvatarKey(request.ownerId, ext)
        : buildTenantPhotoKey(request.schoolId ?? '', request.ownerType, request.ownerId, ext);
    this.files.set(objectKey, {
      buffer: Buffer.from(request.buffer),
      contentType: request.contentType,
    });
    return {
      objectKey,
      schoolId: request.schoolId,
      contentType: request.contentType,
      sizeBytes: request.sizeBytes,
      uploadedAt: new Date().toISOString(),
    };
  }

  async readPhoto(objectKey: string): Promise<StoredPhotoReadResult | null> {
    return this.files.get(objectKey) ?? null;
  }

  async getSignedReadUrl(_schoolId: string, objectKey: string, _ttlSeconds: number): Promise<string> {
    return `/api/v1/media/object?key=${encodeURIComponent(objectKey)}`;
  }

  async deletePhoto(objectKey: string): Promise<void> {
    this.files.delete(objectKey);
  }
}
