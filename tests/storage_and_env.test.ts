import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import {
  isValidMysqlUrl,
  parseAllowedCorsOrigin,
  parseStorageProvider,
  validateServerConfig,
  type ServerEnvConfig,
} from '../src/server/config/env.ts';
import { createStorageAdapter } from '../src/server/modules/storage/factory.ts';
import { assertSafeStorageKey } from '../src/server/modules/storage/index.ts';
import { LocalDiskPhotoStorageAdapter } from '../src/server/modules/storage/localAdapter.ts';
import { S3PhotoStorageAdapter } from '../src/server/modules/storage/s3Adapter.ts';

function baseEnv(overrides: Partial<ServerEnvConfig> = {}): ServerEnvConfig {
  return {
    nodeEnv: 'test',
    port: 3000,
    appUrl: 'http://localhost:3000',
    corsAllowedOrigin: null,
    databaseConfigured: false,
    databaseConnectionStatus: 'unconfigured',
    authConfigured: false,
    storageProvider: 'local',
    storageProviderRaw: 'local',
    storageProviderError: null,
    storageLocalDir: './var/uploads',
    storageBucketName: null,
    storageS3Region: null,
    storageS3Endpoint: null,
    storageS3AccessKeyId: null,
    storageS3SecretAccessKey: null,
    storageS3ForcePathStyle: false,
    storageGcsProjectId: null,
    smsProvider: null,
    smsConfigured: false,
    smsSenderId: 'EDUVO',
    smsSenderIdApproved: false,
    smsWebhookSecret: null,
    smsWebhookConfigured: false,
    smsTimeoutMs: 10000,
    ...overrides,
  };
}

const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

describe('Storage Provider Factory & Environment Validation', () => {
  it('parses STORAGE_PROVIDER strictly and rejects unknown values', () => {
    assert.deepEqual(parseStorageProvider(null), { provider: 'local', error: null });
    assert.deepEqual(parseStorageProvider('LOCAL'), { provider: 'local', error: null });
    assert.deepEqual(parseStorageProvider('s3'), { provider: 's3', error: null });
    assert.deepEqual(parseStorageProvider('GCS'), { provider: 'gcs', error: null });

    const invalid = parseStorageProvider('ftp');
    assert.ok(invalid.error);
    assert.match(invalid.error, /Unsupported STORAGE_PROVIDER/i);
  });

  it('selects LocalDiskPhotoStorageAdapter for local and S3PhotoStorageAdapter for s3', () => {
    const local = createStorageAdapter(baseEnv({ storageProvider: 'local' }));
    assert.equal(local.providerName, 'local');

    const s3 = createStorageAdapter(
      baseEnv({
        storageProvider: 's3',
        storageBucketName: 'eduvo-private-media',
        storageS3Region: 'eu-west-1',
        storageS3AccessKeyId: 'AKIAEXAMPLEKEY',
        storageS3SecretAccessKey: 'SECRETEXAMPLEKEY',
      }),
    );
    assert.equal(s3.providerName, 's3');
  });

  it('fails loudly for invalid STORAGE_PROVIDER, incomplete S3 config, and unimplemented native GCS', () => {
    assert.throws(
      () =>
        createStorageAdapter(
          baseEnv({
            storageProviderError: 'Unsupported STORAGE_PROVIDER "azure".',
          }),
        ),
      /STORAGE_CONFIG_INVALID/,
    );

    assert.throws(
      () =>
        createStorageAdapter(
          baseEnv({
            storageProvider: 's3',
            storageBucketName: null,
          }),
        ),
      /STORAGE_BUCKET_NAME/,
    );

    assert.throws(
      () =>
        createStorageAdapter(
          baseEnv({
            storageProvider: 'gcs',
            storageBucketName: 'eduvo-gcs-bucket',
          }),
        ),
      /Native GCS SDK adapter is not installed/i,
    );
  });

  it('validates database, CORS, session, storage, and Arkesel SMS configuration cleanly', () => {
    assert.equal(isValidMysqlUrl('mysql://eduvo:pass@localhost:3306/eduvo'), true);
    assert.equal(isValidMysqlUrl('postgres://user:pass@localhost:5432/db'), false);
    assert.equal(isValidMysqlUrl('not-a-url'), false);

    assert.equal(parseAllowedCorsOrigin('*'), null);
    assert.equal(parseAllowedCorsOrigin('https://app.eduvo.edu.gh/dashboard'), 'https://app.eduvo.edu.gh');
    assert.equal(parseAllowedCorsOrigin('javascript:alert(1)'), null);

    const prodWarnings = validateServerConfig(
      baseEnv({
        nodeEnv: 'production',
        appUrl: 'http://insecure.example.com',
        databaseConfigured: false,
        authConfigured: false,
        corsAllowedOrigin: null,
        storageProvider: 'local',
        smsProvider: 'arkesel',
        smsConfigured: true,
        smsSenderId: 'EDUVO',
        smsSenderIdApproved: false,
        smsWebhookSecret: 'short',
        smsWebhookConfigured: false,
      }),
    );
    assert.equal(prodWarnings.valid, true);
    assert.ok(prodWarnings.warnings.some((w) => w.includes('STORAGE_PROVIDER')));
    assert.ok(prodWarnings.warnings.some((w) => w.includes('DATABASE_URL')));
    assert.ok(prodWarnings.warnings.some((w) => w.includes('SESSION_SIGNING_SECRET')));
    assert.ok(prodWarnings.warnings.some((w) => w.includes('CORS_ALLOWED_ORIGIN')));
    assert.ok(prodWarnings.warnings.some((w) => w.includes('APP_URL')));
    assert.ok(prodWarnings.warnings.some((w) => w.includes('SMS_SENDER_ID_APPROVED')));
    assert.ok(prodWarnings.warnings.some((w) => w.includes('SMS_WEBHOOK_SECRET')));

    const badS3 = validateServerConfig(
      baseEnv({
        storageProvider: 's3',
        storageBucketName: 'bucket',
        storageS3Region: 'eu-west-1',
        storageS3AccessKeyId: 'key',
        storageS3SecretAccessKey: 'secret',
        storageS3Endpoint: 'ftp://invalid-endpoint',
      }),
    );
    assert.equal(badS3.valid, false);
    assert.ok(badS3.errors.some((e) => e.includes('STORAGE_S3_ENDPOINT')));
  });
});

describe('Storage Adapters — Upload, Retrieval, Deletion & Security', () => {
  const tempDirs: string[] = [];

  after(async () => {
    for (const dir of tempDirs) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('rejects directory traversal and invalid extensions via assertSafeStorageKey', () => {
    assert.equal(
      assertSafeStorageKey('schools/11111111-1111-4111-8111-111111111111/identity/logo.png'),
      'schools/11111111-1111-4111-8111-111111111111/identity/logo.png',
    );
    assert.throws(() => assertSafeStorageKey('../secret.png'), /INVALID_OBJECT_KEY/);
    assert.throws(() => assertSafeStorageKey('schools/a/../../etc/passwd.png'), /INVALID_OBJECT_KEY/);
    assert.throws(() => assertSafeStorageKey('schools/a/evil.svg'), /INVALID_OBJECT_KEY/);
    assert.throws(() => assertSafeStorageKey('public/avatar.png'), /INVALID_OBJECT_KEY/);
  });

  it('uploads, reads, and deletes private images in LocalDiskPhotoStorageAdapter', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'eduvo-storage-test-'));
    tempDirs.push(tmp);
    const local = new LocalDiskPhotoStorageAdapter(tmp);

    const meta = await local.uploadPhoto({
      schoolId: '11111111-1111-4111-8111-111111111111',
      ownerType: 'school_logo',
      ownerId: '11111111-1111-4111-8111-111111111111',
      contentType: 'image/png',
      sizeBytes: PNG_BYTES.length,
      buffer: PNG_BYTES,
    });

    assert.equal(meta.objectKey, 'schools/11111111-1111-4111-8111-111111111111/identity/logo.png');

    const loaded = await local.readPhoto(meta.objectKey);
    assert.ok(loaded);
    assert.equal(loaded.contentType, 'image/png');
    assert.deepEqual(loaded.buffer, PNG_BYTES);

    assert.equal(await local.readPhoto('../../etc/passwd.png'), null);

    await local.deletePhoto(meta.objectKey);
    assert.equal(await local.readPhoto(meta.objectKey), null);
  });

  it('signs private AWS SigV4 PUT/GET/DELETE requests in S3PhotoStorageAdapter without public ACLs', async () => {
    const store = new Map<string, { body: Buffer; contentType: string }>();
    const recorded: Array<{ method: string; url: string; headers: Record<string, string> }> = [];
    const secret = 'super_secret_s3_key_never_leak';
    const accessKey = 'AKIA_TEST_KEY';

    const adapter = new S3PhotoStorageAdapter({
      bucketName: 'eduvo-private',
      region: 'eu-west-1',
      accessKeyId: accessKey,
      secretAccessKey: secret,
      endpoint: 'https://storage.googleapis.com',
      forcePathStyle: true,
      nowImpl: () => new Date('2026-12-23T08:00:00.000Z'),
      fetchImpl: (async (url, init) => {
        const method = init?.method ?? 'GET';
        const headers = (init?.headers ?? {}) as Record<string, string>;
        const urlStr = String(url);
        recorded.push({ method, url: urlStr, headers });

        if (method === 'PUT') {
          const body = Buffer.from(init?.body as Uint8Array);
          store.set(urlStr, { body, contentType: headers['Content-Type'] ?? 'image/png' });
          return new Response('', { status: 200 });
        }
        if (method === 'GET') {
          const item = store.get(urlStr);
          if (!item) return new Response('', { status: 404 });
          return new Response(new Uint8Array(item.body), {
            status: 200,
            headers: { 'Content-Type': item.contentType },
          });
        }
        if (method === 'DELETE') {
          store.delete(urlStr);
          return new Response(null, { status: 204 });
        }
        return new Response('', { status: 405 });
      }) as typeof fetch,
    });

    const meta = await adapter.uploadPhoto({
      schoolId: null,
      ownerType: 'user_avatar',
      ownerId: '22222222-2222-4222-8222-222222222222',
      contentType: 'image/png',
      sizeBytes: PNG_BYTES.length,
      buffer: PNG_BYTES,
    });

    assert.equal(meta.objectKey, 'users/22222222-2222-4222-8222-222222222222/avatar.png');
    assert.equal(recorded[0].method, 'PUT');
    assert.equal(
      recorded[0].url,
      'https://storage.googleapis.com/eduvo-private/users/22222222-2222-4222-8222-222222222222/avatar.png',
    );
    assert.equal(recorded[0].headers['x-amz-acl'], undefined);
    assert.equal(recorded[0].headers['Cache-Control'], 'private, max-age=300');
    assert.match(
      recorded[0].headers.Authorization,
      /^AWS4-HMAC-SHA256 Credential=AKIA_TEST_KEY\/20261223\/eu-west-1\/s3\/aws4_request, SignedHeaders=.*Signature=[0-9a-f]{64}$/,
    );
    assert.ok(!recorded[0].headers.Authorization.includes(secret));

    const loaded = await adapter.readPhoto(meta.objectKey);
    assert.ok(loaded);
    assert.equal(loaded.contentType, 'image/png');
    assert.deepEqual(loaded.buffer, PNG_BYTES);

    const proxyUrl = await adapter.getSignedReadUrl('ignored', meta.objectKey, 300);
    assert.ok(proxyUrl.startsWith('/api/v1/media/object?key='));

    await adapter.deletePhoto(meta.objectKey);
    assert.equal(await adapter.readPhoto(meta.objectKey), null);

    // Unsafe traversal keys never issue network calls
    const countBefore = recorded.length;
    assert.equal(await adapter.readPhoto('../evil.png'), null);
    await adapter.deletePhoto('../evil.png');
    assert.equal(recorded.length, countBefore);
  });

  it('does not leak S3 secret access key when object storage returns an error status', async () => {
    const secret = 'TOP_SECRET_DO_NOT_LEAK_123';
    const adapter = new S3PhotoStorageAdapter({
      bucketName: 'eduvo-private',
      region: 'eu-west-1',
      accessKeyId: 'AKIA_KEY',
      secretAccessKey: secret,
      fetchImpl: (async () => new Response('AccessDenied', { status: 403 })) as typeof fetch,
    });

    await assert.rejects(
      () =>
        adapter.uploadPhoto({
          schoolId: '11111111-1111-4111-8111-111111111111',
          ownerType: 'school_logo',
          ownerId: '11111111-1111-4111-8111-111111111111',
          contentType: 'image/png',
          sizeBytes: PNG_BYTES.length,
          buffer: PNG_BYTES,
        }),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.match(err.message, /HTTP 403/);
        assert.ok(!err.message.includes(secret));
        return true;
      },
    );
  });
});
