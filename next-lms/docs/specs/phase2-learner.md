# Phase 2 learner API (dashboard, my courses, paths, results, QR)

All routes need a session unless stated. Errors use the coded form from
`api-errors.md` with Thai `message`. Every query uses Prisma `select`
allowlists; no user rows, emails or secrets are returned.

## Enrolment status (`GET /api/enrollments`)

`status` is the legacy upper-case value:

| DB status | `status` |
| --- | --- |
| `enrolled` | `APPROVED` (or `PENDING` when the course's legacy auto-approve is off) |
| `in_progress` | `APPROVED` before any progress, then `LEARNING` |
| `pending` | `PENDING` |
| `completed` | `COMPLETED` |
| `dropped` | `FAILED` |
| `cancelled` | `CANCELLED` |
| `rejected` | `REJECTED` (was wrongly `APPROVED` before 2026-11-14) |
| `suspended` | `SUSPENDED` (was wrongly `APPROVED` before 2026-11-14) |

A completed progress row never turns `rejected`, `suspended` or `cancelled`
into `COMPLETED`. A learner `PATCH /api/enrollments` on a `REJECTED`,
`SUSPENDED` or `CANCELLED` enrolment answers `409 INVALID_ENROLLMENT_STATUS`.
Mapping lives in `src/lib/server/enrollment-status.js`.

### `PATCH /api/enrollments` contract (QA round 2 F1, 2026-11-14)

Learners do **not** set their own status or progress. Completion and progress
come only from server rules: media player progress (`POST /api/media/progress`),
a passed quiz, the questionnaire gate, and xAPI statements while TinCan is
enabled.

| Caller | Body | Result |
| --- | --- | --- |
| learner | `{ id, status: "LEARNING" }` | `200`, starts learning (sets `startedAt`; no progress/completion change) |
| learner | any `progress` | `403 PROGRESS_SERVER_ONLY` |
| learner | any other `status` (`COMPLETED`, `APPROVED`, …) | `403 STATUS_SERVER_ONLY` |
| admin | `status` and/or `progress` (manual completion) | `200`; every change writes an admin audit row (`COMPLETE` or `UPDATE`, entity `ENROLLMENT`, from/to/progress/learnerId) |

Known consequence: the legacy section learn page used to PATCH status/progress
for YouTube/file section courses; it now sends section beacons instead (below).

### `POST /api/learning/sections/:sectionId/progress` (legacy sections)

Body (strict JSON types, no other keys): `{ watchedDelta, positionSec?, percent?, durationSec?, ended? }`.
The learn page sends one every ~15 s while the page is visible, plus play/end
flushes; `watchedDelta` is the page's own visible-time counter since the last
beacon. The server decides everything else:

- **Kind** comes from server data. A section bound to a lesson package is
  `409 SECTION_COMPLETES_BY_PACKAGE` (QA round 4 R4-1): it completes only through
  the package's own rules below, never through beacons, `content/progress` or
  the course recompute. A section
  bound to a book is a **book** kind: it needs max(30 s, 10 s per page) of
  credited reading AND the learner's book progress on the last page.
  `quiz` sections → `409 SECTION_COMPLETES_BY_QUIZ`;
  SCORM/xAPI/TinCan assets → `409 SECTION_TRACKED_BY_XAPI`; a course bound to
  a media course → `409 USE_MEDIA_PROGRESS`; video/audio assets are **timed**;
  everything else (file, document, web page) is a **document**.
- **Credit** per beacon = `min(watchedDelta, seconds since the last accepted beacon)`,
  no tolerance, capped by the length; the first beacon only starts the clock
  (QA round 3 N6: the old +3 s per beacon credited ~1.85× wall clock). A reported
  position can only advance as far as the time credited. Parallel
  beacons use a compare-and-swap on `last_beacon_at`, so one interval is credited
  once; a beacon that keeps losing gets `409 PROGRESS_BUSY`.

### Lesson packages (QA round 3 N1/N5/N7)

`PUT /api/lesson-packages/:id/progress { currentPage, watchedDelta?, completed? }` is a
reading beacon; `completed` is ignored. The server credits the time since the
previous beacon (same no-tolerance rule) to the page the learner was on and
decides completion:

- a content page is read after **10 s** of credited time (cf. Moodle "Require view");
- each quiz question's **first** answer is recorded; retries via
  `POST /api/lesson-packages/:id/answer` still get feedback but never change the score
  (cf. Moodle's "First attempt" grading method);
- `score` = % of the package's questions whose first answer was correct;
- the package completes when every content page is read, every question is
  answered and `score ≥ 60` (cf. Moodle "Require passing grade"; SCORM 2004 keeps
  completion and success separate and leaves the rule to the content/LMS).

Completion marks the package's section completed and recomputes the course from
`learning_progress` (never forced to 100 %). Access uses the player rule:
pending, rejected or outside the learning window → `403`.
Sources: Moodle Activity completion settings (docs.moodle.org/en/Activity_completion_settings);
"How are Completion and Success Status Defined" (support.scorm.com).
- **Length** of a timed section: the asset's `metadataJson.durationSec` (seeded
  YouTube assets carry their real 1344 s); otherwise the first client length of
  at least 30 s is locked and cannot shrink.
- **Timed completion**: credited time ≥ 80 % of the length; a player that reports
  a position must also reach 95 %. A cross-origin embed (YouTube in an iframe)
  reports no position, so the credited wall-clock time is the control. With no
  known length at all: `ended` plus 120 s of credited time.
- **Document completion**: 30 s of credited visible time ("opened and read").
  The legacy page had no server rule for files; this is the chosen minimum.
- **Course**: recomputed from `learning_progress` on every beacon: completed
  non-quiz active sections over all of them (≤ 99 % until done). A course with a
  quiz section or a published quiz completes only by passing the quiz. When all
  sections are done the enrolment completes through the same path as a quiz
  pass, so the certificate goes through `issueLegacyAutoCertificate` and its
  questionnaire gate (`certificate.status` may be `QUESTIONNAIRE_REQUIRED`).
- **Access**: an active enrolment by the media rule (approved, inside the
  learning window; completed may keep learning) → otherwise `403` with
  `NOT_ENROLLED`, `PENDING_APPROVAL`, `LEARN_WINDOW_NOT_STARTED`,
  `LEARN_WINDOW_EXPIRED`. A `pending` enrolment answers `PENDING_APPROVAL`
  (P7-BUG-003). Quiz start uses the same rule (security review M5).
- **Completion with a quiz** (security review M5): a quiz pass completes the
  course only when every trackable (non-quiz) section is completed and a
  media-bound course's clips meet its rule; otherwise the pass is kept and the
  course completes when the last section does. EXAM courses, and courses whose
  only content is the quiz, complete on the pass. Rate limit 20 per minute per learner (`429 RATE_LIMITED`).

Response `200`: `{ section: { id, kind, completed, progressPercent, watchedSeconds, durationSec }, course: { progressPercent, completed, certificate } }`.

`POST /api/content/progress` (resume state written by the same page) is now
browser-reported only: it moves the resume position and in-progress state but
never completes, fails or un-completes a section or the enrolment.

### No usernames or emails (QA round 2 F15)

`GET /api/enrollments` (and the PATCH response) carry no `username` or
`email`, neither under `organization_users.users` nor in `learner`.
`learner` is `{ userId, firstName, lastName, fullName }`; `fullName` falls back
to `User <id>`.

### Rejected enrolments (QA round 2 F23)

A `rejected` enrolment cannot re-enrol itself through `POST /api/enrollments`,
QR or path start: `409 ENROLLMENT_REJECTED` until an admin resets it.
Concurrent enrolment (same user or last seat) retries serialization conflicts
up to 4 times; losers get `409 ROUND_FULL` / idempotent `ALREADY_ENROLLED`
(QR: `200 alreadyEnrolled:true`), and exhausted retries `409 ENROLLMENT_BUSY`.
A raw Prisma code (e.g. `P2034`) is never returned.

### Extra fields per item (added 2026-11-14)

| Field | Type | Meaning |
| --- | --- | --- |
| `roundName` | string \| null | the enrolment's round (`cohorts.name`) |
| `coverUrl` | string \| null | `courses.cover_image_path`, as in the catalogue |
| `mediaCourseId` | number \| null | set for media-player courses (`/courses/:id/play`) |
| `level` | string \| null | course level enum |
| `estimatedMinutes` | number \| null | course estimate |
| `media` | `{clipsDone, clipsTotal}` \| null | media courses only: this learner's completed clips out of the course's current clips |

## `POST /api/enrollments/:id/cancel`

Cancels (or withdraws a pending request for) an enrolment. Owner or admin.
Clears progress, keeps certificates, writes an audit row (`CANCEL ENROLLMENT`).

| Status | Code |
| --- | --- |
| 200 | `{success:true, enrollment:{id, courseId, status:"cancelled", progressPercent:0}}` |
| 400 | `INVALID_ID` (not a positive integer) |
| 403 | `FORBIDDEN` |
| 404 | `ENROLLMENT_NOT_FOUND` |
| 409 | `ENROLLMENT_ALREADY_CANCELLED`, `ENROLLMENT_COMPLETED`, `INVALID_ENROLLMENT_STATUS` (rejected / suspended / dropped) |
| 500 | `INTERNAL_ERROR` |

Only `enrolled`, `in_progress` and `pending` are cancellable. The row is
claimed with a conditional update, so of two concurrent cancels one gets 409.

## `GET /api/me/paths`

The caller's learning paths (draft paths and cancelled assignments excluded).

```json
{"paths":[{"id":1,"code":"P1","title":"…","level":"beginner","coverUrl":null,
  "pathStatus":"published","assignmentStatus":"in_progress","assignedAt":"…","completedAt":null,
  "requiredCourses":3,"completedRequiredCourses":1,"progressPercent":33,
  "hasCertificate":true,
  "certificate":{"status":"issued","verifyCode":"cert_…","issuedAt":"…"},
  "courses":[{"id":53,"title":"…","order":1,"required":true,"level":"all","estimatedMinutes":70,
    "coverUrl":null,"isMedia":false,"enrollmentId":51,"status":"COMPLETED","progressPercent":100,"completedAt":"…"}]}]}
```

Course `status` is the legacy status above, or `NOT_ENROLLED`. `progressPercent`
of the path is computed from required courses now, not the stored
`user_learning_paths.progress_percent`. `certificate` is null when none was
issued; a revoked one is `{status:"revoked", verifyCode:null}`.

## `GET /api/certificates`

Returns the caller's issued **course and path** certificates (admins may pass
`?userId=`), newest first, through a `select` allowlist:

```json
{"id":3,"kind":"path","enrollmentId":null,"learningPathId":1,"verifyCode":"cert_…","certificateNo":"cert_…",
 "recipientName":"…","issuedAt":"…","status":"issued","courseName":"<path title>","pathName":"<path title>",
 "userId":38,"courseId":null,"learningPath":{"id":1,"title":"…","courses":[{"id":53,"title":"…"}]}}
```

Course certificates have `kind:"course"`, `courseId`, `pathName:null`,
`learningPath:null`. Held items (see below) are
`{id:null, courseName, courseId, userId, status:"pending", reasonCode:"QUESTIONNAIRE_REQUIRED"}`.

Path certificates have no enrolment; their holder is the new
`certificates.user_id` column (migration `20261114010000`, backfilled from the
enrolment, and for enrolment-less path certificates only when exactly one
learner is assigned to the path). New path certificates are issued with
`userId` and no enrolment anchor (an anchor used to take the slot of that
course's own certificate, because `enrollment_id` is unique).

### Questionnaire hold (decision 2026-11-14)

A course certificate can be `issued` while its course has an enabled,
required questionnaire the holder has not answered (legacy completion paths
issue without the gate, or the questionnaire was attached later). Such a
certificate is **held**, consistently:

- `GET /api/certificates` lists it as `pending` / `QUESTIONNAIRE_REQUIRED`
  (not as downloadable);
- `GET /api/certificates/:code/pdf` and `/render-data` answer
  `409 QUESTIONNAIRE_REQUIRED`;
- answering the questionnaire releases it (no reissue needed).

Path certificates are never held. Public verification is unchanged.
Logic: `isHeldByQuestionnaire` in `src/lib/certificates/access.js`.
Access to PDF/render-data: admin, the holder (`userId` or the enrolment's
learner), or an instructor of the course (course certificates only). Other
learners assigned to the same path no longer get access.

## `GET /api/me/learning-time?days=7`

```json
{"timezone":"Asia/Bangkok","source":"media_playback",
 "days":[{"date":"2026-11-08","seconds":0,"minutes":0},…,{"date":"2026-11-14","seconds":725,"minutes":12}],
 "totalSeconds":725,"totalMinutes":12}
```

`days` is 1–31 (default 7), else `400 INVALID_DAYS` (field `days`). Oldest
day first, zero-filled, Bangkok calendar days (UTC+7).

**Source and accuracy.** No existing store had per-day time: `media_progress`
keeps one cumulative `watched_seconds` per clip with only a last-updated
time, `learning_progress` has no timestamps, and xAPI durations exist only
for TinCan packages (parked). So `POST /api/media/progress` now credits the
reported `watchedDelta` into the additive table `learning_time_daily`
(`user_id`, `day`, `seconds`, `last_credit_at`), in one atomic upsert:

- each credit is at most the wall-clock seconds since that learner's
  previous credit that day (parallel tabs do not add up) and at most 300 s;
- the first credit of a day is at most 60 s;
- a failed credit never fails the progress save.

It counts **media-course playback only**: section/YouTube-lesson courses,
quizzes and reading are not counted, and time before 2026-11-14 is not
known. A client can report playback it did not watch, but never more than
real elapsed time. It may slightly undercount (network jitter between saves).

## `GET /api/me/results`

One call for L5.2 (replaces 2 + N calls):

```json
{"courses":[{"enrollmentId":61,"courseId":50,"title":"Excel","isMedia":false,"status":"LEARNING",
  "progressPercent":55,"scorePercent":75,"passed":true,"studyMinutes":15,"studyMinutesSource":"lesson_position",
  "estimatedMinutes":90,"startedAt":"…","completedAt":null,"lastActivityAt":null}],
 "totals":{"courses":3,"completed":1,"inProgress":1,"studyMinutes":24,"studyMinutesComplete":false}}
```

- `scorePercent`: best submitted quiz attempt (passed first), else the best
  graded lesson score; `null` when nothing is graded.
- `studyMinutes`: media courses = reported playback per clip, each clip capped
  at 2× its length (`media_playback`); section courses = sum of the furthest
  playback position of each lesson, an approximation (`lesson_position`);
  `null` when not measurable — never an estimate.
- `status` is the legacy status above. At most 500 enrolments.

## QR enrolment (L6.x)

- The QR / link encodes `${APP_URL}/enroll/qr/confirm?t=<token>` (round QR
  `POST /api/admin/courses/:id/rounds/:roundId/qr` returns `{token, path, url,
  expiresInSeconds}`; legacy `POST /api/enrollments/qr-token` returns the
  confirm path too).
- `GET /enroll/qr?t=` (old links) only redirects 307 to the confirm page and
  never writes.
- The confirm page is read-only; the learner confirms with:

```
POST /api/enroll/qr
Content-Type: application/json
(credentials: same-origin; the browser sends Origin / Sec-Fetch-Site)

{"token":"<t from the confirm page URL>","cohortId":46}
```

Success `200`:
`{"ok":true,"alreadyEnrolled":false,"status":"enrolled"|"pending","courseId":46,"enrollmentId":90,"redirectTo":"/courses/46/learn?launch=1&fromQr=1"}`
(`redirectTo` is `/courses/:id?pendingApproval=1&fromQr=1` when pending). A
repeat confirm is idempotent: `200` with `alreadyEnrolled:true`.

| Status | Code |
| --- | --- |
| 400 | `INVALID_QR_TOKEN` (expired, forged, wrong kind, or the round is not the token's course), `INVALID_JSON` |
| 401 | session required (proxy) |
| 403 | `CROSS_SITE_REQUEST` (Origin not this app, or no Origin and `Sec-Fetch-Site` ≠ `same-origin`), `GROUP_RESTRICTED`, `USER_INACTIVE`, `ENROLLMENT_SUSPENDED` |
| 409 | `ROUND_FULL`, `REGISTRATION_CLOSED`, `ROUND_INACTIVE`, `COURSE_INACTIVE`, `PREREQUISITES_MISSING`, `LEARN_WINDOW_EXPIRED`, `ALREADY_ENROLLED`, `INVALID_ENROLLMENT_STATUS`, `ENROLLMENT_REJECTED`, `ENROLLMENT_BUSY` |
| 415 | not JSON |
| 429 | `RATE_LIMITED` (20 per 10 min per user) |
| 500 | `INTERNAL_ERROR` |

A `qr-enroll` course token without `sectionId` checks whether the course has
rounds in the caller's organisation. If it does, `cohortId` is required:
`409 ROUND_REQUIRED` includes `{rounds:[{id,name,startAt,endAt,available}]}`.
The selected id must belong to that course and organisation (`400 INVALID_ROUND`)
and is enrolled through the same authoring-round transaction as a signed round
QR. Repeating a successful confirmation remains idempotent; all successful QR
mutations are audited as `QR_ENROLL`.

### Organisation enrolment work table (`GET /api/enrollments?scope=all`)

With `scope=all` (and no `userId`), the route returns
`{items,page,pageSize,total}` rather than the learner's legacy array. It applies
server-side `courseId?`, `roundId?`, DB `status?`, literal `q?`, `page` and
`pageSize` (1–100); the page is ordered newest enrolment first. Invalid filter
values use Thai coded errors (`INVALID_PAGE`, `INVALID_PAGE_SIZE`,
`INVALID_COURSE`, `INVALID_ROUND`, `INVALID_STATUS`, `INVALID_QUERY`). An
instructor gets only rows whose `Course.createdById` is the session user at the
database predicate, even with `scope=all`.

## `GET /api/my-learning-summary`

No longer writes an audit row per read (decision 2026-11-14): it is the
learner reading their own data on every dashboard view, and no compliance
rule in the repo requires read audits. Summary requests made through the AI
chat (`/api/chat`) are still audited, because they pass the data to the AI
provider.
