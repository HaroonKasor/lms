# Security Review: Phase 7 (code-level)

- **Scope:** `next-lms` on `feature/foundation`, working tree on 2026-11-14 (about 195 changed files, uncommitted, plus the untracked additions). I covered authentication and sessions, the proxy, authorisation and IDOR, file handling, injection, business logic, configuration, dependencies and outbound calls.
- **Method:** a code read against OWASP Top 10 (2021) and ASVS 4.0, with live probes against `http://localhost:3000`. The probes used demo logins (read-only) and throwaway `qa-sec-*` accounts.
- **Reviewer:** an independent security reviewer who did not write this code. Earlier QA conclusions were not used as input.
- **Overall risk: HIGH.** There are three High findings. Two give a lower-privileged user (an instructor) control over other people's content or browsers. The third is an account-takeover path.

| Severity | Count |
|---|---|
| Critical | 0 |
| High | 3 |
| Medium | 6 |
| Low | 12 |
| Info | 6 |

"Confirmed live" means I reproduced the behaviour against the dev server. "Code-only" means I read it in the code but did not exploit it, either because exploiting it would be destructive or because it needs an external service.

---

## HIGH

### H1. Stored XSS: an instructor can upload an SVG that is served same-origin as `image/svg+xml`
- **Category:** A03 Injection (XSS), A05 Misconfiguration. ASVS 12.1.1, 12.5.2, 14.4.3.
- **Location:**
  - `src/app/api/uploads/image/route.js:133-148`: the upload trusts the client multipart `file.type` and keeps the client file extension (`safeExt` is any extension of 10 characters or fewer). It has no magic-byte check.
  - `src/app/api/uploads/image/route.js:49-57, 99-105`: `GET` maps `.svg` to `image/svg+xml`. It sends no `Content-Disposition` and no sandbox CSP.
  - Files are written under `public/uploads/courses/`, so they are also served statically at `/uploads/courses/<name>`.
- **Status:** **Confirmed live.**
  - As `demo-instructor`, I uploaded a benign SVG, sending `type=image/png` with filename `qa-sec-probe.svg`. The response was `{"fileName":"1794653293582-3b0d98fb-…-846bf4a14e63.svg"}`.
  - `GET /api/uploads/image?file=<that>` as `demo-learner` returned `200`, `content-type: image/svg+xml`, CSP `base-uri 'self'; frame-ancestors 'self'; object-src 'none'`. The CSP has no `script-src`.
  - `GET /uploads/courses/<that>` with no cookie returned `200 image/svg+xml`. This is in dev; in production the compose file mounts this folder under `public/`.
- **Exploitability:** remote. Any instructor (or admin) can do it. The victim only has to open a link. The SVG runs script on the LMS origin.
- **Blast radius:** script runs in the victim's session. For an admin victim, that means full admin API access: create admins, export PII and reports, reset passwords. So this is a privilege escalation from instructor to admin. Learners can be targeted with an unauthenticated link.
- **Fix:** take the pattern `/api/me/avatar` already uses. Accept only PNG, JPEG and WebP. Derive the extension from the sniffed magic bytes, never from the client name or type. Never serve SVG. Serve with `Content-Disposition: inline; filename=…`, `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'; sandbox`. Move storage out of `public/`.
```js
// BAD
if (!ALLOWED_MIME_TYPES.has(file.type)) …;            // client-controlled
const ext = path.extname(file.name || '').toLowerCase(); // client-controlled
// GOOD
const EXT = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp' };
const bytes = Buffer.from(await file.arrayBuffer());
const sniffed = sniffImageType(bytes);                  // from cover-url.js
if (!sniffed || !EXT[sniffed]) return codedError(400, 'IMAGE_CONTENT', '…');
const fileName = `${Date.now()}-${crypto.randomUUID()}${EXT[sniffed]}`;
// GET: only .png/.jpg/.webp; headers: { 'Content-Type': sniffed, 'X-Content-Type-Options': 'nosniff',
//   'Content-Security-Policy': "default-src 'none'; sandbox" }
```
- **Cleanup:** delete the probe file `public/uploads/courses/1794653293582-3b0d98fb-b1da-401f-9c8e-846bf4a14e63.svg`. It is benign: an empty SVG containing a comment.

### H2. Legacy `/api/courses` and `/api/courses/sections` skip instructor ownership (IDOR, read and write any course)
- **Category:** A01 Broken Access Control. ASVS 4.2.1, 4.1.3.
- **Location:**
  - `src/app/api/courses/route.js:339-348`: `GET` lists every course in the org to instructors.
  - `src/app/api/courses/route.js:582-660`: `PUT` has no owner check before `prisma.course.update`. It can change the title, `publishStatus`, `visibility`, `hasCertificate`, `certificateMode` and the description.
  - `src/app/api/courses/route.js:777-800`: `DELETE` deletes any course that has no sections.
  - `src/app/api/courses/sections/route.js:60-86` (GET), `91-130` (POST), `180-300` (PUT) and `306-345` (DELETE): each calls only `requireSession({ requireAdmin: true, allowInstructor: true })`. None compares `course.createdById` with `session.uid`.
- **Status:**
  - **Read: confirmed live.**
    - `demo-instructor` → `GET /api/admin/courses/320` returns `403`. Course 320 is "QA-R3 admin-owned draft", `createdById` 36.
    - The same user → `GET /api/courses/sections?courseId=320` returns `200` with the section list.
    - `GET /api/courses` as the instructor returns 67 courses. The scoped `/api/admin/courses` returns 11 (the instructor's own).
  - **Write: code-only.** The write handlers are guarded by exactly the same call. My non-destructive write probe (a PUT with a non-existent category) was refused by the reviewer tool's safety policy, so it was not run.
- **Exploitability:** remote, as any instructor.
- **Blast radius:** an instructor can:
  - rename, unpublish or hide any other instructor's or admin's course;
  - turn certificates on or off;
  - add, rename, deactivate or delete sections in any course;
  - delete courses that have no sections;
  - see other people's draft courses.
- **Fix:** retire these legacy writes. No UI caller remains: `grep` finds no use of `/api/courses/sections`, and `/api/courses` writes were replaced by `/api/admin/courses`. If they must stay, apply `managedCourse()` (`src/lib/course-authoring/route-utils.js:22`) in every handler.
```js
// GOOD (sections PUT/DELETE; same idea for POST via body.courseId and for /api/courses PUT/DELETE)
const section = await prisma.section.findUnique({ where: { id }, select: { courseId: true } });
if (!section) return notFound();
await managedCourse(section.courseId, organizationId, session); // throws COURSE_FORBIDDEN for non-owners
```
  Also scope the instructor `GET /api/courses` with `where.createdById = session.uid`, or remove that path. Add a regression test for each verb that uses an instructor against an admin-owned course.

### H3. Google sign-in takes over a pre-registered, unverified password account (pre-account takeover)
- **Category:** A07 Identification and Authentication Failures. ASVS 2.5 and 3.7 (account linking). The class is known as "pre-hijacking", from Sudhodanan and Paverd (2022).
- **Location:** `src/app/api/auth/google/callback/route.js:272-291`.
  - The account is looked up by `email` only, with no status or verification check.
  - It sets `emailVerified: true` on the existing row, and keeps its `passwordHash`.
  - Login requires `emailVerified` (`src/app/api/auth/login/route.js:107`).
- **Status:**
  - **Precondition confirmed live.** `POST /api/auth/register` for `qa-sec-hosthdr@example.test` created an active, unverified account with a password I chose. Logging in with that password returns `403 EMAIL_NOT_VERIFIED`.
  - **The Google step is code-only.** It needs Google.
- **Exploit:**
  1. The attacker registers `victim@gmail.com` with password `<QA_PASSWORD>`. They cannot verify the address, so nothing happens yet.
  2. Later the victim clicks "Sign in with Google". The callback finds the existing row, marks it verified and logs the victim in. The victim then uses this account for their courses and certificates.
  3. `P` now passes `login/route.js:107`, so the attacker logs in at any time. The victim is never asked to set a password, and has no reason to change one.
- **Blast radius:** full takeover of any learner who signs up with Google after someone squatted their email. That gives access to profile PII, results and certificates.
- **Fix:** when Google proves ownership of an address that belongs to an **unverified** password account, treat the earlier password as untrusted.
```js
// GOOD (inside the transaction, existing account branch)
if (!existing.emailVerified) {
  await tx.user.update({ where: { id: existing.id }, data: {
    emailVerified: true,
    passwordHash: await hashPassword(crypto.randomBytes(32).toString('base64url')), // discard squatter's password
    passwordSetAt: null,
    tokenVersion: { increment: 1 },                                              // kill squatter sessions
  } });
} else {
  await tx.user.update({ where: { id: existing.id }, data: { lastLoginAt: new Date() } });
}
// and refuse non-active accounts:
if (existing.status !== 'active' || existing.deletedAt) return redirectLogin('google_account_closed');
```
  Also look up by the Google `sub` identity first, and link by email only when no identity exists yet.

---

## MEDIUM

### M1. Per-IP rate limits and audit IPs come from a client-supplied `X-Forwarded-For` when the app is reached directly
- **Category:** A07 / A04. ASVS 2.2.1 (anti-automation), 7.1.4.
- **Location:**
  - `src/lib/request-ip.js:12-20`: the right-most XFF entry is trusted with `TRUSTED_PROXY_HOPS=1` by default, and `x-real-ip` is the fallback.
  - `../docker-compose.yml`: `web` publishes `${APP_PORT:-8080}:3000` with no reverse proxy in front.
  - Every limiter is keyed by IP:
    - `login/route.js:66-73` (IP and username);
    - `proxy.js:363-376`;
    - forgot-password;
    - resend-verification;
    - contact;
    - newsletter;
    - course-finder (AI);
    - certificate verify.
- **Status:** **Confirmed live.**
  - I sent 12 failed logins for `qa-sec-mcp`, each with a different `X-Forwarded-For`. All 12 returned `401`; none returned `429`.
  - With a fixed value, the 11th attempt returns `429`.
  - While the real-IP key was locked (`429`, `retry-after: 596`), a login with a spoofed XFF **succeeded**.
  - The login-history `networkRef` changed with the spoofed header, so audit IPs can be forged.
- **Blast radius:** unlimited online password guessing per account. There is no per-account lockout. It also allows mail bombing through resend-verification, forgot-password and contact, burning the AI quota through course-finder, and forging login-history IPs.
- **Fix:**
  - Expose only the reverse proxy, or bind `web` to `127.0.0.1`, and document which header the proxy sets.
  - Add a per-account limiter that does not depend on IP, with exponential back-off.
  - Rate limiting is in-memory per process, so use a shared store if more than one instance runs.
```js
// GOOD: account-level limiter in addition to the IP one
const acct = takeRateLimitToken({ key: `login-acct:${normalizedUsername}`, windowMs: 15 * 60_000, maxAttempts: 20 });
if (!acct.allowed) return codedError(429, 'RATE_LIMITED', '…', null, { 'Retry-After': String(acct.retryAfterSeconds) });
```

### M2. Logout does not revoke the session, and sessions have no absolute lifetime
- **Category:** A07. ASVS 3.3.1 (logout invalidates the session) and 3.3.2 (absolute or re-authentication timeout).
- **Location:**
  - `src/app/api/auth/logout/route.js:53-60`: only clears the cookie and sets a marker cookie. `tokenVersion` is not bumped.
  - `src/app/api/auth/touch/route.js:58-99`: issues a fresh `iat` and `exp` on every touch.
  - `src/lib/session.js:145-164`: there is no original-login (`auth_time`) claim.
- **Status:** **Confirmed live.** I copied the `qa-sec-mcp` cookie, then called `POST /api/auth/logout` (`200`). `POST /api/auth/touch` with the copied cookie still returned `200` and minted a new token.
- **Blast radius:** a stolen cookie (from a shared PC, XSS such as H1, or a proxy log) stays valid after the victim logs out. It can be kept alive forever by calling `touch` every 90 minutes. Only a password change or "sign out everywhere" ends it.
- **Fix:** keep a server-side session id (`sid`) per login, deleted on logout. The simpler alternative is to bump `tokenVersion` on logout, which logs out all devices. Also add `auth_time` and refuse refresh beyond a cap, for example 30 days for remember-me and 12 hours otherwise.
```js
// GOOD (touch)
if (now - Number(payload.at || payload.iat) > (payload.rm ? 30 : 0.5) * 86400) return unauthorized();
const refreshed = await createSessionToken({ ...claims, at: payload.at || payload.iat }, { ttlSeconds });
```

### M3. The answer to a matching question can be read from option ids
- **Category:** A04 Insecure Design. ASVS 11.1 (business logic), with exam answer secrecy as the goal.
- **Location:**
  - `src/lib/question-bank/engine.js:215-219`: the learner view keeps the original `left[].id` and `right[].id`.
  - `src/components/admin/question-bank/model.js:35-36, 170`: the editor pairs `lN` with `rN`.
  - `src/lib/question-bank/csv.js:57-60`: CSV import assigns `l{n}` and `r{n}` in pair order.
  - `scripts/seed-question-bank.mjs:14-16`: the seed does the same.
- **Status:** **Data confirmed live.** Question 29 in bank 1 has options `l1…l3` and `r1…r4` with answer key `{"l1":"r1","l2":"r2","l3":"r3"}`. Distractors take the next `r` numbers. The learner view returns these ids unchanged (code). Shuffling the right-hand side only reorders the list.
- **Blast radius:** every matching question can be answered by reading the ids (`l2` → `r2`). That affects quiz scores, course completion and auto certificates.
- **Fix:** in `snapshotQuestion`, replace option ids with per-attempt random tokens and keep the mapping server-side in the snapshot. Grade on the stored mapping.
```js
// GOOD (snapshotQuestion, matching)
const alias = new Map(options.right.map((r) => [r.id, crypto.randomBytes(6).toString('base64url')]));
const right = shuffle(options.right, rng).map((r) => ({ id: alias.get(r.id), text: r.text }));
const pairs = Object.fromEntries(Object.entries(question.answerKey.pairs).map(([l, r]) => [l, alias.get(r)]));
return { ...snapshot, options: { left, right }, answerKey: { pairs } };
```
  Apply the same to left ids and to single and multiple choice options, which use letters `a…h` today.

### M4. CSV formula injection in the cookie-consent export, from unauthenticated input
- **Category:** A03 Injection (CSV or formula injection).
- **Location:**
  - `src/app/api/admin/cookie-consent-logs/route.js:6-8`: `toCsvValue` only quotes the value. It has no formula guard.
  - `src/lib/server/cookie-consent.js:21-28`: `consentId`, `policyVersion` and `source` are client strings.
  - `src/app/api/cookie-consent/route.js:14-33`: public, unauthenticated and not rate-limited.
- **Status:** **Confirmed live.**
  - Request: `POST /api/cookie-consent {"consentId":"qa-sec-probe","source":"=1+1","policyVersion":"@SUM(1+1)"}`.
  - The admin CSV then contains `…,"@SUM(1+1)","=1+1"` with no `'` prefix.
- **Blast radius:** an attacker plants formulas that run when an admin opens the export in Excel or Sheets: data exfiltration through `HYPERLINK` or `WEBSERVICE`, or DDE on old Excel. The unauthenticated endpoint with no limit also lets anyone grow the table without bound.
- **Fix:** reuse `escapeCsvCell` from `src/lib/user-import/csv.js`. Add an IP-and-cookie rate limit to `POST /api/cookie-consent`. Allow-list `source` (`banner`, `settings`) and accept `policyVersion` only from the server.
```js
// GOOD
import { toCsv } from '@/lib/user-import/csv';
return new NextResponse(toCsv([header, ...items.map(rowCells)]), { headers: { 'Content-Type': 'text/csv; charset=utf-8', … } });
```
- **Cleanup:** one `cookie_consent_logs` row with `consent_id = 'qa-sec-probe'`.

### M5. Passing a quiz alone completes the course and issues the certificate, and quiz start skips the learning-window and pending checks
- **Category:** A04. ASVS 11.1.1 and 11.1.2 (steps in order, nothing skipped).
- **Location:**
  - `src/lib/question-bank/attempts.js:13, 66-73`: `loadEnrollment` accepts `enrolled|in_progress|completed`. It does not apply the media rule `evaluateMediaEnrollment`, so it does not check the learning window or a legacy `enrolled` row that still awaits approval.
  - `src/lib/server/quiz-completion.js:40-43, 62-63`: a pass sets the enrolment `completed` and auto-issues the certificate whether or not any section was studied.
- **Status:** code-only. Reproducing it needs a qa-sec enrolment in a course with a quiz, and that course data is protected.
- **Exploit:** a learner enrols and goes straight to the quiz. Combined with M3, or with `reviewMode: 'answers'` plus unlimited attempts, they can earn a certificate without studying. A learner whose round has ended can still start and pass the exam.
- **Fix:** in `startAttempt` (and `submitAttempt`), reuse `findSectionEnrollment` or `evaluateMediaEnrollment` so access matches the player rule. If the spec intends "content first", require the non-quiz sections to be complete before a certificate-bearing quiz can start. That is a product decision, so confirm it with the owner.
```js
// GOOD
const access = await findSectionEnrollment({ userId: session.uid, courseId: quiz.courseId });
if (!access.allowed) throw qbError(access.reason, ACCESS_MESSAGES[access.reason], null, 403);
```

### M6. The deployment config has insecure defaults
- **Category:** A05 Security Misconfiguration. ASVS 14.1.x and 14.2.x.
- **Location:**
  - `../docker-compose.yml`:
    - `MYSQL_ROOT_PASSWORD` defaults to `root`;
    - the database is published on `${MYSQL_PORT:-3307}:3306` on every interface;
    - the app connects as `root` (`DATABASE_URL: mysql://root:…`);
    - `PASSWORD_RESET_BASE_URL` defaults to empty (see L2);
    - `SESSION_COOKIE_SECURE` defaults to `false` (overridden in production by `session.js:88-99`, so it is fine there).
  - `Dockerfile`:
    - it runs as root (no `USER`);
    - `COPY . .` also copies `private/` (certificate PDFs with learner names), `storage/`, `.local-media/` and `qa-import-live.csv`, because `.dockerignore` excludes only `.env*`, `public/uploads` and `public/content`;
    - `CMD` runs `prisma db push` on start whenever the generated client is absent.
- **Status:** code-only.
- **Fix:**
  - Require `MYSQL_ROOT_PASSWORD` (`${MYSQL_ROOT_PASSWORD:?}`) and create a least-privilege app user.
  - Drop the database `ports:` mapping, or bind it to `127.0.0.1:`.
  - Add `USER node` to the Dockerfile.
  - Add `private`, `storage`, `.local-media` and `*.csv` to `.dockerignore`.
  - Use `prisma migrate deploy`, never `db push`, in production.

---

## LOW

### L1. Paths ending in a static extension skip the proxy, and with it the forced password change (`mcp`)
- **Category:** A01 / A05.
- **Location:** `src/proxy.js:449-452`. The matcher excludes `.png .jpg .css .js .map .txt .xml …` from every path, including `/api/*`. The `mcp` gate (`proxy.js:344-349`) exists only in the proxy. `requireSession` (`src/lib/server/auth.js:54-76`) does not check `mcp`.
- **Status:** **Confirmed live.**
  - The flagged user `qa-sec-mcp` gets `GET /api/me/profile` → `403 MUST_CHANGE_PASSWORD`, but `GET /api/quizzes/attempts/1.js` → `400 INVALID_ID`. The handler ran, so the proxy was skipped.
  - `demo-instructor` gets `/admin-dashboard/group/1` → `307`, but `/admin-dashboard/group/1.png` → `200`.
  - The page's own `requireAdminPage` still showed ForbiddenPage, so defence in depth held.
- **Impact:** low today, because every handler re-checks authorisation. But the forced-change policy can be bypassed on any dynamic route whose id parser is lenient, and any future proxy-only rule inherits the same hole.
- **Fix:** add `if (pathname.startsWith('/api/')) run` handling (that is, never exclude `/api/`) to the matcher, and enforce `mcp` in `requireSession` as well.
```js
// GOOD
matcher: ['/api/:path*', '/((?!api/|_next/static|_next/image|favicon.ico|.*\.(?:png|jpe?g|gif|webp|avif|svg|ico|css|js|mjs|map|woff2?|ttf|eot|txt|xml|webmanifest)$).*)'],
// auth.js buildSessionFromToken: if (payload.mcp === 1 && !options.allowMustChange) return { mustChangePassword: true } → 403
```

### L2. The password-reset link prefers the request origin over the configured app URL (Host-header poisoning risk)
- **Category:** A05 / A07.
- **Location:**
  - `src/app/api/auth/forgot-password/route.js:18-37`: `origin = request.nextUrl.origin || NEXT_PUBLIC_APP_URL`, so the request origin wins unless `PASSWORD_RESET_BASE_URL` is set.
  - Compose defaults `PASSWORD_RESET_BASE_URL` to empty.
  - The admin invitation also uses `new URL(request.url).origin` (`src/app/api/users/route.js`, POST).
- **Status:** **not reproduced locally.** With `Host: attacker.example` or `X-Forwarded-Host`, Mailpit still showed `http://localhost:3000`, so locally either the env var is set or Next pins the origin. It is code-only for production.
- **Impact:** if a deployment forwards the client Host, the reset token is mailed inside a link to the attacker's host, which leads to account takeover.
- **Fix:** build the link from the configured `APP_URL` only, as email verification already does (`src/lib/server/email-verification.js:68-75`). Refuse to send the email when it is unset.

### L3. Security headers are weak
- **Category:** A05. ASVS 14.4.3, 14.4.5.
- **Location:** `next.config.ts:54-63`. The global CSP has no `default-src` or `script-src`, so it gives no XSS mitigation and H1 executes. There is no `Strict-Transport-Security`. `X-Powered-By: Next.js` is sent because `poweredByHeader` is not disabled. The `/launch` rule uses `frame-ancestors *` and `'unsafe-eval'`; the later default rule overrides it today, but it is a trap.
- **Status:** confirmed live (response headers).
- **Fix:** add a nonce-based `script-src 'self' 'nonce-…'`, `default-src 'self'`, `img-src 'self' data: https:`, `connect-src 'self'` and `form-action 'self'`. Add `Strict-Transport-Security: max-age=31536000; includeSubDomains` in production and `poweredByHeader: false`.

### L4. Dependencies: `sanitize-html` 2.17.0 (moderate) and `deepmerge` (low)
- **Category:** A06.
- **Status:** `npm audit --omit=dev` reports 1 moderate and 1 low; 0 high or critical.
- **Detail:** the advisories are GHSA-vccv-cmxp-4j9h, GHSA-g8qq-57p8-ggw5, GHSA-jxwj-j7wr-gfrw, GHSA-x3q4-9hxx-gx8m and GHSA-cv27-6wvh-8x7j. The current allow-lists (`course-authoring/rules.js:19-40`, and `books/markdown-text.js` with an empty list) do not allow the affected tags or attributes (`textarea`, `noscript`, `svg`, `meta`, `poster`, `data`), so I found none reachable.
- **Fix:** update to `sanitize-html@2.18.2`. No major version change is needed.

### L5. `safeHref` accepts `/\host`, an off-site link in rendered Markdown
- **Location:** `src/components/ui/RichText.jsx:24-31`. A path that starts with `/` but not `//` passes, and browsers treat `/\evil.example` as `//evil.example`. The authors are admins and instructors (help articles, course descriptions).
- **Fix:** reuse `safeNextPath` from `src/components/course-detail/safeNext.js`, which already rejects backslashes.

### L6. The report CSV checks for a formula on the raw value but writes the trimmed value
- **Location:** `src/lib/reports/core.js:96`.
- **Detail:** `rawValue` `" =HYPERLINK(…)"` is not prefixed, then `text()` trims it to `=HYPERLINK(…)`. The current user inputs are trimmed when saved, so this is code-only. Run the test on `valueText`, or use `escapeCsvCell`.

### L7. Instructors can stream any MP4, not just their own
- **Location:** `src/lib/media/access.js:91`. `isPrivileged(session)` returns true for any instructor, while the admin media APIs are own-only (`canManageOwned`).
- **Fix:** for instructors, require `canManageOwned` or an instructor link to a course bound to that media course.

### L8. Anti-cheat: each section runs its own clock, so a script can earn credit on every section at once
- **Location:** `src/lib/learning/section-progress.js:62-80, 147-179`. Credit is `min(watchedDelta, elapsed since this section's last beacon)` per (enrolment, section). The same applies to media items and packages.
- **Detail:** a script can open every section, send one beacon to start each clock, wait, then send one beacon per section with `watchedDelta=elapsed`. The whole course completes in the wall time of its longest section, with about two requests per section and no visible tab. The book `lastPage` is client-set (`books/[id]/progress`).
- **Fix:** credit at most the wall-clock time since the last beacon on any section of that enrolment, using a per-enrolment `last_beacon_at`. Optionally require a server-issued per-page nonce.

### L9. Google OAuth hygiene
- **Location:** `src/app/api/auth/google/start/route.js:47-63` and the callback.
- **Detail:**
  - There is no PKCE (`code_challenge`). The state nonce is bound to an HttpOnly signed cookie, which is fine.
  - The nonce falls back to `Math.random`.
  - A closed or deleted account found by email still gets `emailVerified=true` and a cookie. It is then rejected by `buildSessionFromToken`.
  - The error branch logs the full `err`.
- **Fix:** add PKCE (S256), always use `crypto.randomUUID`, and refuse non-active accounts before any update (see H3).

### L10. Logout over `GET`, and a race in reset-token consumption
- **Location:**
  - `src/app/api/auth/logout/route.js:67-69`: `GET` logs out. With SameSite=Lax, a cross-site `<img>` or top-level link can force a logout.
  - `src/lib/server/password-reset.js:208-232`: a `SELECT` is followed by an `UPDATE … WHERE id=` with no `used_at IS NULL`, so two parallel resets can both consume one token. Both are the token holder, so the impact is low.
- **Fix:** make logout `POST` only. Use `UPDATE … SET used_at=NOW() WHERE token_hash=? AND used_at IS NULL AND expires_at>NOW()` and check `affectedRows===1`, as `email-verification.js` already does.

### L11. Local PII and binaries are not git-ignored
- **Detail:** `private/` (61 certificate-template images; the certificate PDF cache with learner names is written here too), `.local-media/` and `qa-import-live.csv` are untracked but **not** ignored. The `.gitignore` covers `storage/` and `public/uploads/` only. A future `git add .` would commit them.
- **Fix:** add `next-lms/private/`, `next-lms/.local-media/` and `next-lms/*.csv` (or `qa-*.csv`) to `.gitignore`.

### L12. Account enumeration through login timing
- **Location:** `src/app/api/auth/login/route.js:83-100`. For a username that does not exist, there is no bcrypt comparison (one or two DB lookups only), so it is measurably faster than for an existing user with a wrong password. Register and forgot-password were hardened for this already; login was not.
- **Fix:** when there is no user, compare against a fixed dummy bcrypt hash.

---

## INFO
- **I1:** one `SESSION_SECRET` signs the session cookie, the OAuth state and QR-enrol tokens, and session tokens have no `typ` claim. I found no confusion I could exploit: state and QR tokens have no `uid`, and session tokens have no `kind`. Add `typ: 'session'` and check it in `buildSessionFromToken`.
- **I2:** public `GET /api/health` returns `mail.configured`, `appUrl` and `uptimeSeconds`. Consider trimming it to `{status}` for anonymous callers.
- **I3:** the certificate PDF HTML puts template field *names* into `class="field ${name}"` unescaped (`src/lib/certificates/pdf-renderer.js`, `mapFields`). Only admins write templates, and page requests are blocked apart from `data:`. Escape it anyway.
- **I4:** `/content/[...slug]` (TinCan) serves any package to any logged-in user with no enrolment check. The feature is parked, and the proxy and handler both gate it.
- **I5:** RBAC: `assertMainAdmin` treats every built-in admin as the "main admin", as the spec intends. The group-permission and membership guards look correct, and they are shadow-only.
- **I6:** these held up:
  - all raw SQL is tagged `$queryRaw`/`$executeRaw` or `Prisma.sql`, with no `*Unsafe` or `Prisma.raw`;
  - `likeLiteral` escaping;
  - the Markdown sanitiser, plus a React renderer that never uses `dangerouslySetInnerHTML`;
  - JSON-LD serialisation;
  - the Range parser (`media/range.js`) and its book and media use;
  - MP4, PDF, cover and avatar magic-byte checks and streaming size limits;
  - user-import CSV formula escaping;
  - the `next`, `postAuthNext` and `safeRedirect` validators;
  - `tokenVersion` revocation on password change, role or status change and group lowering;
  - cron secret checks;
  - outbound AI and mail endpoints are environment-defined, with no user-controlled URL (no SSRF); YouTube transcripts use the video id only;
  - zip extraction checks paths and sizes.

---

## What I verified live (evidence)
| # | Request | Result |
|---|---|---|
| H1 | instructor `POST /api/uploads/image` (svg named `.svg`, `type=image/png`) → learner `GET /api/uploads/image?file=…svg`; anonymous `GET /uploads/courses/…svg` | `200 image/svg+xml`, CSP with no `script-src`; `200 image/svg+xml` |
| H2 | instructor `GET /api/admin/courses/320` vs `GET /api/courses/sections?courseId=320`; `GET /api/courses` | `403` vs `200` + sections; 67 courses vs 11 own |
| H3 | `POST /api/auth/register` (qa-sec-hosthdr) → login | `200` accepted; `403 EMAIL_NOT_VERIFIED` (unverified account with a squatter password exists) |
| M1 | 12× login with rotating XFF; fixed XFF; spoofed-XFF valid login while the real-IP key was locked | 12×`401`; `429` from the 11th; `200`, new `networkRef` |
| M2 | copy cookie → logout → `POST /api/auth/touch` with the copied cookie | `200`, new token minted |
| M3 | admin `GET /api/admin/question-bank/questions/29` | ids `l1..l3`/`r1..r4`, key `l1→r1, l2→r2, l3→r3` |
| M4 | anonymous `POST /api/cookie-consent` → admin CSV export | `"@SUM(1+1)","=1+1"` unescaped |
| L1 | mcp user `/api/me/profile` vs `/api/quizzes/attempts/1.js`; instructor `/admin-dashboard/group/1` vs `/1.png` | `403 MUST_CHANGE_PASSWORD` vs handler `400`; `307` vs `200` (ForbiddenPage) |
| L2 | forgot-password with `Host:` / `X-Forwarded-Host: attacker.example` | not reproduced (link stayed `http://localhost:3000`) |
| L3 | response headers on `/` | no `script-src`, no HSTS, `X-Powered-By: Next.js` |
| L4 | `npm audit --omit=dev` | 1 moderate (sanitize-html), 1 low (deepmerge), 0 high or critical |

**Not run:** any write against non-qa data. The instructor PUT and DELETE probes for H2 were blocked by the reviewer tool's safety policy, so H2's write path is code-confirmed only.

## Test data to clean up
- Users: `qa-sec-hosthdr` (unverified, registered) and `qa-sec-mcp` (id 926, learner, `mustChangePassword`). They have login events, password-reset token rows and Mailpit messages.
- `cookie_consent_logs` row with `consent_id='qa-sec-probe'`.
- File: `public/uploads/courses/1794653293582-3b0d98fb-b1da-401f-9c8e-846bf4a14e63.svg`.

## Suggested fix order
1. H1: SVG upload.
2. H2: remove or scope the legacy course and section writes.
3. H3: Google linking.
4. M1: bind ports and add a per-account limiter.
5. M2: revoke sessions on logout and add an absolute lifetime.
6. M3 and M5: exam integrity.
7. M4: CSV escaping.
8. M6: deployment config.
9. The Low items.

After the fixes, the same QA agent should re-test H1, H2 and H3 with the requests above and add regression tests: an instructor against an admin-owned course for each verb, an SVG upload, and an unverified account linked through Google.

## Security checklist
- [ ] No hardcoded secrets. None found in `src/`, `scripts/` or `docs/` by the key-pattern scan. `.env.local` was not opened.
- [ ] All inputs validated: fails H1 (upload type) and M4 (consent strings).
- [x] Injection prevention: SQL OK. XSS fails through H1. CSV fails M4 and L6.
- [ ] Authentication and authorisation: fails H2, H3, M1, M2 and L1.
- [x] Dependencies audited: 0 high or critical; update sanitize-html (L4).
