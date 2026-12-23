import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { loadServerEnv, type ServerEnvConfig } from './src/server/config/env.ts';
import { createApiApp } from './src/server/app.ts';
import { logger } from './src/server/utils/logger.ts';

function warnProductionReadiness(env: ServerEnvConfig) {
  if (env.nodeEnv !== 'production') return;
  if (!env.databaseConfigured) {
    logger.warn('DATABASE_URL is not configured for MySQL 8.0+.');
  }
  if (!env.authConfigured) {
    logger.warn('SESSION_SIGNING_SECRET is missing. Generate a 32+ byte secret for production.');
  }
  if (!env.corsAllowedOrigin) {
    logger.warn('CORS_ALLOWED_ORIGIN is not explicitly configured. Cross-origin browser calls will be blocked.');
  }
  if (!env.appUrl.startsWith('https://')) {
    logger.warn('APP_URL does not use HTTPS. Arkesel delivery webhooks require a public HTTPS URL.');
  }
  if (env.storageProvider === 'local') {
    logger.warn('STORAGE_PROVIDER is set to local disk. Use gcs or s3 for persistent production media storage.');
  }
  if (env.smsProvider?.toLowerCase() === 'arkesel' && !env.smsWebhookConfigured) {
    logger.warn('SMS_WEBHOOK_SECRET is missing. Arkesel delivery status webhooks will fail closed.');
  }
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveClientDistDir(): string {
  const candidates = [
    path.resolve(__dirname, 'dist'),
    path.resolve(__dirname, '../dist'),
    path.resolve(process.cwd(), 'dist'),
  ];
  return candidates.find((candidate) => fs.existsSync(path.resolve(candidate, 'index.html'))) ?? candidates[0];
}

async function startServer() {
  const env = loadServerEnv();
  const app = createApiApp(env);

  if (env.nodeEnv !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = resolveClientDistDir();
    const indexHtml = path.resolve(distDir, 'index.html');

    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
    }

    app.use((req, res, next) => {
      if (req.path.startsWith('/api')) {
        next();
        return;
      }
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
        return;
      }
      res.status(404).send('Production build not found. Run npm run build first.');
    });
  }

  warnProductionReadiness(env);

  app.listen(env.port, '0.0.0.0', () => {
    logger.info('EDUVO server started', {
      url: `http://localhost:${env.port}`,
      environment: env.nodeEnv,
      storageProvider: env.storageProvider,
      smsProvider: env.smsProvider ?? 'unconfigured',
    });
  });
}

startServer().catch((err) => {
  logger.error('Failed to start EDUVO server', { error: err });
  process.exit(1);
});
