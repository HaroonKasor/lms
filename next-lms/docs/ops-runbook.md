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

- Public probe: `GET /api/health` (no session required).
  - `200` with `{"status":"ok","checks":{"database":{"ok":true}}}` when the database connectivity check succeeds.
  - `503` with `{"status":"degraded","checks":{"database":{"ok":false,"error":"Database check failed"}}}` when it fails.
- Admin diagnostics: `GET /api/health?details=1` requires a valid admin session.
  - Returns the same status and database availability, plus timestamp, uptime in seconds, database latency and total latency in milliseconds, a mail configuration boolean and the configured HTTP(S) app origin (or `null`). Mail configuration availability does not test delivery.
  - Anonymous requests for details get `401 UNAUTHORIZED`; signed-in non-admins get `403 FORBIDDEN`. If session verification fails internally, the endpoint returns `503 INTERNAL_ERROR`.
- Health responses are non-cacheable. Configure automated health/readiness monitors to probe `GET /api/health` without the details parameter and expect HTTP `200` with `status: "ok"` and `checks.database.ok: true`. Operators can request details with an authenticated admin session when investigating a failure.

## Security notes

### Database migrations and Docker (security review M6)

- The web image runs as the built-in non-root `node` user on Node.js 22 (required by the current `sanitize-html` parser). Its Docker build context excludes `private/`, `storage/`, `.local-media/`, CSV exports, `.env*`, E2E and test documentation. The system Chromium and Thai fonts are installed for certificate PDFs; `CHROMIUM_PATH=/usr/bin/chromium-browser` is set in the image.
- Both compose definitions use MySQL's database-scoped `MYSQL_USER`/`MYSQL_PASSWORD` app account. Set `MYSQL_ROOT_PASSWORD` and `MYSQL_APP_PASSWORD` through deployment secrets. MySQL initializes this account only on a new data volume. For an existing volume, provision/verify `MYSQL_APP_USER` and its password on the database before changing the web credentials.
- Supply the original, unencoded app password to Compose. When using a Compose environment file, follow its single-quoted literal syntax for characters such as dollar signs. Both web services pass the raw credentials through `DB_*`. At container startup, the entrypoint percent-encodes the username, password and database name into `DATABASE_URL` in memory. An explicitly supplied `DATABASE_URL` (such as a release account URL passed by name to `docker compose run -e DATABASE_URL`) takes precedence for Prisma CLI commands. The application adapter continues to use the raw `DB_*` values. Use `docker compose run` for Prisma CLI tasks, so the entrypoint runs, or use `docker compose -f docker-compose.prod.yml exec web sh /usr/local/bin/lms-entrypoint` followed by the command. See [Compose variable syntax](https://docs.docker.com/compose/how-tos/environment-variables/variable-interpolation/) and [Prisma connection URLs](https://www.prisma.io/docs/orm/v7/reference/connection-urls).
- Give the runtime account `SELECT`, `INSERT`, `UPDATE` and `DELETE` on the LMS database (after verifying all deployed paths use migration-managed tables). Provision a separate release account with schema migration permissions scoped to the same database. The official MySQL image initially grants its app account all privileges on `MYSQL_DATABASE`; an administrator must narrow that grant on the actual database. See [MySQL image initialization](https://hub.docker.com/_/mysql) and [Prisma production migrations](https://www.prisma.io/docs/orm/prisma-migrate/workflows/development-and-production).
- Development Compose binds MySQL, web, phpMyAdmin and both Mailpit ports to `127.0.0.1`. Production publishes only Caddy's HTTP and HTTPS ports. Production sets `TRUSTED_PROXY_HOPS=1`. The direct local Compose defaults to `0`. See [Docker port publishing](https://docs.docker.com/engine/network/port-publishing/).

#### Production database access (2026-12-22)

Production phpMyAdmin has been retired. Caddy forwards all paths to the web app, including former admin UI paths. For authorized maintenance, SSH to the production host and use the MySQL client inside the DB container. The password prompt keeps the password out of the command line and shell history.

```sh
docker compose -f docker-compose.prod.yml exec db mysql --user=root --password
```

Use the least-privileged maintenance account that can perform the operation when one is available. For the first release after phpMyAdmin removal, verify the production Compose project and its orphaned containers before using the release commands below. The previous phpMyAdmin container is removed via `--remove-orphans`, and Caddy is recreated to load the updated Caddyfile.

#### Persistent storage and non-root ownership

The production web service mounts these host directories under `/app`. Include them in the backup/restore procedure along with the database.

| Host directory under `next-lms/` | Runtime use |
| --- | --- |
| `data/` | Existing application data mount |
| `public/content/` | Existing content mount for legacy content |
| `public/uploads/courses/` | Uploaded course images and user avatars |
| `private/` | Certificate template images and rendered certificate PDFs |
| `storage/` | TinCan packages, media uploads, book PDFs and covers, lesson package images, course covers and temporary book uploads |

The storage mount covers the default `TINCAN_STORAGE_DIR`, `MEDIA_STORAGE_DIR`, and `BOOK_STORAGE_DIR` locations. If a deployment overrides a storage root, locate it inside the corresponding persistent mount or mount the override separately. Keep private storage outside `public/`.

During the first non-root release, back up all five directories. Before replacing the old web container, save any existing `/app/private` and `/app/storage` data from it to an access-restricted backup, and restore/merge that data into the corresponding host directories. A new bind mount obscures existing in-container files.

On the production Linux host, from the repository root, prepare the directories once for the image's `node` user (UID/GID 1000 for the standard Node image and Docker UID mapping).

```sh
sudo mkdir -p next-lms/data next-lms/public/content next-lms/public/uploads/courses next-lms/private next-lms/storage
sudo chown -R 1000:1000 next-lms/data next-lms/public/content next-lms/public/uploads/courses next-lms/private next-lms/storage
sudo chmod 0750 next-lms/data next-lms/public/content next-lms/public/uploads/courses next-lms/private next-lms/storage
```

With rootless Docker or user namespace remapping, use the host UID/GID that maps to container UID/GID 1000. Preserve restricted permissions on existing private files. After building and before replacing the running web container, verify that the mounted directories are writable by the image user.

```sh
docker compose -f docker-compose.prod.yml run --rm --no-deps --entrypoint sh web -ec '
  id
  test "$(id -u)" -eq 1000
  for dir in data public/content public/uploads/courses private storage; do
    probe=$(mktemp "/app/$dir/.write-check.XXXXXX") || {
      echo "Cannot write /app/$dir; check host ownership and permissions." >&2
      exit 1
    }
    rm "$probe"
  done
'
```

See [Docker bind mounts](https://docs.docker.com/engine/storage/bind-mounts/) and [Node Alpine Dockerfile](https://github.com/nodejs/docker-node/blob/main/22/alpine3.24/Dockerfile).

#### Chromium certificate PDF smoke test

`playwright-core` 1.58.2 expects Chromium/Chrome for Testing 145.0.7632.6 (see its installed `browsers.json`). As of 2026-12-22 the floating `node:22-alpine` tag targets Alpine 3.24, whose x86_64 Chromium package is 158.0.8127.107-r0 and provides `chromium-browser`. The exact package depends on when the image was built. Playwright does not guarantee compatibility with a separately installed browser, and Alpine/musl is outside its supported Docker browser distribution. Treat PDF rendering as a release smoke test. See [Node tags](https://hub.docker.com/_/node/), [Alpine Chromium package](https://pkgs.alpinelinux.org/package/v3.24/community/x86_64/chromium), [Playwright browser launch](https://playwright.dev/docs/api/class-browsertype#browser-type-launch) and [Playwright on Docker](https://playwright.dev/docs/docker).

After building the release image, check the actual Alpine and Chromium versions, executable and headless PDF rendering as the non-root image user. The smoke test creates a PDF in memory without database or network requests.

```sh
docker compose -f docker-compose.prod.yml run --rm --no-deps --entrypoint sh web -ec '
  id
  test "$(id -u)" -eq 1000
  cat /etc/alpine-release
  apk info -v chromium
  "$CHROMIUM_PATH" --version
'
docker compose -f docker-compose.prod.yml run --rm --no-deps -T --entrypoint node web - <<'NODE'
const { chromium } = require('playwright-core');
(async () => {
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROMIUM_PATH,
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1536, height: 1024 } });
    await page.setContent('<meta charset="utf-8"><p style="font-family:Noto Sans Thai">ทดสอบใบรับรอง</p>');
    const pdf = await page.pdf({
      landscape: true, width: '297mm', height: '210mm',
      printBackground: true, preferCSSPageSize: true,
    });
    if (pdf.subarray(0, 5).toString() !== '%PDF-') throw new Error('Invalid PDF');
    console.log('Chromium PDF smoke: OK');
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
NODE
```

If the smoke test fails, investigate Chromium compatibility and runtime dependencies. Verify a representative Thai certificate visually as well.

#### Production release procedure

Application startup never changes the schema. Back up the database and verify the backup first. Production has not previously run `prisma migrate deploy`; inspect the actual production schema and `_prisma_migrations` history and follow `docs/DATABASE.md` for baselining already-applied migration SQL. Mark a migration applied only after verifying its schema/data changes already exist. For a verified existing `0_init` baseline, use the release container with `npx --no-install prisma migrate resolve --schema prisma/schema.prisma --applied 0_init` before deploying pending migrations. Rehearse this reconciliation on a database copy before running the first production release. For a new empty database, no baseline is needed.

From the repository root, build the release image and ensure MySQL is healthy. Supply the release account's `DATABASE_URL` securely in the operator environment, using the Compose service hostname `db` and the LMS database. Pass it by environment variable name so credentials are absent from command history. The temporary web container uses the same image and Prisma migration files as the release, while its command replaces the ordinary web startup.

```sh
docker compose -f docker-compose.prod.yml build web
docker compose -f docker-compose.prod.yml up -d --wait db
docker compose -f docker-compose.prod.yml run --rm --no-deps -e DATABASE_URL web npx --no-install prisma migrate status --schema prisma/schema.prisma
docker compose -f docker-compose.prod.yml run --rm --no-deps -e DATABASE_URL web npx --no-install prisma migrate deploy --schema prisma/schema.prisma
docker compose -f docker-compose.prod.yml up -d --remove-orphans
docker compose -f docker-compose.prod.yml up -d --no-deps --force-recreate caddy
```

`migrate status` may return a nonzero exit code for pending migrations; inspect its result before continuing. If `migrate deploy` fails, stop the release and reconcile the failed migration before deploying the new web image. Clear the temporary release-account environment after use; check `/api/health` on the deployed application. Keep `prisma db push` and `migrate reset` out of production.

- `CRON_SECRET` is required for `/api/cron/enrollment-expiry-reminders`.
  - If missing, endpoint returns `503` and will not run.
- `ALLOW_AUTH_SEED=true` now requires both:
  - `AUTH_SEED_TOKEN` (send via `x-seed-token` header)
  - `AUTH_SEED_ADMIN_PASSWORD` (minimum 12 chars)
- `POST /api/auth/forgot-password` always returns a generic success payload to reduce account enumeration risk.

### Production startup and mail configuration

- With `NODE_ENV=production`, the entrypoint validates the signing configuration before starting the web process. Use a randomly generated `SESSION_SECRET` of at least 32 characters. The entrypoint and runtime also accept `NEXTAUTH_SECRET` as a fallback. The entrypoint and session signing reject repeated-character values and common placeholders.
- `PII_HASH_SALT` is optional and defaults to the configured session secret. If the deployment provides a separate salt, set it to a non-blank value and keep it stable to preserve existing audit hashes.
- Set the optional `NEWSLETTER_NOTIFY_TO` variable to an administrator mailbox to get an alert for new and reactivated newsletter subscriptions when mail is configured. Both Compose files pass it to the web service. An empty value disables alerts. Subscriptions still save, and the app logs a warning without subscriber details when mail is available.
- User import requires a configured HTTP(S) `APP_URL` or `NEXT_PUBLIC_APP_URL` when invitations are requested, mail is configured, and there are eligible rows. If mail is disabled, import continues and reports requested invitations as undelivered.

### Client address and rate limits (security review M1) — production requirement

- Production publishes only Caddy's HTTP and HTTPS ports. Keep `TRUSTED_PROXY_HOPS=1` and `TRUST_CF_CONNECTING_IP=false` in `docker-compose.prod.yml` to read the address Caddy provides.
- Without that setting (`TRUSTED_PROXY_HOPS` unset or `0`), the app trusts no forwarding header. Next.js route handlers cannot read the socket address (Next fills `X-Forwarded-For` with it only when the client sent none), so addresses are recorded as `untrusted:<value>`:
  - a client that does not forge the header keeps its own per-IP bucket; there is never one global bucket that one attacker could exhaust for everyone;
  - a client that forges it can evade per-IP limits, so the account-scoped limiters (`/api/auth/login`, `/api/auth/forgot-password`) then key by the account alone, and login has a per-account back-off (`src/lib/server/login-backoff.js`: 5 free failures, then 1 s doubling to 15 min, forgotten 30 min after the last failure, cleared by a successful sign-in; OWASP Authentication Cheat Sheet, "Account Lockout").
- Password login allows 30 failed attempts per network per minute and eight simultaneous password comparisons per web process. IPv6 login addresses share a bucket per /64. A request can wait up to 1.5 seconds for a comparison slot. The proxy caps login requests at 300 per network per 10 minutes. Network and capacity limits return `429 RATE_LIMITED` with `Retry-After`. Account back-off and account/IP limits return the generic `401 INVALID_CREDENTIALS` after one dummy comparison. Password reset clears the account back-off and its account/IP keys.
- Local e2e sends a random `X-Forwarded-For` per test, so `.env.local` sets `TRUSTED_PROXY_HOPS=1` as if a proxy were in front.
- Limiters are in memory per process. Running more than one instance needs a shared store.

### Before deploy: client IP behind Cloudflare

- Caddy trusts `CF-Connecting-IP` only from the Cloudflare networks listed in `deploy/Caddyfile`. It sets upstream `X-Forwarded-For` to the resolved address. For a direct request, Caddy uses the connection's peer address.
- Check the allowlist before deployment and periodically afterwards. Refresh both the IPv4 and IPv6 ranges from [Cloudflare's published IP ranges](https://www.cloudflare.com/ips/).
- The origin firewall can optionally restrict public HTTP and HTTPS ingress to Cloudflare's ranges. Confirm certificate validation and operational access before enforcing the restriction.
- After deployment, sign in from two networks. In an authorized environment, compare `login_events.ip_hash` with the SHA-256 hex digest of each known client address as recorded by the app. Confirm that each login matches its client address. Check the corresponding audit network references where available. A production warning about missing trusted forwarding configuration means the deployment settings need review.

### Sessions (P7-BUG-001 / security review M2)

- Logout ends **this sign-in** on the server: every session token carries a random `sid` (kept across `/api/auth/touch` renewals); logout stores it in `revoked_sessions` until the token could have expired, and every route and `touch` refuse it. Other devices stay signed in. A token minted before `sid` existed is ended by bumping `tokenVersion` (all devices). "Sign out everywhere" remains the `tokenVersion` bump (password change, role/status change).
- Absolute lifetime from sign-in (`at` claim; `touch` can never move it): `SESSION_ABSOLUTE_TIMEOUT_SECONDS` (default 12 h) and `SESSION_REMEMBER_ABSOLUTE_TIMEOUT_SECONDS` (default 30 days). OWASP Session Management Cheat Sheet: "Manual Session Expiration" (invalidate on the server; revoke every ID of the logical session together) and "Absolute Timeout".

### Uploaded images (security review H1)

- `POST /api/uploads/image` accepts PNG, JPEG and WebP only, by magic bytes; the stored extension comes from the detected type. `GET /api/uploads/image` serves only bytes that sniff as those types, with `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox` and the sniffed `Content-Type`; anything else gets the static fallback image.
- Files are still written to `public/uploads/courses` (the production volume), so they are also served statically at `/uploads/courses/<name>`. Planned move: write to `UPLOADS_DIR` (for example `/app/storage/uploads`) outside `public/`, add that path as a volume in compose and drop the `public/uploads` mount, then copy the existing files across (the GET route already reads `UPLOADS_DIR` first). The POST route currently uses `DEFAULT_UPLOAD_DIR`, so it must be updated to write to `UPLOADS_DIR` before removing the legacy mount. Coordinate the code change, volume migration, and any existing direct URLs in the same release.

### Progress write contention

Media beacons queue by learner and media course, and quiz attempt writes queue by enrollment. The queue is per process and holds waiters outside the database pool. A waiter that reaches the two-second deadline receives `409 PROGRESS_BUSY` and can retry with backoff. Database enrollment locks still protect data across processes. A multi-instance deployment would need a shared lock acquired before opening a transaction to enforce a single writer across instances.

Set `DB_POOL_SIZE` to configure MySQL connections per web process. The application defaults to 10, clamps integers to 5–50, and uses 10 for invalid values. Production Compose defaults to 20. MySQL's default `max_connections` of 151 is sufficient for one web process at these settings. Budget connections across all web processes and other clients when scaling.

Question-bank starts, autosaves, submits and timeout finalizations share the same write slots as legacy submissions (`POST /api/quizzes`). Each process provides `floor(DB_POOL_SIZE / 2)` slots based on the effective pool size. The default pool admits five write transactions. A separate limit for attempt lookups leaves room for authentication and bystander reads. Requests can wait up to eight seconds for a slot before receiving `409 PROGRESS_BUSY`. Quiz transactions have a 10-second timeout and wait up to two seconds to start. An attempt and its question snapshots commit before the start response. Bank question usage is computed exactly from attempt snapshot rows at read time.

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
