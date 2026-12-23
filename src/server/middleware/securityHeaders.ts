import type { NextFunction, Request, Response } from 'express';
import crypto from 'node:crypto';
import type { ServerEnvConfig } from '../config/env.ts';

/**
 * Baseline HTTP security headers compatible with embedded preview iframes.
 * Intentionally avoids X-Frame-Options and wildcard CORS on API endpoints.
 */
export function createSecurityMiddleware(env: ServerEnvConfig) {
  return (req: Request, res: Response, next: NextFunction) => {
    const requestId = req.header('x-request-id') ?? crypto.randomUUID();
    res.locals.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

    const origin = req.header('origin');
    if (
      origin &&
      env.corsAllowedOrigin &&
      env.corsAllowedOrigin !== '*' &&
      origin === env.corsAllowedOrigin
    ) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    next();
  };
}
