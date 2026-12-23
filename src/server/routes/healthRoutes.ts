import { Router } from 'express';
import type { HealthCheckResponse } from '../../shared/types.ts';
import type { ServerEnvConfig } from '../config/env.ts';

export function createHealthRouter(env: ServerEnvConfig) {
  const router = Router();

  router.get('/health', (_req, res) => {
    const payload: HealthCheckResponse = {
      status: 'ok',
      service: 'eduvo-api',
      environment: env.nodeEnv,
      phase: 'Phases 2–6 — Complete SaaS Platform',
      database: 'mysql',
      orm: 'prisma',
      databaseConfigured: env.databaseConfigured,
      databaseConnectionStatus: env.databaseConnectionStatus,
      authConfigured: env.authConfigured,
      smsConfigured: Boolean(env.smsConfigured),
      storageProvider: env.storageProvider,
      timestamp: new Date().toISOString(),
    };
    res.status(200).json(payload);
  });

  return router;
}
