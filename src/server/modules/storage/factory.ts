import type { ServerEnvConfig } from '../../config/env.ts';
import type { PhotoStorageAdapter } from './index.ts';
import { LocalDiskPhotoStorageAdapter } from './localAdapter.ts';
import { S3PhotoStorageAdapter } from './s3Adapter.ts';

/**
 * Selects and instantiates the configured PhotoStorageAdapter strictly based on
 * `STORAGE_PROVIDER`. Fails loudly on invalid or incomplete cloud storage config
 * instead of silently falling back to ephemeral local disk.
 */
export function createStorageAdapter(
  env: ServerEnvConfig,
  opts: { fetchImpl?: typeof fetch } = {},
): PhotoStorageAdapter {
  if (env.storageProviderError) {
    throw new Error(`STORAGE_CONFIG_INVALID: ${env.storageProviderError}`);
  }

  if (env.storageProvider === 'local') {
    return new LocalDiskPhotoStorageAdapter(env.storageLocalDir);
  }

  if (env.storageProvider === 's3') {
    const missing: string[] = [];
    if (!env.storageBucketName) missing.push('STORAGE_BUCKET_NAME');
    if (!env.storageS3Region) missing.push('STORAGE_S3_REGION');
    if (!env.storageS3AccessKeyId) missing.push('STORAGE_S3_ACCESS_KEY_ID');
    if (!env.storageS3SecretAccessKey) missing.push('STORAGE_S3_SECRET_ACCESS_KEY');

    if (missing.length > 0) {
      throw new Error(
        `STORAGE_CONFIG_INVALID: Missing required environment variable(s) for STORAGE_PROVIDER=s3: ${missing.join(', ')}.`,
      );
    }

    return new S3PhotoStorageAdapter({
      bucketName: env.storageBucketName!,
      region: env.storageS3Region!,
      accessKeyId: env.storageS3AccessKeyId!,
      secretAccessKey: env.storageS3SecretAccessKey!,
      endpoint: env.storageS3Endpoint ?? null,
      forcePathStyle: env.storageS3ForcePathStyle ?? false,
      fetchImpl: opts.fetchImpl,
    });
  }

  throw new Error(
    'STORAGE_CONFIG_INVALID: Native GCS SDK adapter is not installed. Set STORAGE_PROVIDER=s3 with STORAGE_S3_ENDPOINT=https://storage.googleapis.com and GCS HMAC keys, or install @google-cloud/storage.',
  );
}
