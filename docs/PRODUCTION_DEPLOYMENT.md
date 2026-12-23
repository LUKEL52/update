# EDUVO Production Deployment Guide

This guide lists the exact configuration required to run EDUVO outside Google AI Studio in staging or production. **Never commit real credentials to Git.**

---

## 1. Runtime & Environment Variables

Copy `.env.example` to your hosting provider's secret manager / environment settings:

| Variable | Production Value / Requirement |
| --- | --- |
| `NODE_ENV` | `production` |
| `PORT` | `3000` (or platform-injected port) |
| `APP_URL` | Public HTTPS origin, e.g. `https://app.eduvo.edu.gh` (no trailing slash) |
| `CORS_ALLOWED_ORIGIN` | Exact allowed browser origin, e.g. `https://app.eduvo.edu.gh` (never `*`) |
| `LOG_LEVEL` | `info` (or `warn` to reduce volume) |
| `DATABASE_URL` | MySQL 8.0+ connection string with TLS (`?sslaccept=strict`) |
| `SESSION_SIGNING_SECRET` | Random secret (`48` bytes base64url). Generate with `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` |
| `STORAGE_PROVIDER` | `s3` (recommended for production) or `local` with a persistent mounted volume. Note: native `gcs` SDK adapter is not installed; use `s3` with GCS S3-interop endpoint for GCS buckets. |
| `STORAGE_BUCKET_NAME` | Target private bucket name for avatars and school logos (required for `s3`/`gcs`) |
| `STORAGE_S3_REGION` | Bucket region, e.g. `eu-west-1` or `auto` for R2 (required for `s3`) |
| `STORAGE_S3_ACCESS_KEY_ID` | Private S3 / R2 / GCS HMAC access key ID (required for `s3`) |
| `STORAGE_S3_SECRET_ACCESS_KEY` | Private S3 / R2 / GCS HMAC secret key (required for `s3`) |
| `STORAGE_S3_ENDPOINT` | Optional custom endpoint (e.g. Cloudflare R2, MinIO, or `https://storage.googleapis.com`) |
| `STORAGE_S3_FORCE_PATH_STYLE` | Set `true` for MinIO or path-style S3 endpoints |
| `STORAGE_LOCAL_DIR` | Absolute path on persistent disk if using `local` |
| `SMS_PROVIDER` | `arkesel` |
| `SMS_API_KEY` | Server-side Arkesel API v2 key from dashboard |
| `SMS_SENDER_ID` | Approved Sender ID (e.g. `EDUVO` once approved by Arkesel) |
| `SMS_SENDER_ID_APPROVED` | Keep `false` until Arkesel approves the sender ID (blocks live dispatch while allowing sandbox mode) |
| `SMS_WEBHOOK_SECRET` | Strong secret (16+ chars) configured identically in Arkesel webhook settings |
| `SMS_TIMEOUT_MS` | `10000` (clamped between `1000` and `60000`) |

---

## 2. MySQL 8.0+ Database Setup

1. Provision a **MySQL 8.0+** instance using **InnoDB** and `utf8mb4` / `utf8mb4_unicode_ci`.
2. Create a dedicated least-privilege database user (`eduvo_app`) scoped only to the production database.
3. Run schema migrations before starting traffic:
   ```bash
   npx prisma generate
   npx prisma migrate deploy
   ```
4. Verify connectivity from the server container:
   - `GET /api/health` returns `databaseConfigured: true` (note: this reports configuration, not live ping).
   - `GET /api/v1/auth/bootstrap-status` confirms whether the database is reachable and initialized.

---

## 3. Build & Start Commands

```bash
npm ci
npm run build
npm start
```

The production server executes `node dist-server/server.js` (compiled from `server.ts` via `esbuild`) and serves both `/api/*` and the built `dist/` SPA bundle on `PORT`.

---

## 4. Persistent Cloud File Storage

User profile pictures and school logos are accessed strictly through authenticated tenant-scoped endpoints (`/api/v1/media/...`).

- **Implemented adapter**: `S3PhotoStorageAdapter` (`src/server/modules/storage/s3Adapter.ts`) supports private Amazon S3 and S3-compatible buckets (Cloudflare R2, MinIO, Google Cloud Storage S3-interop via `https://storage.googleapis.com`) using AWS Signature V4 (`AWS4-HMAC-SHA256`) with zero public ACLs.
- **Adapter selection**: Controlled strictly by `STORAGE_PROVIDER` in `src/server/modules/storage/factory.ts`. Startup validation fails fast when `STORAGE_PROVIDER` is invalid or required credentials are missing.
- **GCS native SDK note**: Native `@google-cloud/storage` SDK is not installed; setting `STORAGE_PROVIDER=gcs` intentionally fails startup validation and explains how to use GCS S3-interop (`STORAGE_PROVIDER=s3` + HMAC keys) or add `@google-cloud/storage`.
- **Verification note**: S3 adapter request signing, upload, retrieval, deletion, and traversal protection are unit-tested with mocked `fetch`, but live bucket read/write verification requires real cloud credentials and bucket infrastructure.
- **Single-VM fallback**: If running a single-VM deployment with `STORAGE_PROVIDER=local`, mount a durable volume at `STORAGE_LOCAL_DIR` and include it in automated backups.

---

## 5. Automated Database Backups & Restore Testing

### Daily Backup (cron / managed DB snapshot)
```bash
mysqldump --single-transaction --routines --triggers --hex-blob \
  -h "$DB_HOST" -u "$DB_BACKUP_USER" -p "$DB_NAME" \
  | gzip > "/backups/eduvo-$(date +%Y%m%d-%H%M%S).sql.gz"
```

- Enable **point-in-time recovery (PITR)** / binary logs on managed MySQL.
- Retain daily backups for at least **30 days** and monthly snapshots for **12 months** in encrypted off-site storage.
- **Test restore quarterly** into an isolated staging database and confirm table row counts and login.

---

## 6. Monitoring, Logging & Health Probes

- In `NODE_ENV=production`, `src/server/utils/logger.ts` emits **structured JSON lines** (`timestamp`, `severity`, `service`, `message`, `context`) with automatic secret redaction.
- Forward `stdout`/`stderr` to your log aggregator (Cloud Logging, Datadog, Grafana Loki, etc.).
- Alert on:
  - `severity=ERROR` spikes or `INTERNAL_ERROR` / `DATABASE_UNAVAILABLE` responses.
  - Non-200 responses from `GET /api/health`.
  - Arkesel SMS webhook `401 INVALID_WEBHOOK_SIGNATURE` or dispatch `failed` spikes.
- Configure uptime checks against `GET /api/health`.

---

## 7. Arkesel SMS Go-Live Checklist

EDUVO implements the official Arkesel SMS API v2 (`https://developers.arkesel.com/`). Because Sender ID `EDUVO` is currently awaiting approval, **live non-sandbox SMS dispatch is blocked on the server by default** (`SMS_SENDER_ID_APPROVED=false`).

1. **Wait for Sender ID approval**: Confirm `EDUVO` is marked **Approved** in the Arkesel dashboard.
2. **Configure environment variables**: Set `SMS_PROVIDER=arkesel`, `SMS_API_KEY`, `SMS_SENDER_ID=EDUVO`, `SMS_WEBHOOK_SECRET`, and `APP_URL` (HTTPS). Keep `SMS_SENDER_ID_APPROVED=false` during sandbox testing.
3. **Register webhook URL in Arkesel**:
   - Endpoint: `https://<your-domain>/api/v1/sms/webhooks/arkesel`
   - Secret: identical to `SMS_WEBHOOK_SECRET`
   - Verifies `X-Arkesel-Webhook-Timestamp` (5-minute replay protection), `X-Arkesel-Webhook-Signature` (`v1=<hex>` canonical HMAC-SHA256), and deduplicates `X-Arkesel-Webhook-Id` via both a bounded TTL replay cache and repository metadata.
4. **Run sandbox test first**: Queue a batch with valid Ghanaian test numbers (`024...` / `+233...`) and check **Use Arkesel sandbox mode**.
5. **Enable live dispatch after approval**: Set `SMS_SENDER_ID_APPROVED=true` only after Arkesel approves the sender ID.
6. **Run one live delivery test**: Send a real test SMS to an owned Ghanaian phone number and verify the webhook transitions the dispatch log from `accepted_by_provider` → `sent` → `delivered`.
