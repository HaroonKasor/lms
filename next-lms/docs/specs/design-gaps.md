# Spec: fill data-model gaps for the redesign (backend)

The redesigned pages show data that the schema does not hold yet. Add it with **additive** changes only:
- new nullable columns, new tables, and new enum values
- no drops, no type narrowing, no data loss

Existing courses must keep working with every new field empty. Before adding a column, check whether the value already lives somewhere else (for example `__map__` rows in `LearningAsset` via `src/lib/compat-db.js`, or `metadataJson`). If it does, move reads and writes to the new column and write a one-off backfill script (dry-run by default, `--apply` to write).

## 1. Course detail page
- **`Course`:**
  - `description` (TEXT): find where it is stored today and migrate it
  - `outcomeLine` (VARCHAR 160): "เรียนจบแล้วทำอะไรได้"
  - `learningOutcomes` (JSON string array, max 8 items, each at most 120 chars)
  - `language` (VARCHAR 8, default `th`)
  - `requiresApproval` (BOOL, default false)
  - `estimatedMinutes` (INT, nullable): if null, compute it from the lessons
- **Lesson-level preview:** `Section.isPreview` (BOOL, default false). A preview lesson can be played without enrolling. The stream and content routes must allow it for anonymous or non-enrolled users, and only for that lesson.
- **Public course API** (`GET /api/courses/[id]` or the existing equivalent) returns:
  - the new fields
  - `ratingAvg` and `ratingCount`, from public `course_reviews` only
  - `learnerCount`
  - the curriculum (chapters and lessons with duration and `isPreview`)
  - instructors (name, avatar, bio, expertise)
  - the paths that contain the course
  - the open rounds (see 2)

## 2. Rounds (รอบเรียน) and enrolment
- Use the existing `cohorts` table as rounds. Add:
  - `registration_start` / `registration_end` (DATETIME, nullable; both null means "เปิดตลอด")
  - `max_learners` (INT, nullable; null means unlimited)

  `start_at` / `end_at` stay the learning period, where null means unlimited.
- **Enrolment states:** add the enum values `pending` and `rejected` to `enrollments_status`. Keep the existing values.
  - **Flow:** enrol → `enrolled`, or `pending` when the course has `requiresApproval`. An admin approves (`enrolled`) or rejects (`rejected`).
  - **Guards:**
    - The round must be inside its registration window and must not be full. Count `enrolled`, `in_progress` and `pending`. Return 409 `ROUND_FULL` or `REGISTRATION_CLOSED`.
    - Check under a transaction or row lock, so two requests cannot both take the last seat.
- **Cancel enrolment (owner decision):**
  - It DELETES that enrolment's `learning_progress`, `quiz_attempts`, media progress for the course, and xAPI registrations, in ONE transaction.
  - The enrolment becomes `cancelled`. Re-enrolling starts from zero.
  - Issued `certificates` stay valid and are not deleted.
  - Write an audit-log entry using the existing audit mechanism.
- **Learner status (admin):** suspend and restore.
  - Add the enum value `suspended` to `enrollments_status` if it is not there.
  - A suspended learner cannot open lessons, and gets 403 `ENROLLMENT_SUSPENDED`.
  - Bulk endpoints accept up to 200 ids.

## 3. Quiz attempts
- `Quiz.maxAttempts` (INT, nullable; null means unlimited).
- Submitting beyond the limit returns 409 `ATTEMPTS_EXHAUSTED`.
- Time-out auto-submit: the server rejects answers received after `startedAt + timeLimit + 30s` grace. Add `QuizAttempt.startedAt` if it is missing, and mark the attempt `timedOut` (BOOL).
- The result API returns `attemptsUsed` and `attemptsLeft`.

## 4. Instructor profile
- `UserProfile`:
  - `bio` (TEXT, at most 600 chars)
  - `expertise` (JSON string array, max 6)
  - `headline` (VARCHAR 120)
- `GET /api/instructors/[id]` (public) returns the profile, published courses, course count and learner count. It must not include email or phone.

## 5. Learning paths
- `learning_paths`:
  - `level` (reuse the `courses_level` values)
  - `audience` (VARCHAR 160)
  - `cover_path` (nullable)
  - `has_certificate` (BOOL, default false)
  - `outcome_line` (VARCHAR 160)
- **Path certificate:** when a user completes every `is_required` course in a path with `has_certificate`, issue a certificate. Add a nullable `learningPathId` to `Certificate`, and make `enrollmentId` nullable if needed, using an additive migration. It gets its own `verifyCode`. Use the same verify endpoint.
- **Public APIs:**
  - `GET /api/paths`, filterable by category or level
  - `GET /api/paths/[id]`
  - `POST /api/paths/[id]/start`: enrols the user into the first course, or all courses, following the existing `user_learning_paths` table

## 6. Dependencies
- Upgrade `nodemailer` to the current major version that fixes the high advisory.
- Keep the mailer wrapper's interface unchanged, and add a unit test that mocks the transport.
- Re-run `npm audit --omit=dev`, and record what remains.

## Tests (Jest)
- the registration window and full-round guard, including two concurrent enrolments for the last seat (simulate with the transaction helper or a mocked repository)
- pending, approve and reject
- cancel deletes progress but keeps the certificate
- suspend blocks lessons
- `maxAttempts` and the time-out grace
- preview-lesson access for anonymous users, while non-preview lessons are denied
- rating aggregates count public reviews only
- the instructor API never returns private fields
- the path certificate is issued exactly once
- every backfill script runs as a dry run by default
## Course detail and enrolment API fixes

- Unlimited rounds persist `max_learners = NULL`; empty legacy values are also
  treated as unlimited. Authoring rejects `0`, because the course-authoring
  contract requires a positive cap or unlimited.
- Public course detail now returns the catalogue cover URL, `mediaCourseId`,
  public prerequisites, curriculum chapters and durations when media metadata
  provides them, plus per-round approval mode, seat totals/taken and the
  registration/learning windows. Reserved seats are `enrolled`,
  `in_progress`, and `pending`; completed, cancelled and rejected records do
  not count.
- Learner enrolment and my-course queries use explicit Prisma selects. A
  caller's own email remains available where the legacy learner contract uses
  it; password hashes and other private user columns are never selected.
