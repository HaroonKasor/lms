# Spec: course authoring and rounds (backend)

This flow follows the owner's reference LMS: behaviour and logic only, rebuilt from scratch. The owner chose to follow it "almost entirely", with the deviations listed at the end, and with **no training-budget fields**.

## Core model
- **A course is a template:** identity and content.
- **A round is what a learner joins.** Rounds use the existing `cohorts` table. The round holds the dates, seat cap, approval, certificate behaviour and group restriction.
- **Course types:** exactly one per course.
  - `MEDIA`: bound to one MediaCourse
  - `EXAM`: bound to a question-bank category; each round picks its exam
  - `CLASSROOM`: onsite, no content binding
  - `TINCAN`: exists, but is offered only when TinCan is enabled (see the foundation docs); otherwise the UI shows it disabled
- **Switching type:**
  - Switching clears the bindings of the other types.
  - A course cannot switch INTO or OUT OF `EXAM` after creation.
  - The EXAM category is locked once saved.

## Course fields
- **Step 1, basics** (required unless noted):
  - type
  - the binding for that type
  - code: up to 100 characters, **unique per organisation** (deviation)
  - category (must exist)
  - name in Thai and in English: each up to 255 characters
  - cover image: optional; png, jpg or webp; up to 4 MB; stored outside public/
- **Step 2, content:**
  - description: rich text, required, sanitised server-side. Stored and returned as safe HTML; see **Rich-text API contract** below.
  - instructors: at least 1, chosen from users with an instructor or admin role
  - prerequisite courses: optional, and a course cannot list itself
- **Step 2, assessment:**
  - optional pre-test and post-test, each pointing at a quiz or exam set
  - optional questionnaire: when the toggle is on, a survey id is required
- **Step 2, registration** (informational only; the round values are the ones enforced):
  - register anytime, or start and end dates
  - duration in minutes
  - max learners, or unlimited
  - lesson count
- **Step 2, publishing**, with NO defaults (the admin must choose):
  - status `active|inactive`
  - visibility `public|hidden`
  - approval `auto|admin`
  - certificate `issue|none`
    - when `issue`: `autoApproveCertificate` and `allowPrint` are required, and a template is optional
    - `EXAM` courses force the certificate off
- **Save draft** (deviation): allowed with step 1 valid only. It stores status `inactive` and visibility `hidden`, and skips the publishing-choice validation. A full save validates everything.
- **Partial update:** on PATCH, a missing key means "unchanged". Test, questionnaire and grade-band payloads are only re-validated when sent.

## Pre-test and post-test settings
- exam set, re-validated against our question bank when sent
- attempts: post-test only; the pre-test is fixed at 1
- time limit 1–1440 minutes
- warning time 0–1440 minutes, and less than the time limit
- pass mark 0–100
- switches: showAnswers, showFeedback, shuffleQuestions, shuffleAnswers
- **Post-test grade bands** (optional list):
  - the first band starts at 0
  - each next band starts at the previous max + 1
  - min ≤ max ≤ 100
  - names are unique and 1–191 characters
  - gaps up to 100 are allowed and returned as `uncovered`

## Rounds (`cohorts`)
- **Fields:**
  - code: up to 100 characters, unique per course (deviation)
  - name: up to 255 characters
  - detail: rich text, required
  - registration: anytime, or a start date and an optional end date (date only)
  - learning: anytime, or a start datetime and an optional end datetime
  - maxLearners > 0, or unlimited
  - status, visibility, approval and certificate fields: required, the same as the course. When a stored value is missing, fall back to the course's value.
  - group restriction: optional list of group ids; empty means everyone
- **EXAM rounds:**
  - exam set: required
  - time limit 1–1440, warning less than the time limit, questions per row 1–20, pass mark 0–100, plus the four switches
  - The exam set is **locked once any learner has started, finished or failed it, or has a result.**
- **The server validates** end ≥ start for both periods (deviation).
- **Editing:** every field stays editable except the locked exam set. Date changes do NOT affect learners who are already approved, because their dates were copied at approval.

## Enrolment (checked in this order, returning the first failure as a coded error)
1. the course is active: `COURSE_INACTIVE`
2. the round is active: `ROUND_INACTIVE`
3. within the registration window, or anytime: `REGISTRATION_CLOSED`
4. the user is active: `USER_INACTIVE`
5. the group restriction is met: `GROUP_RESTRICTED`
6. all prerequisites are completed: `PREREQUISITES_MISSING`, with a list of the missing courses
7. not already enrolled in this course: `ALREADY_ENROLLED`
8. a seat is available: `ROUND_FULL`

The seat check runs in a transaction or row lock, so the last seat cannot be taken twice. Then:
- **auto approval:** approve, copy the round's learning dates into the enrolment, and send the approval email
- **admin approval:** store as `pending`; an admin approves or rejects. Approving copies the dates and sends the email.

The existing cancel rule from `design-gaps.md` stays: cancelling deletes progress and keeps certificates.

## Learner catalogue visibility
A course appears in the public catalogue only when the course is active and public, its category is active, and it has at least one round that is active and public. The course-detail API lists those rounds. This is a deviation: the reference catalogue lists one entry per round, but ours lists courses and picks the round on the detail page.

## Deleting, hiding and duplicating
- **Delete a course:** refused (`409 COURSE_HAS_ENROLMENTS`) while any enrolment that is not `cancelled` exists, or while a cancelled enrolment still holds a certificate. Cancelled-only enrolments do not block (QA round 4 R4-10, same rule as rounds): `enrollments.course_id` is required and cascades, so they cannot be detached; they are deleted in the same transaction as the course (their progress, attempts and xAPI rows cascade with them) and archived as a snapshot (id, user, round, enrolled at, reason; first 500) in the course `DELETE` audit entry, with the full count. Courses with questionnaire answers are refused with `409 COURSE_HAS_RESPONSES` (the answers are kept). The count is re-checked inside the transaction.
- **Delete a round:** refused while it has enrolments.
- **Hiding or deactivating** a course or round blocks new enrolment and catalogue listing only. Existing enrolments are untouched.
- No archive and no duplicate (matching the reference).

## Certificates
- Eligibility and auto-approval are read from the ROUND.
- On completion, create a certificate request:
  - with auto-approve: issue immediately
  - otherwise: it waits in an admin approval queue (list, approve, reject)
- `EXAM` courses never issue certificates.
- **One decision for every completion path (P7-BUG-004):** section beacons (document, video, book), lesson packages, quiz passes (legacy and attempt flow), the media player, xAPI and the questionnaire release all call `src/lib/course-authoring/completion-certificate.js`. An authored course (`authoringType` set and a course or round `authoringCertificate`) follows the round rules above; only a course with no authoring settings falls back to the legacy `has_certificate` / `certificate_mode` columns and the per-section settings. The questionnaire gate and the approval queue apply as before. The legacy columns are not backfilled; course listings that still show a certificate badge from them are display-only.

## Round learners screen (admin API)
- Lists learners with their status (`not_started`, `learning`, `completed`, `failed`, `suspended`), progress and last activity. Paginated, so the UI can poll every 10 s.
- **Enrolment QR/link per round:** a signed token with a server-set expiry (`ROUND_QR_TTL_HOURS`), which can be regenerated. Opening it goes through the same enrolment checks.
- **EXAM rounds:** reset a learner's exam, pre-test or post-test result, with a confirm. The reset is audit-logged.

## Permissions
- **Admins:** everything.
- **Instructors** with the course-management capability: they can create courses. They list, edit, delete and add rounds ONLY for courses THEY created. Being listed as a course instructor does not grant edit rights.
- **Certificate templates and media courses:** the same "own only" rule for instructors.
- **Every write** is audit-logged through the existing audit helper.

## API
Use admin route handlers under `src/app/api/admin/courses/**`. Follow the repo patterns, and reuse the existing course routes where possible.
- course CRUD, plus save-draft
- rounds CRUD
- round learners
- round QR
- exam result reset
- the certificate approval queue

Errors return `{error:{code,message,field?}}`. Return a `field` key whenever a field caused the error, so the UI can jump to it.

## Rich-text API contract (2026-11-14)

- `description` remains the backward-compatible **sanitised HTML** field. APIs also return `descriptionHtml` (the same sanitised HTML) and `descriptionPlainText` (tags removed and whitespace collapsed). Rich-text is sanitised again on every write, including the legacy `/api/courses` create/update path; historic rows are sanitised on read.
- The HTML allowlist is deliberately small: `p`, `br`, `strong`, `em`, `u`, `s`, `ul`, `ol`, `li`, `blockquote`, `h1`–`h4`, `a`, `img`, `pre`, `code`, `hr`, and `span`. Permitted attributes are `a[href,target,rel]`, `img[src,alt,width,height]`, and `span[class]`. Links allow `http`, `https`, and `mailto`; images allow only `http` and `https`; links receive `rel="noopener noreferrer"`. Scripts, event attributes, styles, embeds, data URLs and unknown markup are removed.
- `learningOutcomes` / “สิ่งที่จะได้เรียนรู้” is a list of up to eight plain-text bullets (120 characters each). HTML submitted in a bullet is converted to text; it is never a rich-text sink.
- **Frontend rendering:** rich display surfaces may render only `descriptionHtml` through the existing reviewed HTML renderer. Text-only cards, metadata, search, native text nodes and the current learner detail page must render `descriptionPlainText` (or plain `learningOutcomes`) — never raw `description` with `{value}`. Do not re-sanitise then mutate the trusted HTML string in the browser.
- This follows [OWASP’s HTML-sanitisation guidance](https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html): author-authored HTML needs a maintained allowlist sanitizer, and transformed output must not subsequently be mutated.

## Deviations from the reference (owner-approved: "almost entirely")
- course code unique per organisation, and round code unique per course
- server-side date validation
- concurrency-safe seat check
- save draft
- no training budget
- the catalogue lists courses, not rounds
- no TinCan unless it is enabled

## Tests (Jest)
- type switching and clearing, plus the EXAM lock
- no-default publishing validation versus save-draft
- grade-band rules
- partial PATCH semantics
- the enrolment check order: each error code in sequence
- the last-seat race
- copying dates at approval, and later date edits not affecting existing learners
- the exam-set lock after the first attempt
- delete refusals
- the catalogue visibility rule
- certificate auto versus admin approval, and no certificate for EXAM
- instructor "own only" rules on list, edit and delete
- QR token expiry and regeneration
- result reset is audit-logged

## Admin API changes (2026-11-14, 4b/4c)

- **Course list** `GET /api/admin/courses`: every course now has `enrollmentCount` (all but cancelled/rejected) and `learnerCount` (enrolled, in progress, completed). Optional `q`, `status=active|inactive`, `type=MEDIA|EXAM|CLASSROOM|TINCAN`, `category`, `sort=newest|oldest|title`; with `page`/`pageSize` the answer adds `page`, `pageSize`, `total`. Without them the old shape is unchanged.
- **Create / draft**: `organization_id` is set (was a 500 for every create). `saveDraft` on a live course → `409 COURSE_NOT_DRAFT`; a draft keeps approval/certificate choices but stays inactive + hidden. `COURSE_CODE_EXISTS` is `409`.
- **Field codes**: pre/post-test errors are `preTest.<field>` / `postTest.<field>` (including `postTest.gradeBands`, `postTest.examSetId`).
- **Canonical bindings**: the questionnaire is bound by `questionnaireId` (`PUT /api/admin/courses/:id/questionnaire`) and the certificate template by `certificateTemplateId` (`PUT /api/admin/courses/:id/certificate-template`). The legacy `questionnaire.surveyId` and course/round `certificateTemplateKey` body fields are ignored on write (no error); stored values are still returned. Rounds have no template of their own: issuing uses the course template.
- **Instructor options** `GET /api/admin/courses/instructor-options`: admins get active instructors and admins, an instructor gets themselves; `{ id, displayName }` only.
- **Exam sets** `GET /api/admin/question-bank/exam-sets`: bank-backed quizzes the caller may bind (instructors: their own courses), with `questionCount`. Creating a bank quiz for a course with no section creates an assessment section (`sectionType: quiz`, not public) in the same transaction.
- **Covers**: uploads are checked by magic bytes and served by `GET /api/course-covers/:org/:file` only when a course references them (sniffed type, `nosniff`, immutable cache). `coverUrl` everywhere is built by `coverUrlFor()`; a course may only store an uploaded cover or a bundled `/images/*` path. `node scripts/cleanup-cover-orphans.mjs [--apply] [--min-age-hours=24]` removes uploads no course uses (dry run by default).
- **Rounds**: `seatsTaken` (enrolled, in progress, pending) on round reads. Cancelled enrolments do not block deleting a round; they are detached (`cohort_id` cleared). EXAM rounds may set `exam.attempts` (1–100).
- **Round learners** `GET .../rounds/:roundId/learners`: real statuses (`pending`, `rejected`, `cancelled`, `suspended`, `completed`, `failed`, `learning`, `not_started`), `statusReason`, `q` and `status` filters, `scores: { exam, preTest, postTest }` (best submitted).
- **Results reset** checks enrolment ∈ round ∈ course ∈ caller scope and that the exam set belongs to this round/course (`404 ENROLLMENT_NOT_FOUND` / `EXAM_SET_NOT_FOUND`); audited with learner and attempts deleted.
- **Enrolment status** `PATCH /api/admin/enrollments/status { ids, status, reason? }`: every change audited; `reason` (≤ 500) stored and shown to the learner (`statusReason` in `GET /api/enrollments`). The owning instructor may approve/reject pending requests in their own courses. The response has `skipped:[{id,from,reason}]`, where `reason` is `INVALID_TRANSITION` or `INSTRUCTOR_PENDING_ONLY`. Certificate requests accept a `reason` on reject too.
- **Learner certificates** `GET /api/certificates`: in addition to issued certificates and questionnaire holds, the caller receives only their own certificate requests: pending `{status:'pending',reasonCode:'APPROVAL_REQUIRED',courseId,courseName,requestedAt}` and rejected `{status:'rejected',reasonCode:'APPROVAL_REJECTED',courseId,courseName,reason}`. Reviewer identity/timestamps are not returned.
- **Upcoming work** `GET /api/me/upcoming`: returns only the caller’s published, not-yet-passed quizzes in `enrolled`/`in_progress` enrolments that have a future `learningEndAt`: `{kind:'exam'|'course',courseId,quizId,title,dueAt,attemptsLeft}`. `kind` is `exam` for an EXAM course; `attemptsLeft` respects the round override. Questions and answers are never read or returned.
- **Prerequisites** `POST /api/enrollments` returns `409 {error:{code:'PREREQUISITES_MISSING',message},missingCourses:[{id,title}]}`; no complete course row or legacy `name` alias is exposed.
- **Completion transition:** `PATCH /api/admin/enrollments/status` intentionally does **not** accept `completed`. Completion remains server-derived from learning/assessment; administrators can use the existing audited `/api/enrollments` completion path where policy allows. Question-bank `DELETE /api/admin/question-bank/quizzes/:quizId` is the audited archive cleanup path and refuses a quiz with attempts (`QUIZ_IN_USE`).
- **Batch** `POST /api/enrollments/batch { courseId, cohortId, userKeys, dryRun }`: exact username/email, each row through the round rules; `dryRun` runs the same rules in a rolled-back transaction, including `GROUP_RESTRICTED` checks. Without `cohortId` the legacy admin batch is unchanged.
- **QR**: every mint is audited; `POST .../rounds/:roundId/qr { regenerate: true }` ("สร้างใหม่") bumps the round's `qr_token_version`, revoking older links. The UI should mint only when asked. The course QR route now checks course ownership.
- **Enrolment candidates** `GET /api/admin/courses/:id/enrolment-candidates?q&groupId&state&page&pageSize`: active users with their groups and enrolment state (`none` or a learner status); `groupId` is applied before pagination and no email is returned.
- **Instructor enrolment read** `GET /api/enrollments`: instructors read only enrolments whose `Course.createdById` equals their session user id. Optional `userId` narrows inside that server-side predicate; the proxy permits GET only.
- **Categories** `/api/categories`: `sortOrder`, `courseCount`, `description` (moved from the `__map__/category-detail` rows, backfilled); PUT is partial; Thai names get a unique `CAT-xxxxxx` code; coded errors (`CATEGORY_IN_USE`, `CATEGORY_HAS_CHILDREN`, `CATEGORY_CODE_EXISTS`, …); `PUT /api/categories/reorder { ids }`.
