# Phase 6 — native lesson packages API contract

All errors use `{error:{code,message}}` with Thai messages. Markdown is stored after conservative sanitisation; raw HTML is removed. Correct answers are never selected, serialised, or returned by learner endpoints.

## Learner

* `GET /api/lesson-packages/:id` requires an active course enrolment and returns published package pages, progress, and quiz options only.
* `GET /api/lesson-packages/:id/images/:imageRef` serves a package image only to an actively enrolled learner, the creating instructor, or an administrator. `imageRef` must be a UUID filename that is actually referenced by that package. The response magic-validates PNG/JPEG/WebP before sending `Content-Type`, uses `X-Content-Type-Options: nosniff`, and is `Cache-Control: private`.
* `POST /api/lesson-packages/:id/answer` accepts `{pageId:number,answers:Record<questionId,string[]>}` (the `answer` shortcut is accepted only for a one-question page); it grades server-side and returns `{correct,feedback,score}` only.
* `PUT /api/lesson-packages/:id/progress` accepts `{currentPage:number,completed:boolean}`. Completing a package projects an upsert into `learning_progress` for its bound section, and updates the enrolment progress.

## Admin

`/api/admin/lesson-packages` lists/creates packages. `/api/admin/lesson-packages/:id` reads, patches or deletes a draft. `/pages` creates pages; `/pages/:pageId` patches/deletes pages; `/reorder` accepts `{pageIds:number[]}`. `/publish` returns `{package,checklist}` and only publishes a package whose validation has `valid:true`.

Validation checklist: one or more pages, each content page has Markdown, each quiz has one or more questions, each question has legal options and at least one correct answer. Publishing increments `version`. Existing learner progress remains; new edits do not rewrite it, and a learner’s saved `currentPage` is clamped to the new page count.

Only administrators or the creating instructor may author a package. Every mutation is audited. Lesson-package image upload is reserved for private image refs and has the same PNG/JPEG/WebP magic and 5 MB limit as covers. Multipart uploads are boundary-parsed directly to a temporary file; per-part and aggregate limits are enforced before all request bytes are read, so neither a PDF nor an image is materialised as a whole request-body buffer.

## Section association and proxy

`sections.lesson_package_id` and `sections.book_id` are additive nullable foreign keys, allowing both a native package and companion book in one course section.

Add `/api/admin/lesson-packages` and `/api/admin/lesson-packages/**` to the instructor-admin allow-prefix list; route code enforces ownership.

## QA round 3 changes (2026-11-14)

- **Completion is server-derived (N1/N7):** see phase2-learner.md "Lesson packages": 10 s of credited reading per content page, first answers only for the score, pass at 60 %; the client `completed` flag is ignored; completion recomputes the course (never forced to 100 %).
- **Access (N5):** learner package, answer, progress and image reads use the player rule (pending, rejected or outside the window → `403`).
- **Markdown sanitiser (N11):** HTML is removed with `sanitize-html` and an empty allowlist (htmlparser2 repairs unclosed tags; `script`/`style` contents are dropped). Link, image and reference targets keep only relative paths, `#anchors` and `http`/`https`/`mailto`; every other scheme (`javascript:`, `data:`, `vbscript:`, `file:` …) becomes `#`, also when written with entities, percent-encoding or embedded whitespace. The renderer must still not allow raw HTML. Sources: OWASP XSS Prevention Cheat Sheet (allow-list http/https URLs; use a maintained sanitiser); sanitize-html README (allowedTags, nonTextTags, htmlparser2).
- Bad package/page ids are `404`, never `500` (N10).

## Phase 6 backend gaps (2026-11-14)

### Draft vs published content (gap 5)

Learners read an **immutable copy taken at publish time** (`lesson_packages.published_snapshot`: title, pages, questions with the answer key). Authors edit the live tables (the draft), and edits reach learners only when the package is published again. This follows how established tools treat live content:

- Articulate Rise: a published course in an LMS is a separate copy that is not updated until it is republished and replaced (Articulate community, "Why can't we make changes to Rise and the changes reflect on LMS", community.articulate.com/discussions/rise-360/why-can-t-we-make-changes-to-rise-and-the-changes-reflect-on-lms).
- Moodle question versions: editing creates a new version; new attempts see it, while existing attempts keep the version they started with (University of Wollongong Moodle guide, ltc.uow.edu.au/hub/article/question-bank; Elon University "Question Versioning" KB).

How it works:

- **Publish** (`POST .../publish`): runs the checklist, copies the draft into a new snapshot, `version + 1`, sets `publishedAt`, clears `editedAfterPublish`.
- **Unpublish** (`POST .../unpublish`): back to `draft` and hidden from learners. The snapshot is dropped; learner progress rows are kept.
  - Refused with `409 PACKAGE_IN_USE` (and `usage`) while an **active** course section uses it, because learners of that course could no longer complete the section.
  - Refused with `409 PACKAGE_NOT_PUBLISHED` when the package is already a draft.
- **Edits** to a published package (title, page add/edit/delete, reorder) set `editedAfterPublish: true`.
  - A package published before snapshots existed has its pre-edit content frozen as the snapshot at its first edit, so nothing goes live by accident.
- **Stable ids.** `PATCH .../pages/:pageId` updates questions sent with their `id` in place; questions without an `id` are new, and questions of the page missing from the body are removed. An `id` that is not a question of that page, or a repeated id, is `400 INVALID_QUIZ`. The response adds `questionIds` in order. Page ids never change on edit. Learners' reading time (per page id) and first answers (per question id) therefore carry over to the next published version.
  - A deleted then re-added page or question is new: unread or unanswered.
  - An already-completed package stays completed.
  - A first answer keeps the correctness it had when it was given, even if the key changes later, like Moodle attempts keeping their version.
- **Grading, completion and images** (answer, progress, image reads) use the published copy. Authors see both draft and published images; learners only published ones.

### Delete and usage (gaps 3/4)

- `GET /api/admin/lesson-packages` items add `updatedAt` (bumped by every page edit), `publishedAt`, `editedAfterPublish` and `usageCount`.
- `GET /api/admin/lesson-packages/:id` returns plain JSON (numeric ids) with the draft pages and answer keys, plus `publishedAt`, `editedAfterPublish` and `usage: [{courseId, courseTitle, sectionId, sectionTitle, active}]`.
- `DELETE` deletes **only an unbound draft**, as before:
  - bound to any section → `409 PACKAGE_IN_USE` with `usage`;
  - published → `409 PACKAGE_PUBLISHED` (unpublish first).

### Learner reading state and tab close (gap 7)

- `GET /api/lesson-packages/:id` → `progress` is `null` until the first beacon or answer. Otherwise it is `{currentPage, completed, score, contentRead, questionsAnswered, questionCount, updatedAt, pages: [{pageId, type:'content', read, readSeconds} | {pageId, type:'quiz', answered}]}`. `readSeconds` is capped at the 10 s needed. The progress PUT and POST return the same `progress` object.
- `POST /api/lesson-packages/:id/progress` is the same beacon for `navigator.sendBeacon(url, JSON.stringify(body))` on tab close:
  - body sent as `text/plain` or `application/json`, max 4 KB;
  - same strict body, credit rules and rate limit as `PUT`;
  - **same-origin only** (`403 CROSS_SITE_REQUEST`);
  - any other content type → `415`.
- `fetch(url, {method:'PUT', keepalive:true, headers:{'content-type':'application/json'}})` also works.

### Markdown storage (gap 6)

- Markdown is stored as **plain characters**. `a & b < c` is stored as typed, never as `&amp;` / `&lt;`, so clients render it as text without decoding.
- HTML is still removed structurally: `sanitize-html` (empty allowlist) and entity decoding repeat until the text is stable. An entity-written tag such as `&lt;script&gt;` is therefore removed as a tag, and the stored text never contains a parseable HTML tag.
- Link, image and reference-definition targets keep the scheme allowlist (QA rounds 3/4).
- Existing rows: `node scripts/phase6-data-fixes.mjs [--apply]` (dry run by default) re-sanitises draft pages and snapshots. On this database it rewrote 1 page. The FE's entity decoding is no longer needed (harmless for old data).

### Disk hygiene (gap 8)

`node scripts/cleanup-phase6-files.mjs [--apply] [--min-age-hours=24] [--deleted-days=30]` (dry run by default) lists, and with `--apply` deletes:

- files in the private book store referenced by no book and no package (draft pages or published snapshots);
- the PDF and cover of books soft-deleted more than `--deleted-days` ago;
- stale `.upload-*` staging folders.

Only entries older than `--min-age-hours` are touched, because a package image is unreferenced until its page is saved.

### Instructor access (gap 9)

The rule stays as specified above: administrators manage all packages and books, and **instructors manage their own** (`createdById`). The proxy already allows `/api/admin/lesson-packages`, `/api/admin/books`, `/admin-dashboard/builder` and `/admin-dashboard/e-publication` for instructors. The FE should:

- show the builder and e-publication nav items to STAFF;
- guard `e-publication/layout.js` with `requireStaff` instead of `requireAdminOnlyAccess`.

### Course companions for the player (gap 1)

`GET /api/courses/:id/companions` replaces the player's direct-Prisma stopgap (`src/components/player/companions.js`).

- **Learners** need an enrolment the player accepts (same rule as sections and packages): `403 NOT_ENROLLED` / `PENDING_APPROVAL` / `LEARN_WINDOW_NOT_STARTED` / `LEARN_WINDOW_EXPIRED` / `NOT_ACTIVE` otherwise.
- **Admins and the course's own or assigned instructors** preview, with `preview: true` and `progress: null`.
- A bad, missing or deleted course → `404 COURSE_NOT_FOUND`.

```json
{
  "courseId": 46,
  "preview": false,
  "packages": [
    { "id": 5, "title": "บทเรียน", "pageCount": 3, "sectionId": 460, "order": 2,
      "progress": { "currentPage": 2, "completed": false, "score": 50 } }
  ],
  "books": [
    { "id": 9, "title": "คู่มือ", "pageCount": 12, "sectionId": 461, "order": 3,
      "progress": { "lastPage": 12, "completed": false } },
    { "id": 11, "title": "เสริม", "pageCount": 4, "sectionId": null, "order": null,
      "progress": { "lastPage": 4, "completed": true } }
  ]
}
```

- **Packages:** published, non-deleted, owned by the course, bound to an active section. `title` and `pageCount` are those of the published version.
- **Books:** published, non-hidden, with a PDF, bound to an active section or to the course (`book_courses`, then `sectionId`/`order` are null).
- **Completion:**
  - a section book completes by the section rule (reading time + last page);
  - a course-level book completes on reaching its last page;
  - `lastPage` is null before the first read.
- At most 50 sections and 50 course-level books are read.
