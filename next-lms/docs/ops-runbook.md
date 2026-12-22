# Operations Runbook

This runbook documents the 5 production-safety additions:

1. Notification dedupe/throttle
2. Admin audit logs
3. Health endpoint
4. Backup/restore commands
5. E2E smoke flow

## 1) Notification dedupe/throttle

- Location: `src/lib/server/notifications.js`
- Behavior: repeated identical notifications (same `organization_id + type + title + message + recipient`) are suppressed during a window.
- Env:
  - `NOTIFICATION_DEDUPE_WINDOW_MS` (default `120000`)

## 2) Admin audit logs

- API:
  - `GET /api/admin/audit?limit=50&page=1&action=&entity=&search=`
  - `POST /api/admin/audit` (manual note)
- Storage:
  - Saved as `learning_assets` rows under `storagePath` prefix `__audit__/{organizationId}/...`
- Automatic hooks currently added for:
  - Groups: create/update/delete
  - Users: create/update/password reset/delete
  - Courses: create/update/delete
  - Sections: create/update/delete
- Retention env:
  - `AUDIT_LOG_RETENTION_DAYS` (default `180`)
  - `AUDIT_LOG_RETENTION_SWEEP_INTERVAL_MS` (default `21600000`)
- Access control env (optional):
  - `AUDIT_LOG_ALLOWED_USERS` (comma-separated usernames/emails)
  - `AUDIT_LOG_ALLOWED_USER_IDS` (comma-separated numeric user ids)
  - `AUDIT_LOG_SHOW_IN_MENU` (`true/false`, default `false`)

Behavior:

- If `AUDIT_LOG_ALLOWED_USERS` and `AUDIT_LOG_ALLOWED_USER_IDS` are empty, all admins can access.
- If either list is set, only matched admins can access `/api/admin/audit` and `/admin-dashboard/report/audit-log`.
- Menu item is hidden by default; enable explicitly with `AUDIT_LOG_SHOW_IN_MENU=true`.

## 3) Health endpoint

- API: `GET /api/health`
- Returns:
  - app status (`ok` or `degraded`)
  - database connectivity check
  - mail configuration availability
  - app URL visibility
- HTTP status:
  - `200` when healthy
  - `503` when degraded

## Security notes

### Database migrations and Docker (security review M6)

- The web image runs as the built-in non-root `node` user. Its Docker build context excludes local secrets and data (`private/`, `storage/`, `.local-media/`, CSV exports, `.env*`, E2E and test documentation).
- Application startup never changes the schema. Run `npx prisma migrate deploy --schema prisma/schema.prisma` as an explicit, audited release step after the database is reachable and before deploying a new web image. Do not use `prisma db push` in production.
- Both compose definitions use MySQL's `MYSQL_USER`/`MYSQL_PASSWORD` app account; `root` is reserved for initial database administration. Set `MYSQL_ROOT_PASSWORD` and `MYSQL_APP_PASSWORD` outside the repository.
- The development compose maps MySQL and web only to `127.0.0.1`; the production compose does not map either database or web port and Caddy is the public TLS reverse proxy. Production deployments must keep it that way.

- `CRON_SECRET` is required for `/api/cron/enrollment-expiry-reminders`.
  - If missing, endpoint returns `503` and will not run.
- `ALLOW_AUTH_SEED=true` now requires both:
  - `AUTH_SEED_TOKEN` (send via `x-seed-token` header)
  - `AUTH_SEED_ADMIN_PASSWORD` (minimum 12 chars)
- `POST /api/auth/forgot-password` always returns a generic success payload to reduce account enumeration risk.

### Client address and rate limits (security review M1) — production requirement

- **Production runs behind Caddy with `TRUSTED_PROXY_HOPS=1`, and the app port bound to `127.0.0.1`** (`127.0.0.1:${APP_PORT}:3000` in compose), so only Caddy can reach the app. Caddy's `reverse_proxy` replaces the `X-Forwarded-For` of an untrusted client with the connection address, so the right-most entry is the real client.
- Without that setting (`TRUSTED_PROXY_HOPS` unset or `0`), the app trusts no forwarding header. Next.js route handlers cannot read the socket address (Next fills `X-Forwarded-For` with it only when the client sent none), so addresses are recorded as `untrusted:<value>`:
  - a client that does not forge the header keeps its own per-IP bucket; there is never one global bucket that one attacker could exhaust for everyone;
  - a client that forges it can evade per-IP limits, so the account-scoped limiters (`/api/auth/login`, `/api/auth/forgot-password`) then key by the account alone, and login has a per-account back-off (`src/lib/server/login-backoff.js`: 5 free failures, then 1 s doubling to 15 min, forgotten 30 min after the last failure, cleared by a successful sign-in; OWASP Authentication Cheat Sheet, "Account Lockout").
- Local e2e sends a random `X-Forwarded-For` per test, so `.env.local` sets `TRUSTED_PROXY_HOPS=1` as if a proxy were in front.
- Limiters are in memory per process. Running more than one instance needs a shared store.

### Sessions (P7-BUG-001 / security review M2)

- Logout ends **this sign-in** on the server: every session token carries a random `sid` (kept across `/api/auth/touch` renewals); logout stores it in `revoked_sessions` until the token could have expired, and every route and `touch` refuse it. Other devices stay signed in. A token minted before `sid` existed is ended by bumping `tokenVersion` (all devices). "Sign out everywhere" remains the `tokenVersion` bump (password change, role/status change).
- Absolute lifetime from sign-in (`at` claim; `touch` can never move it): `SESSION_ABSOLUTE_TIMEOUT_SECONDS` (default 12 h) and `SESSION_REMEMBER_ABSOLUTE_TIMEOUT_SECONDS` (default 30 days). OWASP Session Management Cheat Sheet: "Manual Session Expiration" (invalidate on the server; revoke every ID of the logical session together) and "Absolute Timeout".

### Uploaded images (security review H1)

- `POST /api/uploads/image` accepts PNG, JPEG and WebP only, by magic bytes; the stored extension comes from the detected type. `GET /api/uploads/image` serves only bytes that sniff as those types, with `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox` and the sniffed `Content-Type`; anything else gets the static fallback image.
- Files are still written to `public/uploads/courses` (the production volume), so they are also served statically at `/uploads/courses/<name>`. Planned move: write to `UPLOADS_DIR` (for example `/app/storage/uploads`) outside `public/`, add that path as a volume in compose and drop the `public/uploads` mount, then copy the existing files across (the GET route already reads `UPLOADS_DIR` first). That change belongs with the compose/Docker hardening (M6).

## 4) Backup/restore

Use DB env variables:

- `DB_HOST`
- `DB_PORT`
- `DB_USER`
- `DB_PASSWORD`
- `DB_NAME`

Commands:

```bash
npm run backup:db
npm run backup:db -- --out ./backups/manual-2026-04-04.sql
npm run restore:db -- --file ./backups/manual-2026-04-04.sql
npm run restore:db -- --file ./backups/manual-2026-04-04.sql --force
```

Notes:

- Scripts require local MySQL client tools (`mysqldump`, `mysql`) to be installed and available in PATH.
- `restore` is destructive to current DB content.

## 5) E2E smoke flow

Command:

```bash
E2E_BASE_URL=http://127.0.0.1:8080 \
E2E_USERNAME=administrator \
E2E_PASSWORD=your_password \
npm run e2e:click
```

What it checks:

- Login flow works.
- Protected core pages load without HTTP 4xx/5xx.
- Page body does not show `Internal server error`.
