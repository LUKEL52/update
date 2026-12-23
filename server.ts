import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { loadServerEnv, validateServerConfig } from './src/server/config/env.ts';
import { createApiApp } from './src/server/app.ts';
import { logger } from './src/server/utils/logger.ts';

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
  const validation = validateServerConfig(env);
  for (const warning of validation.warnings) {
    logger.warn(warning);
  }
  if (!validation.valid) {
    for (const err of validation.errors) {
      logger.error('Configuration error', { detail: err });
    }
    throw new Error(`Invalid server configuration: ${validation.errors.join(' ')}`);
  }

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
