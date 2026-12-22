# API error contract

## Response shapes

New endpoints and the course-authoring/media endpoints use the coded form:

```json
{"error":{"code":"INVALID_TITLE","message":"Thai course name is required.","field":"title"}}
```

`field` is optional and is present only when the caller can correct one input
field. Clients must branch on `error.code`, display `error.message`, and treat
unknown codes as a generic failure.

Older endpoints still return the legacy form:

```json
{"error":"Invalid course id"}
```

Clients must support both forms. A legacy string is display text, not a stable
machine code. No API error response includes a stack trace.

## HTTP status mapping

| Status | Meaning / codes |
| --- | --- |
| 400 | Input or state validation (`INVALID_*`, `CONFIRMATION_REQUIRED`, `PUBLISHING_REQUIRED`, `RICH_TEXT_TOO_LONG`, `TOO_MANY_*`, `SURVEY_REQUIRED`, `NOT_EXAM_COURSE`) |
| 401 | `UNAUTHORIZED` |
| 403 | `FORBIDDEN`, `COURSE_FORBIDDEN`, `ROUND_FORBIDDEN`, `MEDIA_COURSE_FORBIDDEN` |
| 404 | `NOT_FOUND`, `COURSE_NOT_FOUND`, `ROUND_NOT_FOUND`, `CATEGORY_NOT_FOUND`, `MEDIA_COURSE_NOT_FOUND`, `CERTIFICATE_REQUEST_NOT_FOUND` |
| 409 | `ALREADY_ENROLLED`, `ROUND_FULL`, `REGISTRATION_CLOSED`, `COURSE_CODE_EXISTS`, `ROUND_CODE_EXISTS`, `CERTIFICATE_REQUEST_DECIDED`, media conflict codes |
| 413 | Upload/body-size codes such as `UPLOAD_TOO_LARGE`, `COVER_IMAGE_TOO_LARGE`, `TOO_LARGE` |
| 416 | Invalid media byte range (no JSON body) |
| 429 | `RATE_LIMITED`; includes `Retry-After` seconds |
| 500 | `INTERNAL_ERROR` or an uncoded legacy internal-server error |
| 503 | `MAINTENANCE`, `CRON_NOT_CONFIGURED`; includes `Retry-After` for maintenance |

## Coded values currently emitted

The following is the code vocabulary used by `src/lib/**` and `src/app/api/**`
at the time of this contract. Prefix groups are literal code families, not
wildcards supplied by clients.

- Access and availability: `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`,
  `MAINTENANCE`, `RATE_LIMITED`, `INTERNAL_ERROR`, `CRON_NOT_CONFIGURED`,
  `TINCAN_DISABLED`, `LEARNING_ACCESS_DENIED`, `LEARN_WINDOW_EXPIRED`,
  `NOT_AVAILABLE`, `USER_INACTIVE`.
- Course and round: `COURSE_NOT_FOUND`, `COURSE_FORBIDDEN`,
  `COURSE_CODE_EXISTS`, `COURSE_INACTIVE`, `COURSE_HAS_ENROLMENTS`, `COURSE_HAS_RESPONSES`,
  `ROUND_NOT_FOUND`, `ROUND_FORBIDDEN`, `ROUND_CODE_EXISTS`, `ROUND_FULL`,
  `ROUND_INACTIVE`, `ROUND_HAS_ENROLMENTS`, `REGISTRATION_CLOSED`,
  `ALREADY_ENROLLED`, `PREREQUISITES_MISSING`, `ENROLLMENT_NOT_FOUND`,
  `ENROLLMENT_REQUIRED`, `ENROLLMENT_SUSPENDED`, `INVALID_ENROLLMENT_STATUS`.
- Authoring validation: `CATEGORY_NOT_FOUND`, `CATEGORY_REQUIRED`,
  `INSTRUCTOR_REQUIRED`, `INVALID_COURSE_CODE`, `INVALID_COURSE_TYPE`,
  `INVALID_TITLE`, `INVALID_TITLE_EN`, `INVALID_INSTRUCTOR`,
  `INVALID_INSTRUCTORS`, `INVALID_PREREQUISITE`, `SELF_PREREQUISITE`,
  `TOO_MANY_INSTRUCTORS`, `TOO_MANY_PREREQUISITES`, `INVALID_GROUP_IDS`,
  `TOO_MANY_GROUP_IDS`, `INVALID_DATE`, `INVALID_DATE_RANGE`,
  `INVALID_MAX_LEARNERS`, `INVALID_ROUND_CODE`, `INVALID_ROUND_NAME`,
  `PUBLISHING_REQUIRED`, `INVALID_COVER_IMAGE`, `COVER_IMAGE_REQUIRED`,
  `COVER_IMAGE_TOO_LARGE`, `RICH_TEXT_TOO_LONG`.
- Exams and certificates: `EMPTY_QUIZ`, `INVALID_ANSWERS`,
  `ATTEMPTS_EXHAUSTED`, `TIME_LIMIT_EXCEEDED`, `INVALID_ATTEMPTS`,
  `INVALID_EXAM_CATEGORY`, `EXAM_CATEGORY_REQUIRED`, `EXAM_CATEGORY_LOCKED`,
  `EXAM_SET_REQUIRED`, `INVALID_EXAM_SET`, `EXAM_SET_LOCKED`,
  `EXAM_TYPE_LOCKED`, `NOT_EXAM_COURSE`, `INVALID_RESULT`,
  `CONFIRMATION_REQUIRED`, `CERTIFICATE_REQUEST_NOT_FOUND`,
  `CERTIFICATE_REQUEST_DECIDED`, `INVALID_CERTIFICATE_REQUEST_IDS`,
  `INVALID_CERTIFICATE_DECISION`, `CERTIFICATE_SETTINGS_REQUIRED`,
  `CERTIFICATE_NOT_APPROVED`.
- Media and uploads: `MEDIA_COURSE_NOT_FOUND`, `MEDIA_COURSE_FORBIDDEN`,
  `MEDIA_COURSE_REQUIRED`, `MEDIA_IN_USE`, `NOT_STREAMABLE`, `INVALID_ID`,
  `INVALID_ITEMS`, `INVALID_JSON`, `INVALID_MP4`, `INVALID_NAME`,
  `INVALID_ORDER`, `INVALID_SEEK_POLICY`, `INVALID_SEGMENTS`,
  `INVALID_TITLE`, `INVALID_UPLOAD`, `INVALID_YOUTUBE_ID`, `RETRY_NOT_ALLOWED`,
  `CATEGORY_NOT_EMPTY`, `UPLOAD_TOO_LARGE`, `TOO_LARGE`, `TOO_MANY_FILES`,
  `UNSAFE_ENTRY`, `UNSAFE_PATH`, `UNCOMPRESSED_TOO_LARGE`, `MANIFEST_TOO_LARGE`,
  `NO_MANIFEST`, `NOT_ZIP`.
- Auth (2026-11-14, all with Thai messages): `INVALID_CREDENTIALS`,
  `CREDENTIALS_REQUIRED`, `ACCOUNT_CLOSED`, `EMAIL_NOT_VERIFIED`,
  `INVALID_PASSWORD`, `PASSWORD_MISMATCH`, `INVALID_RESET_TOKEN`,
  `INVALID_USERNAME`, `USERNAME_TAKEN`, `INVALID_FULL_NAME`, `INVALID_PHONE`,
  `INVALID_EMAIL`, `INVALID_VERIFICATION_TOKEN`, `VERIFICATION_TOKEN_EXPIRED`.
- Learner (2026-11-14, `phase2-learner.md`): `ENROLLMENT_ALREADY_CANCELLED`,
  `ENROLLMENT_COMPLETED`, `QUESTIONNAIRE_REQUIRED`, `CERTIFICATE_UNAVAILABLE`,
  `PDF_UNAVAILABLE`, `INVALID_DAYS`, `INVALID_QR_TOKEN`, `CROSS_SITE_REQUEST`,
  `ROUND_REQUIRED`, `INVALID_ROUND`, `INVALID_PAGE`, `INVALID_PAGE_SIZE`.
- Question bank and attempts (2026-11-14, `phase4-question-bank.md`): `BANK_NOT_FOUND`,
  `BANK_IN_USE`, `CATEGORY_EXISTS`, `CATEGORY_NOT_EMPTY`, `QUESTION_NOT_FOUND`,
  `QUESTION_IN_USE`, `QUIZ_NOT_FOUND`, `QUIZ_RULES_LOCKED`, `INVALID_RULES`,
  `INSUFFICIENT_QUESTIONS`, `SECTION_REQUIRED`, `INVALID_TYPE`, `INVALID_DIFFICULTY`,
  `INVALID_STEM`, `INVALID_OPTIONS`, `INVALID_ANSWER_KEY`, `INVALID_POINTS`,
  `INVALID_TAGS`, `INVALID_EXCLUSION_GROUP`, `INVALID_MEDIA_URL`, `IMPORT_HAS_ERRORS`,
  `EMPTY_FILE`, `ATTEMPT_NOT_FOUND`, `ATTEMPT_EXPIRED`, `ATTEMPT_SUBMITTED`,
  `ATTEMPT_FLOW_REQUIRED`, `ENROLLMENT_REQUIRED`.
- Other validation: `DESCRIPTION_REQUIRED`, `DETAIL_REQUIRED`, `INVALID_KEY`,
  `INVALID_PASS_MARK`, `INVALID_QUESTIONS_PER_ROW`, `INVALID_REGISTRATION`,
  `INVALID_SURVEY`, `INVALID_TIME_LIMIT`, `INVALID_WARNING_TIME`,
  `INVALID_GRADE_BANDS`, `SURVEY_REQUIRED`, `GROUP_RESTRICTED`.
- Admin users and groups (QA round 4): `400 INVALID_USERNAME` / `INVALID_EMAIL`
  (shared register rules, strict string types), `400 INVALID_AVATAR` (only
  `/api/uploads/image?file=...` or null), `400 INVALID_STATUS` (unknown list
  filter), `409 USER_EXISTS` (duplicate username or email, including the
  unique-index race), `409 CLOSED_REOPEN_REQUIRES_ROUTE`, group member add:
  `404 USER_NOT_FOUND` / `409 USER_NOT_AVAILABLE` (trashed, purged or closed).
  An admin password reset (`PATCH /api/users`), a role change and a status
  change all increment the target's `tokenVersion`.
- Learning sections (QA round 4 R4-1): `409 SECTION_COMPLETES_BY_PACKAGE`.
- Phase 6 gaps (2026-11-14, phase6-*.md): `409 PACKAGE_IN_USE` (with `usage`),
  `409 PACKAGE_PUBLISHED`, `409 PACKAGE_NOT_PUBLISHED`, `409 BOOK_IN_USE` (with
  `courseIds`), `404 COVER_NOT_FOUND`, `400 INVALID_LANGUAGE`, `403 CROSS_SITE_REQUEST`
  (package progress beacon), `404 COURSE_NOT_FOUND` (course companions).

Certificate verification deliberately uses only `NOT_FOUND` for malformed and
unknown codes so its public response does not reveal which code shapes exist.

## Added in QA round 2 (2026-11-14)

| Status | Code | Where |
| --- | --- | --- |
| 403 | `PROGRESS_SERVER_ONLY`, `STATUS_SERVER_ONLY` | learner `PATCH /api/enrollments` (progress and status are server-only) |
| 404 | `TINCAN_DISABLED` | `/api/xapi/statements` while TinCan is off (the proxy also 404s `/api/xapi/**`) |
| 409 | `ENROLLMENT_REJECTED` | a rejected enrolment trying to re-enrol (enrollments, QR, paths) |
| 409 | `ENROLLMENT_BUSY` | enrolment serialization conflicts still failing after 4 tries |
| 409 | `ALREADY_IMPORTED` | parallel or repeat user-import confirm |
| 409 | `NOT_REOPENABLE` | reopening an account that is active, trashed or purged |
| 413 | `PAYLOAD_TOO_LARGE` | a JSON body over its route cap (default 64 KB), checked from Content-Length and while streaming; multipart uploads over their file cap + 64 KB |
| 400 | `UNKNOWN_FIELD` | `POST /api/me/password` with keys other than `currentPassword`, `newPassword` |
| 400 | `INVALID_ID` | media progress ids that are not JSON numbers |
| 400 | `INVALID_USERNAME`, `INVALID_EMAIL`, `INVALID_PASSWORD`, `INVALID_FULL_NAME`, `INVALID_PHONE` | register fields that are not strings |
| 400 | `INVALID_NAME`, `INVALID_SUBJECT` | contact name or subject with CR, LF or other control characters |
| 400 | `INVALID_QUERY` | catalogue with more than 20 categories (comma lists count) |
| 400 | `INVALID_TEMPLATE` (field `backgroundUrl` / `signatureUrl`) | certificate template image refs other than our stored uploads or `/images/<name>.png/jpg`; uploaded images must be a complete PNG (valid chunks, ends at IEND) or JPEG (ends at EOI) with no markup |
| 400 | `INVALID_PROGRESS` | section beacon body (strict types, no other keys) |
| 404 | `SECTION_NOT_FOUND` | section beacon for a missing or inactive section |
| 409 | `SECTION_COMPLETES_BY_QUIZ`, `SECTION_TRACKED_BY_XAPI`, `USE_MEDIA_PROGRESS` | section beacon for a section another mechanism completes |
| 409 | `PROGRESS_BUSY` | parallel section beacons kept colliding |
| 409 | `COURSE_CODE_EXISTS` | course create/update with a code the organization already uses (was 400 / a 500 on update) |
| 400 | `DEMO_PROTECTED` | delete, purge or demote a demo account (env lists; in non-production also every `demo-*` username) |

Non-numeric ids on `/api/admin/users/:id/{reopen,purge-now}`, `/api/paths/:id/start`
and `/api/admin/certificate-templates/:id[/preview]` are `404 NOT_FOUND`, never `500`.

## Added for the admin queue (2026-11-14)

| Status | Code | Where |
| --- | --- | --- |
| 404 | `ENROLLMENT_NOT_FOUND`, `EXAM_SET_NOT_FOUND` | results reset outside the round/course |
| 409 | `COURSE_NOT_DRAFT` | `saveDraft` on a live course |
| 400 | `INVALID_IDS`, `INVALID_STATUS`, `INVALID_REASON` | enrolment status PATCH |
| 400 | `INVALID_USER_KEYS`, `INVALID_ROUND`, `INVALID_DRY_RUN`, `USER_NOT_FOUND`, `USER_INACTIVE` | round batch enrolment (row codes) |
| 400 | `INVALID_REGENERATE` | round QR mint |
| 400 | `INVALID_QUERY` | admin course list / round learners / enrolment candidates filters |
| 400/404/409 | `INVALID_NAME`, `INVALID_CODE`, `INVALID_PARENT`, `PARENT_NOT_FOUND`, `CATEGORY_NOT_FOUND`, `CATEGORY_CODE_EXISTS`, `CATEGORY_EXISTS`, `CATEGORY_IN_USE`, `CATEGORY_HAS_CHILDREN`, `INVALID_SORT_ORDER` | categories |
| 400 | `INVALID_COVER_IMAGE` | cover upload bytes or a non-upload cover path |
| 404/409 | `NOT_LINKED`, `PASSWORD_REQUIRED` | Google unlink |
| 400/413 | `AVATAR_REQUIRED`, `AVATAR_TYPE`, `AVATAR_CONTENT`, `AVATAR_TOO_LARGE` | `/api/me/avatar` |

## Added for the Phase 7 bug fixes and security review (2026-11-14)

| Status | Code | Where |
| --- | --- | --- |
| 409 | `USER_CREATE_BUSY` | `POST /api/users` when an InnoDB deadlock keeps failing after 3 tries (P7-BUG-002; parallel creates no longer deadlock in the group-membership write) |
| 403 | `PENDING_APPROVAL` | section beacon, companions, media player and quiz start for a pending enrolment (P7-BUG-003; was `NOT_ENROLLED`) |
| 503 | `LOGOUT_FAILED` | `/api/auth/logout` could not revoke the session on the server; the browser cookies are still cleared (P7-BUG-001) |
| 400/413 | `IMAGE_CONTENT`, `IMAGE_TOO_LARGE` | `POST /api/uploads/image`: bytes are not PNG/JPEG/WebP, or over 5 MB (security review H1) |
| 403/404 | `COURSE_FORBIDDEN`, `COURSE_NOT_FOUND` | legacy `/api/courses` `PUT`/`DELETE` and every `/api/courses/sections` verb on a course the caller may not manage (security review H2) |
| 429 | `LOGIN_BACKOFF` | `/api/auth/login` per-account back-off after 5 failures, whatever the client address; includes `Retry-After` (security review M1) |
| 403 | `PENDING_APPROVAL`, `LEARN_WINDOW_NOT_STARTED`, `LEARN_WINDOW_EXPIRED`, `NOT_ACTIVE` | quiz start (`POST /api/quizzes/:id/attempts`) and the legacy `POST /api/quizzes` submit, by the player rule (security review M5) |

Non-error fields:

- Completion `certificate` state (section beacon `course.certificate`, quiz submit) may now be `status: 'REJECTED'` when the course's certificate request was already rejected, and carries `reasonCode: 'CONTENT_INCOMPLETE'` when a quiz pass did not complete the course because trackable sections are unfinished (security review M5).
- Google sign-in redirects to `/login?error=google_account_closed` for a suspended, closed, trashed or purged account (security review H3 / L9).
