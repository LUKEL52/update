import crypto from 'node:crypto';
import path from 'node:path';
import {
  assertSafeStorageKey,
  buildTenantPhotoKey,
  buildUserAvatarKey,
  extensionForMime,
  mimeForExtension,
  type PhotoStorageAdapter,
  type StoredPhotoMetadata,
  type StoredPhotoReadResult,
  type UploadPhotoRequest,
} from './index.ts';

export interface S3PhotoStorageOptions {
  bucketName: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Optional custom S3-compatible endpoint (e.g. Cloudflare R2, MinIO, GCS S3 interop). */
  endpoint?: string | null;
  /** Use path-style URLs (`/<bucket>/<key>`) instead of virtual-hosted (`<bucket>.<host>/<key>`). */
  forcePathStyle?: boolean;
  /** Optional custom fetch implementation for deterministic unit tests. */
  fetchImpl?: typeof fetch;
  /** Optional clock override for deterministic SigV4 signature tests. */
  nowImpl?: () => Date;
}

function sha256Hex(data: Uint8Array | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function formatAmzDate(date: Date): { amzDate: string; dateStamp: string } {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return {
    amzDate: iso,
    dateStamp: iso.slice(0, 8),
  };
}

function normalizeS3Url(
  options: Pick<S3PhotoStorageOptions, 'bucketName' | 'region' | 'endpoint' | 'forcePathStyle'>,
  safeKey: string,
): { url: URL; canonicalUri: string } {
  const encodedKey = safeKey.split('/').map(encodeRfc3986).join('/');
  const encodedBucket = encodeRfc3986(options.bucketName);

  if (options.endpoint) {
    const base = new URL(options.endpoint);
    if (base.protocol !== 'http:' && base.protocol !== 'https:') {
      throw new Error('INVALID_STORAGE_ENDPOINT');
    }
    const basePath = base.pathname.replace(/\/+$/, '');
    if (options.forcePathStyle) {
      const canonicalUri = `${basePath}/${encodedBucket}/${encodedKey}`;
      return {
        url: new URL(`${base.origin}${canonicalUri}`),
        canonicalUri,
      };
    }
    const hostWithBucket = `${options.bucketName}.${base.host}`;
    const canonicalUri = `${basePath}/${encodedKey}`;
    return {
      url: new URL(`${base.protocol}//${hostWithBucket}${canonicalUri}`),
      canonicalUri,
    };
  }

  if (options.forcePathStyle) {
    const canonicalUri = `/${encodedBucket}/${encodedKey}`;
    return {
      url: new URL(`https://s3.${options.region}.amazonaws.com${canonicalUri}`),
      canonicalUri,
    };
  }

  const canonicalUri = `/${encodedKey}`;
  return {
    url: new URL(`https://${options.bucketName}.s3.${options.region}.amazonaws.com${canonicalUri}`),
    canonicalUri,
  };
}

/**
 * Private Amazon S3 / S3-compatible (Cloudflare R2, MinIO, GCS S3 interop) storage adapter.
 *
 * Security guarantees:
 * - Zero external SDK bloat; signs requests with AWS Signature Version 4 (`AWS4-HMAC-SHA256`).
 * - Never attaches public ACL headers; objects stay private inside the target bucket.
 * - Enforces tenant-scoped object keys and blocks directory traversal via `assertSafeStorageKey`.
 * - Never exposes access keys or secrets in error messages, URLs, or returned metadata.
 * - All browser image reads still flow through EDUVO's authenticated `/api/v1/media/*` proxy.
 */
export class S3PhotoStorageAdapter implements PhotoStorageAdapter {
  public readonly providerName = 's3' as const;

  private readonly bucketName: string;
  private readonly region: string;
  private readonly accessKeyId: string;
  private readonly secretAccessKey: string;
  private readonly endpoint: string | null;
  private readonly forcePathStyle: boolean;
  private readonly fetchImpl: typeof fetch;
  private readonly nowImpl: () => Date;

  constructor(options: S3PhotoStorageOptions) {
    const bucket = options.bucketName?.trim() ?? '';
    const region = options.region?.trim() ?? '';
    const accessKeyId = options.accessKeyId?.trim() ?? '';
    const secretAccessKey = options.secretAccessKey?.trim() ?? '';

    if (!bucket || !region || !accessKeyId || !secretAccessKey) {
      throw new Error(
        'S3_STORAGE_MISCONFIGURED: STORAGE_BUCKET_NAME, STORAGE_S3_REGION, STORAGE_S3_ACCESS_KEY_ID, and STORAGE_S3_SECRET_ACCESS_KEY are required.',
      );
    }

    this.bucketName = bucket;
    this.region = region;
    this.accessKeyId = accessKeyId;
    this.secretAccessKey = secretAccessKey;
    this.endpoint = options.endpoint?.trim() || null;
    this.forcePathStyle = Boolean(options.forcePathStyle || (this.endpoint && !this.endpoint.includes('amazonaws.com')));
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.nowImpl = options.nowImpl ?? (() => new Date());

    if (this.endpoint) {
      const parsed = new URL(this.endpoint);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('S3_STORAGE_MISCONFIGURED: STORAGE_S3_ENDPOINT must be http:// or https://.');
      }
    }
  }

  private signRequest(
    method: 'PUT' | 'GET' | 'DELETE',
    safeKey: string,
    payload: Uint8Array,
    extraHeaders: Record<string, string> = {},
  ): { url: string; headers: Record<string, string> } {
    const { url, canonicalUri } = normalizeS3Url(
      {
        bucketName: this.bucketName,
        region: this.region,
        endpoint: this.endpoint,
        forcePathStyle: this.forcePathStyle,
      },
      safeKey,
    );

    const { amzDate, dateStamp } = formatAmzDate(this.nowImpl());
    const payloadHash = sha256Hex(payload);

    const signableHeaders: Record<string, string> = {
      host: url.host,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
    };

    for (const [k, v] of Object.entries(extraHeaders)) {
      signableHeaders[k.toLowerCase()] = v.trim();
    }

    const sortedKeys = Object.keys(signableHeaders).sort();
    const canonicalHeaders = sortedKeys.map((k) => `${k}:${signableHeaders[k]}\n`).join('');
    const signedHeaders = sortedKeys.join(';');

    const canonicalRequest = [
      method,
      canonicalUri,
      '', // empty query string
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join('\n');

    const credentialScope = `${dateStamp}/${this.region}/s3/aws4_request`;
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      credentialScope,
      sha256Hex(canonicalRequest),
    ].join('\n');

    const kDate = hmacSha256(`AWS4${this.secretAccessKey}`, dateStamp);
    const kRegion = hmacSha256(kDate, this.region);
    const kService = hmacSha256(kRegion, 's3');
    const kSigning = hmacSha256(kService, 'aws4_request');
    const signature = crypto
      .createHmac('sha256', kSigning)
      .update(stringToSign, 'utf8')
      .digest('hex');

    const authorization = `AWS4-HMAC-SHA256 Credential=${this.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

    const requestHeaders: Record<string, string> = {
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
      Authorization: authorization,
    };
    for (const [k, v] of Object.entries(extraHeaders)) {
      requestHeaders[k] = v;
    }

    return {
      url: url.toString(),
      headers: requestHeaders,
    };
  }

  async uploadPhoto(request: UploadPhotoRequest): Promise<StoredPhotoMetadata> {
    const ext = extensionForMime(request.contentType);
    const objectKey =
      request.ownerType === 'user_avatar'
        ? buildUserAvatarKey(request.ownerId, ext)
        : buildTenantPhotoKey(request.schoolId ?? '', request.ownerType, request.ownerId, ext);
    const safeKey = assertSafeStorageKey(objectKey);

    const payloadBytes = Buffer.from(request.buffer);
    const signed = this.signRequest('PUT', safeKey, payloadBytes, {
      'Content-Type': request.contentType,
      'Cache-Control': 'private, max-age=300',
    });

    const response = await this.fetchImpl(signed.url, {
      method: 'PUT',
      headers: signed.headers,
      body: payloadBytes,
    });

    if (!response.ok) {
      throw new Error(`S3_UPLOAD_FAILED: Object storage rejected upload (HTTP ${response.status}).`);
    }

    return {
      objectKey: safeKey,
      schoolId: request.schoolId,
      contentType: request.contentType,
      sizeBytes: request.sizeBytes,
      uploadedAt: this.nowImpl().toISOString(),
    };
  }

  async readPhoto(objectKey: string): Promise<StoredPhotoReadResult | null> {
    let safeKey: string;
    try {
      safeKey = assertSafeStorageKey(objectKey);
    } catch {
      return null;
    }

    const signed = this.signRequest('GET', safeKey, Buffer.alloc(0));
    const response = await this.fetchImpl(signed.url, {
      method: 'GET',
      headers: signed.headers,
    });

    if (response.status === 404) {
      return null;
    }
    if (!response.ok) {
      throw new Error(`S3_READ_FAILED: Object storage rejected read (HTTP ${response.status}).`);
    }

    const ext = path.posix.extname(safeKey).slice(1);
    const contentType = mimeForExtension(ext);
    if (!contentType) {
      return null;
    }

    const arrayBuffer = await response.arrayBuffer();
    return {
      buffer: Buffer.from(arrayBuffer),
      contentType,
    };
  }

  async getSignedReadUrl(_schoolId: string, objectKey: string, _ttlSeconds: number): Promise<string> {
    const safeKey = assertSafeStorageKey(objectKey);
    // All reads stay routed through EDUVO's authenticated tenant-isolated media endpoint.
    return `/api/v1/media/object?key=${encodeURIComponent(safeKey)}`;
  }

  async deletePhoto(objectKey: string): Promise<void> {
    let safeKey: string;
    try {
      safeKey = assertSafeStorageKey(objectKey);
    } catch {
      return;
    }

    const signed = this.signRequest('DELETE', safeKey, Buffer.alloc(0));
    const response = await this.fetchImpl(signed.url, {
      method: 'DELETE',
      headers: signed.headers,
    });

    if (response.status === 404) {
      return;
    }
    if (!response.ok) {
      throw new Error(`S3_DELETE_FAILED: Object storage rejected delete (HTTP ${response.status}).`);
    }
  }
}
