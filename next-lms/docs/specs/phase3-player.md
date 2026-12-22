# Phase 3 player contract

## Who may play

Media endpoints (player, progress, stream, chat with a media course) admit admins and instructors, or a learner with an **active enrolment** in the course bound to the media course (`Course.mediaCourseId` is unique, so there is one such course). An optional `courseId` (query on the player, body field on progress) must be that course. Implemented by `findActiveMediaEnrollment` in `src/lib/media/access.js` (2026-11-14):

| DB `enrollments.status` | Legacy status (`/api/enrollments`) | Can play? |
| --- | --- | --- |
| `in_progress` | `APPROVED` before progress, then `LEARNING` | yes, inside the learning window |
| `enrolled` | `APPROVED` (or `PENDING` when the course's legacy auto-approve is off) | yes inside the window, unless legacy `PENDING` → `403 PENDING_APPROVAL` |
| `completed` | `COMPLETED` | yes, also after the window (re-watching) |
| `pending` | `PENDING` | no (`403 FORBIDDEN`) |
| `rejected`, `suspended`, `cancelled`, `dropped` | `REJECTED`, `SUSPENDED`, `CANCELLED`, `FAILED` | no (`403 FORBIDDEN`) |

Anonymous visitors (QA round 2 F7): there is no per-clip preview flag, so the **preview is the first clip** (lowest `sortOrder`, then `id`) of a media course bound to a public course. `canPlayMedia` allows an anonymous stream of that one item only; every other clip needs the enrolment above.

The learning window is `learningStartAt`/`learningEndAt` copied to the enrolment at approval, else the round's `start_at`/`end_at`. Before it: `403 LEARN_WINDOW_NOT_STARTED`; after it: `403 LEARN_WINDOW_EXPIRED`. The media course's own `learningStart`/`learningEnd` still apply (`403 NOT_AVAILABLE`).

## `GET /api/media-courses/:id/player[?courseId=]`

Returns `200` with `{ apiVersion: 1, course, items, progress, seekPolicy, noSkip, resume, nextClip }`, built only from explicit `select` allowlists:

- `course`: `{ id, title, description, coverPath, completionMode, completionPercent }`.
- `items[]`: `{ id, sortOrder, mediaItem: { id, title, description, type, youtubeId, durationSec, thumbnailPath }, progress, transcript: { status, language, segments }, isNext }`. No file paths, owners, editors, MIME/size or transcript provider errors are ever returned (covered by `learner-api-leaks.test.js`).
- `progress[]` and `items[].progress`: `{ mediaItemId, watchedSeconds, maxPositionSec, completed, updatedAt }` (no user or row ids).
- `resume` is `{ mediaCourseItemId, mediaItemId, positionSec }`, selecting the first unfinished clip; it is `null` only for an empty course.
- `seekPolicy` is `FREE` or `NO_SKIP_UNWATCHED`; `noSkip` is its boolean UI counterpart. The server enforces the latter on every progress save, so the client must treat it as a display constraint, never as the security control.
- `nextClip` is the next unfinished clip after `resume`, or `null` at the end.

Errors use `{ error: { code, message } }`: `401 UNAUTHORIZED`, `403 FORBIDDEN` / `PENDING_APPROVAL` / `LEARN_WINDOW_NOT_STARTED` / `LEARN_WINDOW_EXPIRED` / `NOT_AVAILABLE`, `404 NOT_FOUND` (checked first: a media course that does not exist is `404`, never `403`, QA round 2 F21), and `500 INTERNAL_ERROR` (never with a provider or database message). Transcript states are `QUEUED`, `PROCESSING`, `DONE`, `FAILED`, or `UNAVAILABLE`; `FAILED` intentionally has no diagnostic text.

## `POST /api/media/progress`

Body: `{ mediaCourseId, mediaItemId, position, watchedDelta, duration?, courseId? }`. The ids are JSON numbers; a numeric string such as `"6"` is `400 INVALID_ID` (QA round 2 F17).

Response `200`:

```json
{ "progress": { "mediaItemId": 6, "watchedSeconds": 135, "maxPositionSec": 140, "completed": false },
  "courseCompleted": false,
  "courseProgressPercent": 41.5 }
```

- `watchedDelta` is a **claim**. The server credits at most the wall-clock seconds since this learner's previous save for the same clip (`media_progress.updated_at`) plus 3 s tolerance, at most 20 s for the first save of a clip, and never more than the clip's length. Under `NO_SKIP_UNWATCHED` the furthest position grows by at most the credited seconds + 5 s.
- A clip completes only when the furthest position reaches 95 % of its length **and** the credited watch time reaches 80 % of its length. The server's `durationSec` wins; a client `duration` is only a fallback for items without one (residual risk: such an item could be completed after watching 80 % of whatever duration the client claims — give every item a duration).
- The same credited seconds feed `learning_time_daily` (`/api/me/learning-time`), so an inflated claim inflates neither.
- Rate limit: 12 saves per user per minute → `429 RATE_LIMITED` with `Retry-After`. The player saves about every 15 s plus pause/end/switch flushes.
- Errors: `400 INVALID_ID` / `INVALID_PROGRESS` / `INVALID_JSON`, `403` as above, `404 NOT_FOUND`, `429 RATE_LIMITED`, `500 INTERNAL_ERROR`.

In one DB transaction the save also projects the media course's first active course section to `learning_progress` and advances the enrolment percentage/status. Completion then executes the normal certificate path, including the required-questionnaire gate. The current data model binds a media course to a course, not individual media items to sections; therefore that first active section is the reportable player section until a future explicit item-section binding is added.
