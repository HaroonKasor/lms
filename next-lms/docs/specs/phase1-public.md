# Phase 1 public site and authentication API contract

All Phase 1 endpoints use the coded error shape defined in [api-errors.md](./api-errors.md): `{ "error": { "code", "message", "field?" } }`. Errors never include tokens, passwords, email addresses, or stack traces.

## Catalogue

### `GET /api/catalog/courses` — anonymous

This is the new endpoint; `GET /api/courses?public=true` retains its old response for compatibility. It returns only a course that is `active` and `public`, has an active category, and has at least one active, public round.

Query: `q` (trimmed 0–100 chars); `category` (repeatable or comma-separated IDs/slugs, max 20); `level` (`all|beginner|intermediate|advanced`); `format` (`video|media|exam|classroom|tincan`); `free` (`true|false`); `sort` (`popular|newest|title`, default `popular`); `page` (1–10,000, default 1); `pageSize` (1–48, default 12). Unknown enums and invalid pagination are rejected.

```json
{"items":[{"id":12,"title":"Excel เพื่อการทำงาน","description":"...","category":{"id":3,"name":"Office"},"level":"beginner","format":"media","free":true,"instructors":[{"id":4,"name":"ครูเอ"}],"coverUrl":null,"estimatedMinutes":90,"enrollmentCount":18}],"page":1,"pageSize":12,"total":1,"facets":{"categories":[{"id":3,"name":"Office","count":1}],"levels":[{"id":"beginner","count":1}],"formats":[{"id":"media","count":1}],"free":[{"id":"true","count":1}]}}
```

Errors: `INVALID_QUERY` (filter, sort, q), `INVALID_PAGINATION` (page, pageSize), `INTERNAL_ERROR`. Rate: 120/IP/10 min.

## Global search

### `GET /api/search` — anonymous

`q` is required, trimmed 2–100 chars. `type` is `all|courses|paths|instructors` (default `all`). Returns only public catalogue courses, published paths and instructors with a public course; max 8 items/group.

```json
{"q":"excel","type":"all","counts":{"courses":1,"paths":0,"instructors":1},"courses":[{"id":12,"title":"Excel เพื่อการทำงาน","description":"...","coverUrl":null}],"paths":[],"instructors":[{"id":4,"name":"ครูเอ","headline":null,"avatarUrl":null}]}
```

Errors: `INVALID_QUERY` (q, type), `INTERNAL_ERROR`. Rate: 60/IP/10 min.

## AI course finder

### `POST /api/course-finder` — anonymous

JSON body: `{ "message": string }`, trimmed 1–500 chars. The response exposes only public card fields and server-validates returned IDs against public data.

```json
{"reply":"แนะนำหลักสูตร Excel เพื่อการทำงานครับ","courses":[{"id":12,"title":"Excel เพื่อการทำงาน","description":"...","coverUrl":null,"level":"beginner","format":"media"}],"paths":[],"refused":false,"fallback":false}
```

`refused:true` is a safe refusal. `fallback:true` marks a deterministic fallback. In non-production, `#error` in `message` returns the error-state payload (`fallback:true`, no items). `AI_PROVIDER` accepts `stub|gemini|groq|openrouter`; stub deterministically matches real public seeded IDs.

Errors: `INVALID_MESSAGE` (message), `INVALID_JSON`, `RATE_LIMITED`, `AI_DAILY_CAP_REACHED`, `AI_UNAVAILABLE`, `INTERNAL_ERROR`. Rate: 10/IP/10 min plus `AI_DAILY_CAP` globally/day (default 200).

## Email verification

### `POST /api/auth/register` — anonymous, changed

Body: `{ "email", "password", "fullName"?, "phone"?, "username"? }`. `username` is optional (2026-11-14): when missing, a unique one is generated from the email (`<local-part>-<6 random>`); when sent it must match 3–30 of `A–Z a–z 0–9 . _ -` and a taken one is `409 USERNAME_TAKEN` (field `username`). A new password registration creates an unverified account and emails a single-use token that expires in 24 hours.

Success is always `{"success":true,"verificationRequired":true}` (the `user` object was removed 2026-11-14). **No account enumeration:** an email that already has an account gets the identical 200 response; the mailbox is emailed instead — "คุณมีบัญชี SkillUp อยู่แล้ว" with login and forgot-password links for an active verified account, a fresh verification link for an unverified one, nothing for a closed/deleted one — at most 3 such emails per address per hour. The password is hashed on every path so timing does not differ.

Validation errors are coded with Thai messages and a field: `INVALID_EMAIL` (email), `INVALID_PASSWORD` (password — the one policy: 8–72 characters, no spaces, letters and digits; `lib/validation/register.js` `checkPasswordPolicy`), `INVALID_FULL_NAME` (fullName), `INVALID_PHONE` (phone), `INVALID_USERNAME` (username), `INVALID_JSON`; plus `INTERNAL_ERROR`. Rate: 30/IP/10 min (proxy).

### `POST /api/auth/reset-password` — anonymous

Body `{ "token", "password", "confirmPassword"? }`. The password follows the register policy and is checked before the one-time token is consumed. Errors (coded, Thai): `INVALID_PASSWORD` (password), `PASSWORD_MISMATCH` (confirmPassword), `INVALID_RESET_TOKEN` (unknown, used, expired, or the account is closed/deleted), `INVALID_JSON`, `INTERNAL_ERROR`. Success bumps `tokenVersion` (signs out every session).

### `POST /api/auth/login` — anonymous

Errors (coded, Thai): `CREDENTIALS_REQUIRED` 400, `INVALID_CREDENTIALS` 401, `EMAIL_NOT_VERIFIED` 403, `ACCOUNT_CLOSED` 403, `RATE_LIMITED` 429, `INVALID_JSON`, `INTERNAL_ERROR`. `ACCOUNT_CLOSED` (suspended/inactive, not purged, not in the trash) is only returned when the password is right; a wrong password on a closed account is the same `INVALID_CREDENTIALS` as any other.

### `GET /api/auth/verify-email?token=` — anonymous

Token is a 32-byte URL-safe value. The browser is redirected 303 to `/verify-email?status=ok|expired|invalid` (2026-11-14): `ok` when verified now or the link was already used on a now-verified account; `expired` for a real unused link past 24 hours; `invalid` for unknown, superseded, malformed, or used-on-unverified links. No account data is revealed. The redirect uses configured `APP_URL`/`NEXT_PUBLIC_APP_URL` when set. Verification email links require that configured origin and never use the request Host as a fallback. `Accept: application/json` returns `{"success":true,"verified":true}`, `VERIFICATION_TOKEN_EXPIRED` or `INVALID_VERIFICATION_TOKEN` (400, Thai messages). Rate: 30/IP/10 min.

### `POST /api/auth/resend-verification` — anonymous

Body: `{ "email": "person@example.test" }`; email is trimmed/lowercase/max 255. Always returns `{"success":true}` for existing, missing, verified and Google accounts. Errors: `INVALID_EMAIL` (email), `INVALID_JSON`, `RATE_LIMITED`, `INTERNAL_ERROR`. Rate: 5/IP/10 min. Password login for an unverified account is 403 `EMAIL_NOT_VERIFIED`.

## Help centre

### `GET /api/help/categories` — anonymous

Returns published categories in display order and article count: `{"categories":[{"slug":"account","title":"บัญชีผู้ใช้","iconKey":"user","order":1,"articleCount":4}],"manualUrl":null}`. `manualUrl` uses nullable `HELP_MANUAL_URL` for the later PDF.

### `GET /api/help/categories/:slug` — anonymous

`slug` is URL-safe 1–120 chars. Response: `{"category":{"slug":"account","title":"บัญชีผู้ใช้","iconKey":"user","order":1},"articles":[{"slug":"register","title":"สมัครสมาชิก","order":1,"popular":true,"updatedAt":"2026-11-13T00:00:00.000Z"}]}`.

### `GET /api/help/articles/:slug` — anonymous

Returns plain-text Markdown only: `{"article":{"slug":"register","title":"สมัครสมาชิก","body":"...","popular":true,"updatedAt":"...","category":{"slug":"account","title":"บัญชีผู้ใช้"}}}`.

### `GET /api/help/search?q=` — anonymous

`q` is trimmed 2–100 chars, returns max 20. Snippets are text and offsets, never HTML: `{"q":"ใบประกาศ","items":[{"slug":"certificate","title":"รับใบประกาศ","snippet":"...ใบประกาศ...","matchStart":12,"matchEnd":20,"category":{"slug":"certificates","title":"ใบประกาศ"}}]}`.

### `GET /api/help/popular` — anonymous

Returns at most 10 published article summaries. Help errors: `INVALID_QUERY` (q), `NOT_FOUND`, `INTERNAL_ERROR`. Rate: 120/IP/10 min for each read endpoint.

## Contact

### `GET /api/contact/topics` — anonymous

Optional `topic=organization` sets that item `selected:true`. Fixed Thai items: `general`, `organization`, `technical`, `certificate`, `pdpa` (`ขอลบข้อมูลส่วนบุคคล (PDPA)`).

### `POST /api/contact` — anonymous

Body: `topic`, `name` (legacy `fullName` accepted), `email`, `message`, optional `subject` (max 200). Topic must be listed; name 1–100; valid email/max 255; message 5–5,000. Stores before best-effort mail delivery with an HMAC IP hash. Success: `{"success":true,"message":"รับข้อความเรียบร้อยแล้ว"}`.

Errors: `INVALID_TOPIC` (topic), `INVALID_NAME` (name), `INVALID_EMAIL` (email), `INVALID_MESSAGE` (message), `INVALID_SUBJECT` (subject), `INVALID_JSON`, `RATE_LIMITED`, `EMAIL_DELIVERY_UNAVAILABLE`, `INTERNAL_ERROR`. Rate: 5/IP/10 min.

### `GET /api/admin/contact-messages` — admin

Query: `topic`, `status` (`new|handled`), `page` 1–10,000, `pageSize` 1–100. Returns `{items:[{id,topic,name,email,message,status,createdAt,handledAt}],page,pageSize,total}`. Errors: `UNAUTHORIZED`, `FORBIDDEN`, `INVALID_QUERY`, `INVALID_PAGINATION`, `INTERNAL_ERROR`.

### `POST /api/admin/contact-messages/:id/handled` — admin

Optional body only permits `{ "status":"handled" }`; returns `{"item":{"id":7,"status":"handled","handledAt":"..."}}`. Errors: `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `INVALID_STATUS`, `INTERNAL_ERROR`. It audit-logs `UPDATE CONTACT_MESSAGE`.

## Configuration

Mailpit runs only under compose profile `dev`: `SMTP_HOST=127.0.0.1`, `SMTP_PORT=1025`, `SMTP_SECURE=false`, an `SMTP_FROM`, and UI port 8025. Local SMTP auth is optional. `.env.example` documents `AI_PROVIDER`, `AI_DAILY_CAP`, `HELP_MANUAL_URL`, and SMTP names without secrets.
