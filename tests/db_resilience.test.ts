import assert from 'node:assert/strict';
import http from 'node:http';
import { describe, it } from 'node:test';
import { Prisma } from '@prisma/client';
import {
  DatabaseUnavailableError,
  isDatabaseRecordNotFoundError,
  isDatabaseSchemaMissingError,
  isDatabaseUnavailableError,
  isDatabaseUniqueConstraintError,
} from '../src/server/db/prisma.ts';
import { createApiApp } from '../src/server/app.ts';
import type { AuditRepository } from '../src/server/modules/audit/repository.ts';
import type { AuthRepository } from '../src/server/modules/auth/repository.ts';

function makeStubAuditRepo(): AuditRepository {
  return {
    async append() {
      throw new Error('unexpected');
    },
    async listPlatformLogs() {
      return [];
    },
    async listSchoolLogs() {
      return [];
    },
  };
}

function makeOfflineAuthRepo(errorToThrow: Error): AuthRepository {
  return {
    async countPlatformSuperAdmins() {
      throw errorToThrow;
    },
    async createPlatformSuperAdmin() {
      throw errorToThrow;
    },
    async findUserByEmail() {
      throw errorToThrow;
    },
    async findUserById() {
      throw errorToThrow;
    },
    async updateUserAvatar() {
      throw errorToThrow;
    },
    async listMembershipsForUser() {
      throw errorToThrow;
    },
    async createSession() {
      throw errorToThrow;
    },
    async findActiveSessionByTokenHash() {
      throw errorToThrow;
    },
    async updateSessionActiveMembership() {
      throw errorToThrow;
    },
    async revokeSessionByTokenHash() {
      throw errorToThrow;
    },
  };
}

describe('Database offline & Prisma error resilience', () => {
  it('classifies Prisma connectivity, missing-schema, conflict, and not-found errors accurately', () => {
    assert.equal(isDatabaseUnavailableError(new DatabaseUnavailableError()), true);
    assert.equal(
      isDatabaseUnavailableError(
        new Prisma.PrismaClientInitializationError('Can not reach database', '6.19.3'),
      ),
      true,
    );
    assert.equal(
      isDatabaseUnavailableError(
        new Prisma.PrismaClientKnownRequestError('conn lost', { code: 'P1001', clientVersion: '6.19.3' }),
      ),
      true,
    );
    assert.equal(isDatabaseUnavailableError(new Error('some other bug')), false);

    assert.equal(
      isDatabaseSchemaMissingError(
        new Prisma.PrismaClientKnownRequestError('missing table', { code: 'P2021', clientVersion: '6.19.3' }),
      ),
      true,
    );
    assert.equal(
      isDatabaseSchemaMissingError(
        new Prisma.PrismaClientKnownRequestError('missing col', { code: 'P2022', clientVersion: '6.19.3' }),
      ),
      true,
    );
    assert.equal(
      isDatabaseUniqueConstraintError(
        new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: '6.19.3' }),
      ),
      true,
    );
    assert.equal(
      isDatabaseRecordNotFoundError(
        new Prisma.PrismaClientKnownRequestError('missing', { code: 'P2025', clientVersion: '6.19.3' }),
      ),
      true,
    );
  });

  it('returns 200 with honest unreachable status on /bootstrap-status and 503 on /login when MySQL is offline', async () => {
    const app = createApiApp(
      {
        nodeEnv: 'test',
        port: 0,
        appUrl: 'http://localhost',
        corsAllowedOrigin: 'http://localhost:3000',
        databaseConfigured: true,
        databaseConnectionStatus: 'not_checked',
        authConfigured: true,
        storageProvider: 'local',
        storageLocalDir: './var/uploads',
      },
      {
        authRepo: makeOfflineAuthRepo(new DatabaseUnavailableError()),
        auditRepo: makeStubAuditRepo(),
      },
    );

    const server: http.Server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('Bind failed');
      const baseUrl = `http://127.0.0.1:${addr.port}`;

      const statusRes = await fetch(`${baseUrl}/api/v1/auth/bootstrap-status`);
      assert.equal(statusRes.status, 200);
      const statusJson = (await statusRes.json()) as {
        databaseConfigured: boolean;
        bootstrapAvailable: boolean;
        message: string;
      };
      assert.equal(statusJson.databaseConfigured, false);
      assert.equal(statusJson.bootstrapAvailable, false);
      assert.match(statusJson.message, /unreachable/i);

      const loginRes = await fetch(`${baseUrl}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'user@example.com', password: 'Password123' }),
      });
      assert.equal(loginRes.status, 503);
      const loginJson = (await loginRes.json()) as { error: { code: string } };
      assert.equal(loginJson.error.code, 'DATABASE_UNAVAILABLE');
    } finally {
      await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
    }
  });

  it('returns honest migration-required status on /bootstrap-status when tables are missing (P2021)', async () => {
    const app = createApiApp(
      {
        nodeEnv: 'test',
        port: 0,
        appUrl: 'http://localhost',
        corsAllowedOrigin: 'http://localhost:3000',
        databaseConfigured: true,
        databaseConnectionStatus: 'not_checked',
        authConfigured: true,
        storageProvider: 'local',
        storageLocalDir: './var/uploads',
      },
      {
        authRepo: makeOfflineAuthRepo(
          new Prisma.PrismaClientKnownRequestError('Table missing', {
            code: 'P2021',
            clientVersion: '6.19.3',
          }),
        ),
        auditRepo: makeStubAuditRepo(),
      },
    );

    const server: http.Server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('Bind failed');
      const baseUrl = `http://127.0.0.1:${addr.port}`;

      const statusRes = await fetch(`${baseUrl}/api/v1/auth/bootstrap-status`);
      assert.equal(statusRes.status, 200);
      const statusJson = (await statusRes.json()) as {
        databaseConfigured: boolean;
        bootstrapAvailable: boolean;
        message: string;
      };
      assert.equal(statusJson.databaseConfigured, false);
      assert.equal(statusJson.bootstrapAvailable, false);
      assert.match(statusJson.message, /prisma:migrate:deploy/i);
    } finally {
      await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
    }
  });
});
