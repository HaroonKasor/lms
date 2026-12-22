# Phase 4 admin user import API

All endpoints in this document require an authenticated `ADMIN` session. The
proxy protects `/api/admin/**`, and each handler repeats the role check. Import
IDs are random, are bound to the creating admin, and expire after 30 minutes.
The current implementation stores at most 20 imports in process memory; this is
appropriate for the single-instance deployment only and must be replaced with
shared storage before horizontal scaling.

Errors use the coded shape from [api-errors.md](./api-errors.md):
`{"error":{"code":"...","message":"...","field":"..."}}`.

## `GET /api/admin/users/import/template`

Returns a UTF-8 CSV with a BOM. It contains the columns `username`,
`full_name`, `email`, `role`, and `group`, followed by two Thai examples.
Formula-looking cells are prefixed with `'` before they are written.

## `POST /api/admin/users/import/preview`

Accepts `multipart/form-data` with one `file` field. Only `.csv` files with
UTF-8 (with or without BOM) content are accepted. RFC 4180 quoting,
embedded commas/newlines, escaped quotes, CRLF, LF, Thai, and emoji are
supported. Files are limited to 2 MiB and 2,000 data rows.

Headers are trimmed and case-insensitive. Required headers are `username`,
`full_name`, and `email`; unknown headers are ignored and produce a warning.
Roles are `learner`, `instructor`, or `admin`, including the Thai aliases
`ผู้เรียน`, `ผู้สอน`, and `ผู้ดูแล`. An empty role is `learner`. Groups are
matched by the existing group name.

```json
{
  "importId": "random-id",
  "fileName": "users.csv",
  "totals": { "rows": 2, "valid": 1, "errors": 1, "warnings": 0 },
  "warnings": [{ "code": "UNKNOWN_COLUMN", "message": "..." }],
  "rows": [{
    "line": 2,
    "username": "somchai01",
    "fullName": "สมชาย ใจดี",
    "email": "somchai@example.com",
    "role": "learner",
    "group": "Learner",
    "status": "READY",
    "messages": []
  }]
}
```

Validation checks username syntax, name and email lengths, role and group
values, duplicates in the file, and all database users including deleted and
closed accounts. Formula-injection cells are warnings. Valid rows include
warning rows and can be imported.

File-level `warnings` (QA round 2 F19): an unknown header is reported once as
`UNKNOWN_COLUMN` in the top-level `warnings` array and its values are ignored;
rows stay `READY`. UTF-16 files (either BOM) are `INVALID_ENCODING`; save as
CSV UTF-8. The upload is size-checked while streaming (2 MB + multipart
overhead) before parsing.

Errors include `FILE_TOO_LARGE` (413), `TOO_MANY_ROWS`, `INVALID_FILE`,
`INVALID_ENCODING`, `MISSING_COLUMNS`, `DUPLICATE_USERNAME`,
`DUPLICATE_EMAIL`, `DUPLICATE_USERNAME_IN_FILE`, `DUPLICATE_EMAIL_IN_FILE`,
`INVALID_EMAIL`, `INVALID_ROLE`, and `UNKNOWN_GROUP`. Preview and confirm are
rate-limited to 10 and 5 requests per admin per 10 minutes.

## `GET /api/admin/users/import/:importId/errors.csv`

Returns a UTF-8 BOM CSV containing only error rows and a formula-safe `reason`
column. The import ID must belong to the requesting admin and must not be
expired.

## `POST /api/admin/users/import/:importId/confirm`

The JSON body is `{ "sendInvitations": boolean }`; the default is `true`.
The server uses the stored preview rows and never trusts rows resent by the
client. It rechecks usernames and emails at confirmation time, creates users
in batches of 100 using the existing organization, role, group-membership,
password hashing, reset-token, mailer, and audit helpers, and continues after
race duplicates.

Imported users have an unusable random password hash and `emailVerified=true`.
Invitation links use the existing password-reset mechanism and its 30-minute
TTL. If mail is not configured or delivery fails, the user remains imported
and the response increments `invitationsFailed`.

```json
{
  "imported": 47,
  "skipped": [{ "line": 8, "username": "already-used", "reason": "ชื่อผู้ใช้/อีเมลนี้มีอยู่แล้ว" }],
  "invitationsSent": 45,
  "invitationsFailed": 2
}
```

The first successful confirmation writes exactly one audit entry containing the
admin ID, file name, counts, and import ID; it does not include imported-user
PII. Parallel confirms are claimed atomically before any user is created:
exactly one import runs, the rest get `409 ALREADY_IMPORTED` (QA round 2 F9).
A second confirmation returns `409 ALREADY_IMPORTED` with the stored
summary.

## Security and operational decisions

- Authentication and authorization are enforced in the proxy and handlers;
  import IDs are admin-bound.
- File size, row count, UTF-8, NUL-byte, CSV, field, and role validation happen
  before persistence.
- CSV output prefixes formula-looking values with `'`; no raw SQL is used.
- The in-memory TTL store is capped at 20 entries and import creation and
  confirmation are rate-limited.
- Responses never contain password hashes, tokens, or reset URLs. No SSRF
  behavior is introduced. Errors are coded and unexpected failures are logged
  without secrets.
