import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { createApiApp } from '../src/server/app.ts';

let server: http.Server;
let baseUrl: string;

before(async () => {
  const app = createApiApp({
    nodeEnv: 'test',
    port: 0,
    appUrl: 'http://localhost',
    corsAllowedOrigin: 'http://localhost:3000',
    databaseConfigured: false,
    databaseConnectionStatus: 'unconfigured',
    authConfigured: false,
    storageProvider: 'local',
    storageLocalDir: './var/uploads',
  });

  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });

  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Could not bind test HTTP server.');
  }
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
});

describe('Phase 1 REST API contracts', () => {
  it('returns honest MySQL + Prisma health status without exposing secrets', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    const body = (await res.json()) as Record<string, unknown>;
    assert.equal(body.status, 'ok');
    assert.equal(body.service, 'eduvo-api');
    assert.equal(body.database, 'mysql');
    assert.equal(body.orm, 'prisma');
    assert.equal(body.databaseConfigured, false);
    assert.equal(body.databaseConnectionStatus, 'unconfigured');
    assert.equal('DATABASE_URL' in body, false);
  });

  it('echoes CORS header only for the explicit allowed origin', async () => {
    const allowed = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'http://localhost:3000' },
    });
    assert.equal(allowed.headers.get('access-control-allow-origin'), 'http://localhost:3000');

    const denied = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'https://evil.example' },
    });
    assert.equal(denied.headers.get('access-control-allow-origin'), null);
  });

  it('returns all 14 planned architectural modules', async () => {
    const res = await fetch(`${baseUrl}/api/v1/architecture/modules`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { data: unknown[] };
    assert.equal(body.data.length, 14);
  });

  it('returns all 8 RBAC role definitions', async () => {
    const res = await fetch(`${baseUrl}/api/v1/architecture/roles`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { data: unknown[] };
    assert.equal(body.data.length, 8);
  });

  it('returns honest 503 DATABASE_NOT_CONFIGURED on auth login when MySQL is unset', async () => {
    const res = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'user@example.edu.gh', password: 'Password123' }),
    });
    assert.equal(res.status, 503);
    const body = (await res.json()) as { error: { code: string } };
    assert.equal(body.error.code, 'DATABASE_NOT_CONFIGURED');
  });

  it('requires authentication on /api/v1/schools', async () => {
    const res = await fetch(`${baseUrl}/api/v1/schools`);
    assert.equal(res.status, 401);
    const body = (await res.json()) as { error: { code: string } };
    assert.equal(body.error.code, 'AUTHENTICATION_REQUIRED');
  });

  it('requires authentication on all active Phase 3–6 domain endpoints', async () => {
    for (const path of [
      '/api/v1/classes/classes',
      '/api/v1/students',
      '/api/v1/teachers',
      '/api/v1/parents',
      '/api/v1/exams',
      '/api/v1/fees/items',
      '/api/v1/subscriptions/my-school',
      '/api/v1/communications',
      '/api/v1/sms/my-wallet',
      '/api/v1/certificates',
    ]) {
      const res = await fetch(`${baseUrl}${path}`);
      assert.equal(res.status, 401, `Expected 401 for ${path}`);
      const body = (await res.json()) as { error: { code: string } };
      assert.equal(body.error.code, 'AUTHENTICATION_REQUIRED');
    }
  });

  it('returns 400 INVALID_JSON on malformed JSON bodies', async () => {
    const res = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid-json',
    });
    assert.equal(res.status, 400);
    const body = (await res.json()) as { error: { code: string } };
    assert.equal(body.error.code, 'INVALID_JSON');
  });

  it('returns 404 JSON for unknown /api routes', async () => {
    const res = await fetch(`${baseUrl}/api/nonexistent`);
    assert.equal(res.status, 404);
    const body = (await res.json()) as { error: { code: string } };
    assert.equal(body.error.code, 'NOT_FOUND');
  });
});
