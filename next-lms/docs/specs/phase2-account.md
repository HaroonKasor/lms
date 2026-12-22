# Phase 2 account and certificate API

All endpoints use `{ "error": { "code", "message", "field?" } }`. JSON
bodies must be objects; unknown fields are rejected for account mutations.
Limits are per authenticated user unless noted otherwise.

## Account

| Method/path | Access, input and rate | Success response | Errors |
|---|---|---|---|
| `GET /api/me/profile` | session | `{ "profile": {"displayName":"สมชาย ใจดี","firstName":"สมชาย","lastName":"ใจดี","email":"me@example.test","phone":null,"avatarUrl":null,"organization":null,"position":null,"notificationPrefs":{},"authMethods":{"password":true,"google":false},"emailVerified":true,"createdAt":null} }` | `401 UNAUTHORIZED` |
| `PATCH /api/me/profile` | session; `firstName`, `lastName` 0–100, `phone` 0–20, `organization`/`position` 0–120; Thai is accepted; email is deliberately not editable here; 20/min | same profile | `400 INVALID_JSON`, `INVALID_PROFILE` (field); `401`; `429 RATE_LIMITED` |
| `POST /api/me/password` | session; `{currentPassword,newPassword}`; password policy is registration policy; 5/10 min | `{ "ok": true }` and replaces the current session cookie with the new token version | `400 WRONG_PASSWORD` (`currentPassword`), `INVALID_PASSWORD`, `NO_PASSWORD_SET`; `401`; `429` |
| `POST /api/me/sign-out-everywhere` | session; no body; 10/min | `{ "ok": true }`, clears this cookie too | `401`; `429` |
| `GET /api/me/notification-prefs` | session | `{ "prefs": {"courseReminders":true,"certificateIssued":true,"newCourseAnnouncements":true} }` | `401` |
| `PUT /api/me/notification-prefs` | session; those three booleans only; 20/min | same shape | `400 INVALID_PREFS`; `401`; `429` |
| `POST /api/me/data-export` | session; no body; 3/hour | JSON attachment `goskillup-data-<id>.json` containing own profile, enrollments/progress, quiz attempts without answer keys, certificates, notes, reviews, questionnaire responses and preferences; never hashes/tokens or other users | `401`; `429`; `500 INTERNAL_ERROR` |
| `POST /api/me/close-account` | session; password accounts send `{password}`; Google-only sends `{confirmText:"ปิดบัญชี"}`; 5/hour | `{ "ok": true }`, clears cookie | `400 WRONG_PASSWORD`/`INVALID_CONFIRMATION`; `401`; `429` |

Changing a password refreshes only the caller's cookie with the incremented
`tokenVersion`. Sign-out-everywhere and close-account increment it and clear
the caller cookie. Close-account stores `status: 'closed'` (QA round 4 R4-2;
it stored `suspended` before), the same status an admin close uses, so the
admin `PUT /api/users` guard refuses to change it (`409
CLOSED_REOPEN_REQUIRES_ROUTE`) and only `POST /api/admin/users/:id/reopen`
(audited) reopens it. Tokens without `tv` are version zero for deploy
compatibility. Closed, trashed and purged accounts cannot sign in; closed login
returns `ACCOUNT_CLOSED` where the credential may be identified.

## Admin account lifecycle

All routes below require ADMIN and are audit logged.

### Forced password change and certificate templates

Successful password and Google logins record a hashed-IP login event. The admin login history (`GET /api/admin/users/:id/logins`) shows `networkRef`, a keyed (`hashPiiValue`) 10-character reference of that hash: the same network gives the same value, but it cannot be reversed to the IP (QA round 4; the raw prefix was an unsalted SHA-256). A session claim `mcp` represents `mustChangePassword`; the proxy permits only `/profile/change-password`, `POST /api/me/password`, and logout. Other APIs return `403 MUST_CHANGE_PASSWORD`; other pages redirect. A successful password change clears the database flag and reissues a token without `mcp`.

Certificate templates add nullable `headingText`, boolean `showHours` and `numberFormat`. `numberFormat` must contain `{number}` and may additionally use `{year}`; no other brace tokens are accepted. Rendering applies all three. `GET /api/admin/certificate-templates/:id/images/:slot` serves only the authenticated creating staff member's stored background/signature image, with `Cache-Control: private, no-store` and `X-Content-Type-Options: nosniff`.

| Method/path | Input/limit | Response | Errors |
|---|---|---|---|
| `POST /api/admin/users/:id/reopen` | positive id | `{ "ok": true }` | `401`, `403`, `404 NOT_FOUND`, `409 NOT_REOPENABLE` |
| `DELETE /api/admin/users/:id` | positive id | `{ "ok": true, "deletedAt":"…" }` | `400 CANNOT_DELETE_SELF`, `LAST_ADMIN`, `DEMO_PROTECTED`; `404`; `401/403` |
| `GET /api/admin/users/trash?page=&pageSize=` | page 1–10,000; pageSize 1–100 | `{ "items":[{"id":7,"name":"…","email":"…","role":"learner","deletedAt":"…","daysLeft":25,"deletedBy":null}],"page":1,"pageSize":20,"total":1 }` | `400 INVALID_PAGINATION`; `401/403` |
| `POST /api/admin/users/:id/restore` | positive id, within 30 days | `{ "ok": true }` | `404`; `409 RESTORE_EXPIRED`; `401/403` |
| `POST /api/admin/users/:id/purge-now` | `{confirmText}` exactly equal to the current email | `{ "ok": true, "purged":true }` | `400 INVALID_CONFIRMATION`; `404`; `401/403` |
| `GET`/`POST /api/cron/purge-deleted-users` | constant-time `Authorization: Bearer <CRON_SECRET>` or `x-cron-secret`; max 100 rows | `{ "scanned":100,"purged":3 }` | `401 UNAUTHORIZED`, `503 CRON_UNAVAILABLE` |

Delete moves a user to trash for 30 days and invalidates all sessions. Restore
reactivates it. Purge is idempotent: it replaces PII with unique placeholders,
removes notes/avatar and Google identity, makes password unusable, removes
review comments while retaining ratings, anonymizes retained learning rows and
revokes certificates as `HOLDER_PURGED`. Certificate verification then omits
the holder name.

## Certificate templates and PDF

Admin template routes are `GET/POST /api/admin/certificate-templates`,
`GET/PATCH/DELETE /api/admin/certificate-templates/:id`, and
`POST /api/admin/certificate-templates/:id/preview`. Admin only. Template
bodies contain `name` (1–120), optional validated PNG/JPEG/WebP background,
optional validated signature image, and a `fields` object with normalized
0–1 coordinates for recipient, course, date, hours, certificate number, QR,
signer name and title. Preview accepts no learner PII and returns PDF bytes or
`503 PDF_UNAVAILABLE`. Changes are audited. `PUT
/api/admin/courses/:id/certificate-template` binds `{templateId|null}`;
null selects the default.

`GET /api/certificates/:code/render-data` is holder-only (or admin/instructor
course owner) and returns escaped render fields. `GET /api/certificates/:code/pdf`
has the same access and returns `application/pdf`; issued, questionnaire-ready,
non-revoked certificates only. It returns `403 FORBIDDEN`, `404 NOT_FOUND`,
`409 CERTIFICATE_UNAVAILABLE`, `409 QUESTIONNAIRE_REQUIRED` (issued but held by the course questionnaire, see `phase2-learner.md`), `429 RATE_LIMITED`, or `503 PDF_UNAVAILABLE`, all with Thai messages. Public verification
never returns a PDF. PDF/download requests are limited to 10/user/10 min.

The QR value is `${APP_URL}/verify/<code>`. Course hours use `estimatedMinutes`
when declared, otherwise the sum of bound media-item durations; it is returned
as decimal hours. Renderer data is HTML escaped and Chromium denies all
network requests except data/blob/local assets.

## Profile additions (2026-11-14)

- `PATCH /api/me/profile` accepts `displayName` (≤ 100, no control characters). It wins over first + last name in `profile.displayName`; `''` clears it. `profile.customDisplayName` is the stored value or `null`.
- `DELETE /api/me/auth/google` unlinks Google sign-in. `404 NOT_LINKED` when not linked; `409 PASSWORD_REQUIRED` when the account has no password (it would lock the learner out). Audited.
- `POST /api/me/avatar` (multipart `file`): PNG, JPEG or WebP up to 5 MB, bytes checked against the type. Errors: `AVATAR_REQUIRED`, `AVATAR_TYPE`, `AVATAR_CONTENT`, `413 AVATAR_TOO_LARGE`, `429 RATE_LIMITED`. `DELETE /api/me/avatar` clears it. The old `/api/users/profile/avatar` is left as is (owned by the users area).
## Batch 2 auth follow-up (2026-11-14)

- Google sign-in sets session claim `mcp:1` only when `mustChangePassword` is true and the account has `passwordSetAt`. Provider-only accounts have a generated storage secret but no usable password and are never forced into the password-change screen.
- A must-change redirect is `/profile/change-password?next=<original path and query>`; the page validates this with `postAuthNext`. `POST /api/auth/touch` and logout remain reachable, and touch reissues the current `mcp` claim.
- `GET /api/admin/certificate-templates/:id/images/:slot` is available to any administrator (not just its creator), with `Cache-Control: private, no-store` and `X-Content-Type-Options: nosniff`; instructors remain denied.
