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
machine code. The newsletter endpoint keeps display text in `error` for the
footer and returns the machine code in a sibling `code` field, with optional
`field`. No API error response includes a stack trace.

## HTTP status mapping

| Status | Meaning / codes |
| --- | --- |
| 400 | Input or state validation (`INVALID_*`, `CONFIRMATION_REQUIRED`, `PUBLISHING_REQUIRED`, `RICH_TEXT_TOO_LONG`, `TOO_MANY_*`, `SURVEY_REQUIRED`, `NOT_EXAM_COURSE`) |
| 401 | `UNAUTHORIZED` |
| 403 | `FORBIDDEN`, `COURSE_FORBIDDEN`, `ROUND_FORBIDDEN`, `MEDIA_COURSE_FORBIDDEN`, `CROSS_SITE_REQUEST` |
| 404 | `NOT_FOUND`, `COURSE_NOT_FOUND`, `ROUND_NOT_FOUND`, `CATEGORY_NOT_FOUND`, `MEDIA_COURSE_NOT_FOUND`, `CERTIFICATE_REQUEST_NOT_FOUND` |
| 405 | `METHOD_NOT_ALLOWED`; includes `Allow` |
| 409 | `ALREADY_ENROLLED`, `ROUND_FULL`, `REGISTRATION_CLOSED`, `COURSE_CODE_EXISTS`, `ROUND_CODE_EXISTS`, `CERTIFICATE_REQUEST_DECIDED`, media conflict codes |
| 413 | Upload/body-size codes such as `UPLOAD_TOO_LARGE`, `COVER_IMAGE_TOO_LARGE`, `TOO_LARGE` |
| 416 | Invalid media byte range (no JSON body) |
| 429 | `RATE_LIMITED`; includes `Retry-After` seconds |
| 500 | `INTERNAL_ERROR` or an uncoded legacy internal-server error |
| 503 | `SERVICE_UNAVAILABLE` when a required dependency is temporarily unavailable |
| 503 | `MAINTENANCE`, `CRON_NOT_CONFIGURED`; includes `Retry-After` for maintenance |

## Coded values currently emitted

The following is the code vocabulary used by `src/lib/**`, `src/app/api/**` and `src/proxy.js`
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
  `INVALID_TITLE`, `INVALID_COVER_IMAGE`, `INVALID_UPLOAD`, `INVALID_YOUTUBE_ID`, `RETRY_NOT_ALLOWED`,
  `CATEGORY_NOT_EMPTY`, `UPLOAD_TOO_LARGE`, `TOO_LARGE`, `TOO_MANY_FILES`,
  `UNSAFE_ENTRY`, `UNSAFE_PATH`, `UNCOMPRESSED_TOO_LARGE`, `MANIFEST_TOO_LARGE`,
  `NO_MANIFEST`, `NOT_ZIP`.
- Auth (2026-11-14, all with Thai messages): `INVALID_CREDENTIALS`,
  `CREDENTIALS_REQUIRED`, `ACCOUNT_CLOSED`, `EMAIL_NOT_VERIFIED`,
  `INVALID_PASSWORD`, `PASSWORD_MISMATCH`, `INVALID_RESET_TOKEN`,
  `INVALID_USERNAME`, `USERNAME_TAKEN`, `INVALID_FULL_NAME`, `INVALID_PHONE`,
  `INVALID_EMAIL`, `INVALID_VERIFICATION_TOKEN`, `VERIFICATION_TOKEN_EXPIRED`,
  `METHOD_NOT_ALLOWED`, `CROSS_SITE_REQUEST`.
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
| 409 | `PROGRESS_BUSY` | section and media beacons, `POST /api/lesson-packages/:id/answer`, `PUT` and `POST /api/lesson-packages/:id/progress`, admin `PATCH /api/enrollments`, and legacy `POST /api/quizzes` with conflicting progress, completion or attempt writes; message: มีการบันทึกความคืบหน้าพร้อมกัน กรุณาลองใหม่ |
| 503 | `SERVICE_UNAVAILABLE` | `GET /api/health?details=1` when administrator authentication cannot be checked: ไม่สามารถตรวจสอบสิทธิ์ได้ในขณะนี้ |
| 503 | `SERVICE_UNAVAILABLE` | Learning and quiz progress, including `POST /api/lesson-packages/:id/progress`, when the database pool or transaction deadline expires, with `Retry-After: 1`. Message: ระบบไม่พร้อมให้บริการชั่วคราว กรุณาลองใหม่อีกครั้ง |
| 409 | `SECTION_REBIND_HAS_PROGRESS` | `PUT /api/courses/sections` when changing the package or book of a section with saved progress: ไม่สามารถเปลี่ยนเนื้อหาของบทเรียนที่มีความคืบหน้าการเรียนแล้ว |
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
| 401 | `INVALID_CREDENTIALS` | Invalid credentials or an internal account throttle. Both return ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง หากลองหลายครั้งแล้ว กรุณารอสักครู่ หรือใช้ “ลืมรหัสผ่าน” without `Retry-After`. This replaces the former `LOGIN_BACKOFF` response. |
| 403 | `ENROLLMENT_REQUIRED`, `PENDING_APPROVAL`, `LEARN_WINDOW_NOT_STARTED`, `LEARN_WINDOW_EXPIRED`, `NOT_ACTIVE` | legacy quiz submit and the attempt operations below, by the player rule. A missing enrollment is `ENROLLMENT_REQUIRED`. An inactive enrollment (for example, suspended or cancelled) is `NOT_ACTIVE`. |
| 404 | `QUIZ_NOT_FOUND` | learner `GET /api/quizzes?id=:id`, legacy quiz submit, and quiz attempt start for a malformed quiz ID or a missing, draft or archived quiz |

Legacy `POST /api/quizzes` answer submissions can return `429 RATE_LIMITED`
with `Retry-After` in seconds and the message
ทำรายการบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่. Legacy submit configures
60 submissions per user per 60-second window in the in-memory limiter.
The attempt submit route uses the same per-user key and configures a ten-minute
window. If both routes use the same limiter instance, the first submission
sets the bucket's duration.

Quiz attempt errors by operation:

| Operation | 403 enrollment access errors above | 409 conflict errors |
| --- | --- | --- |
| `POST /api/quizzes/:id/attempts` | Starting or resuming an attempt | `PROGRESS_BUSY` during attempt creation or timeout finalization |
| `POST /api/quizzes/attempts/:id/submit` | Submitting an open attempt | `PROGRESS_BUSY` saving answers or finalizing. A repeat submit returns the stored result. |
| `GET /api/quizzes/attempts/:id` | Finalizing a timed-out open attempt | `PROGRESS_BUSY` during timeout finalization |
| `PUT /api/quizzes/attempts/:id/answers` | Saving answers or finalizing a timed-out open attempt | `PROGRESS_BUSY`, `ATTEMPT_EXPIRED`, or `ATTEMPT_SUBMITTED` if the attempt was already submitted when the save checked it |

Media progress, legacy quiz submissions and quiz attempt writes can return
`409 PROGRESS_BUSY` if the same-enrollment queue wait reaches two seconds.
Both quiz flows share the enrollment queue. Question-bank attempt starts,
autosaves, submits and timeout finalizations, and legacy quiz submissions
(`POST /api/quizzes`), also share a per-process write slot limit. Attempt lookup and write queues each return `409 PROGRESS_BUSY`
after eight seconds waiting for a slot. Retry the request with backoff. A submit commits its final answers, grade
and any completion side effects in one transaction.

Non-error fields:

- Completion `certificate` state (section beacon `course.certificate`, quiz submit) may now be `status: 'REJECTED'` when the course's certificate request was already rejected, and carries `reasonCode: 'CONTENT_INCOMPLETE'` when a quiz pass did not complete the course because trackable sections are unfinished (security review M5).
- Google sign-in redirects to `/login?error=google_account_closed` for a suspended, closed, trashed or purged account (security review H3 / L9).

## Added in QA round 7

| Status | Code | Where |
| --- | --- | --- |
| 405 | `METHOD_NOT_ALLOWED` | `GET` / `HEAD /api/auth/logout` (only POST is allowed); `Allow: POST`; message: กรุณาใช้ POST เพื่อออกจากระบบ |
| 403 | `CROSS_SITE_REQUEST` | cross-origin `POST /api/auth/logout`; message: คำขอนี้ต้องมาจากหน้าเว็บของ GoSkillUp |
| 400 | `INVALID_COVER_IMAGE` | `POST /api/admin/media/courses` and `PUT /api/admin/media/courses/:id` with an invalid `coverPath`; message: รูปปกต้องเป็นไฟล์รูปภาพที่อัปโหลดผ่านระบบเท่านั้น; accepts `/api/uploads/image?file=<safe>.png\|jpg\|jpeg\|webp` (one file parameter, ASCII letters/digits/dots/underscores/hyphens in the filename, no `..`, URL length at most 500) or null/empty to clear |
| 429 | `RATE_LIMITED` | proxy auth limit for `/api/auth/login`, `/api/auth/register`, `/api/auth/forgot-password`, `/api/auth/reset-password`; includes `Retry-After` seconds; login (300 requests per network per 10 minutes): มีการเข้าสู่ระบบจากเครือข่ายนี้จำนวนมาก กรุณารอสักครู่; other auth routes: มีการส่งคำขอมากเกินไป กรุณาลองใหม่ภายหลัง |
| 403 | `FORBIDDEN` | `GET /api/users/profile` requesting another user as a non-admin; message: คุณสามารถดูได้เฉพาะโปรไฟล์ของตนเอง |
| 404 | `NOT_FOUND` | `GET /api/users/profile` when the user is missing; message: ไม่พบผู้ใช้ |
| 403 | `NOT_AVAILABLE` | `GET /api/media-courses/:id/player` and `POST /api/media/progress` when learner access is outside the media course window; message: คอร์สสื่อนี้ยังไม่เปิดให้เรียนในช่วงเวลานี้ |
| 403 | `FORBIDDEN` | `GET /api/media-courses/:id/player`, `POST /api/media/progress` and `GET /api/media/stream/:id` when access is denied (stream also uses this code outside the learning window); message: คุณไม่มีสิทธิ์เข้าถึงคอร์สสื่อนี้ |


## Review, media and multipart errors

| Status | Code | Where and message |
| --- | --- | --- |
| 503 | `REVIEW_SCAN_LIMIT` | Public course review scan limit: รีวิวมีจำนวนมากเกินไป กรุณากรองตามหลักสูตรหรือคะแนน |
| 409 | `CONFLICT` | Duplicate admin media record: รายการนี้มีอยู่แล้ว |
| 409 | `CONFLICT` | Admin media foreign-key conflict: รายการอ้างอิงไม่ถูกต้องหรือยังมีการใช้งานอยู่ |
| 409 | `MEDIA_COURSE_BOUND` | Deleting a media course that is linked to a legacy course: หลักสูตรสื่อนี้ถูกผูกกับหลักสูตรเรียนแล้ว |
| 400 | `INVALID_COMPLETION` | Invalid media course completion settings: เงื่อนไขการเรียนจบไม่ถูกต้อง |
| 400 | `INVALID_MULTIPART` | Book upload has no body: ไม่พบข้อมูลอัปโหลด |
| 400 | `INVALID_MULTIPART` | Book upload has an invalid or absent multipart boundary parameter: รูปแบบการอัปโหลดไม่ถูกต้อง |
| 400 | `INVALID_MULTIPART` | Book upload part header exceeds its cap: ส่วนหัวอัปโหลดมีขนาดใหญ่เกินกำหนด |
| 400 | `INVALID_MULTIPART` | Book upload part is unknown or repeated: ฟิลด์อัปโหลดไม่ถูกต้อง |
| 400 | `INVALID_MULTIPART` | Book upload contains invalid boundary framing: ขอบเขตอัปโหลดไม่ถูกต้อง |
| 400 | `INVALID_MULTIPART` | Book upload ends without a closing boundary: ข้อมูลอัปโหลดไม่สมบูรณ์ |

## Assessment publication, deletion and certificate decisions

| Status | Code | Where and message |
| --- | --- | --- |
| 400 | `INVALID_ASSESSMENT_FIELDS` | Assessment metadata: ข้อมูลแบบประเมินไม่ถูกต้อง |
| 400 | `INVALID_ASSESSMENT_FIELDS` | Duplicate assessment fields: ข้อมูลแบบประเมินนี้มีอยู่แล้ว |
| 400 | `INVALID_ASSESSMENT_FIELDS` | `POST /api/admin/assessments/:id/publish`: แบบประเมินยังไม่พร้อมเผยแพร่; validation details are returned in `valid`, `errors` and `warnings` |
| 404 | `ASSESSMENT_NOT_FOUND` | Unknown assessment: ไม่พบแบบประเมิน |
| 409 | `ASSESSMENT_IN_USE` | `DELETE /api/admin/assessments/:id` when not a result-free draft: ลบได้เฉพาะแบบประเมินฉบับร่างที่ยังไม่มีผลการประเมิน |
| 409 | `ASSESSMENT_ARCHIVED` | `POST /api/admin/assessments/:id/publish` when the assessment is archived: ไม่สามารถเผยแพร่แบบประเมินที่เก็บถาวรแล้ว |
| 409 | `ASSESSMENT_IN_USE` | Assessment deletion with a foreign-key conflict: ไม่สามารถลบข้อมูลที่ยังถูกใช้งานอยู่ |
| 404 | `CERTIFICATE_REQUEST_NOT_FOUND` | `PATCH /api/admin/courses/certificates` for a missing request: ไม่พบคำขอใบรับรอง |
| 409 | `CERTIFICATE_REQUEST_DECIDED` | `PATCH /api/admin/courses/certificates` after a decision has already won: คำขอใบรับรองนี้ได้รับการพิจารณาแล้ว |

## Added in QA round 8

| Status | Code | Where |
| --- | --- | --- |
| 429 | `RATE_LIMITED` | `POST /api/auth/login` allows 30 failed attempts per network per minute (IPv6 grouped by /64). At most eight password comparisons run concurrently per process, with a queue wait of up to 1.5 seconds. Includes `Retry-After` in seconds. Message is มีการเข้าสู่ระบบจากเครือข่ายนี้จำนวนมาก กรุณารอสักครู่. |
| 400/415 | `INVALID_JSON` | `POST /api/newsletter/subscribe` expects a JSON object with an `application/json` content type. Message is รูปแบบข้อมูลที่ส่งมาไม่ถูกต้อง. |
| 400 | `INVALID_EMAIL` | Newsletter email is absent or invalid. Message is กรุณากรอกอีเมลให้ถูกต้อง. |
| 400 | `INVALID_SOURCE` | Newsletter source must use 1–64 ASCII letters, digits, underscores or hyphens. An omitted or blank source defaults to `footer`. Message is แหล่งที่มาของการสมัครไม่ถูกต้อง. |
| 413 | `PAYLOAD_TOO_LARGE` | Newsletter request body exceeds the shared 64 KiB limit. Message is ข้อมูลที่ส่งมามีขนาดใหญ่เกินกำหนด. |
| 429 | `RATE_LIMITED` | Newsletter subscription limit of eight attempts per client address per 15 minutes. Includes `Retry-After` in seconds. Message is มีการส่งคำขอมากเกินไป กรุณาลองใหม่ภายหลัง. |
| 500 | `INTERNAL_ERROR` | Newsletter persistence failed. Message is ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง. |
| 400 | `INVALID_PROGRESS` | Negative or non-finite media progress. Message is ตำแหน่งการเล่นและเวลาที่รับชมต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป. Finite positions beyond the clip duration or the signed Int limit are capped before storage. |

## Report queries and exports

| Status | Code | Where |
| --- | --- | --- |
| 400 | `INVALID_REPORT_QUERY` | `GET /api/admin/reports/:name` and its CSV export reject invalid filters, including ID filters outside the positive safe-integer range. Message is ตัวกรองรายงานไม่ถูกต้อง. |
| 404 | `REPORT_NOT_FOUND` | An unknown report name in `GET /api/admin/reports/:name` or `GET /api/admin/reports/:name/export`. An unknown export name uses no export quota. Message is ไม่พบรายงาน. |
