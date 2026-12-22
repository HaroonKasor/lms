# Spec: media library, transcripts, media courses (backend)

This spec covers the backend for three admin features, which the Figma design shows on page "2 · หลังบ้าน", section การจัดการสื่อ:
- **หมวดหมู่สื่อ:** media categories
- **สื่อ:** the media library (YouTube links and MP4 uploads)
- **ถอดข้อความ:** transcripts
- **คอร์สสื่อ:** ordered video courses

Store everything in real Prisma models. Do not use the `__map__` rows in LearningAsset.

## Models (additive only, never drop or alter existing columns destructively)
- **`MediaCategory`:** id, name (1–60 chars, unique), sortOrder, createdAt, updatedAt.
- **`MediaItem`:**
  - id, categoryId (nullable), title (1–120), description (text, nullable)
  - type `YOUTUBE|MP4`
  - youtubeId (nullable, 11 chars, parsed from a URL or a raw id)
  - filePath (nullable, relative to MEDIA_STORAGE_DIR), mimeType, sizeBytes, durationSec (nullable)
  - thumbnailPath (nullable)
  - tags (JSON string array)
  - active (bool, default true)
  - availableFrom / availableUntil (nullable; both null means "ไม่จำกัด")
  - createdBy, createdAt, updatedAt
- **`Transcript`:**
  - id, mediaItemId (unique)
  - source `YOUTUBE|AI`
  - status `QUEUED|PROCESSING|DONE|FAILED`
  - attempts, lastError (nullable)
  - segments (JSON `[{start:number, end:number, text:string}]`), language (default `th`)
  - editedBy (nullable), createdAt, updatedAt
- **`MediaCourse`:**
  - id, categoryId (nullable), title, description, coverPath, isPublic
  - learningStart / learningEnd (nullable, meaning unlimited)
  - seekPolicy `FREE|NO_SKIP_UNWATCHED`
  - completionMode `ALL_ITEMS|PERCENT` and completionPercent (1–100, required when PERCENT)
  - createdBy, timestamps
- **`MediaCourseItem`:** id, mediaCourseId, mediaItemId, sortOrder. The pair (mediaCourseId, mediaItemId) is unique.
- **`MediaProgress`:**
  - userId, mediaCourseId, mediaItemId
  - watchedSeconds, maxPositionSec, completed (bool), updatedAt
  - The triple (userId, mediaCourseId, mediaItemId) is unique.
- **Linking to the existing `Course`:** add an optional `mediaCourseId` to the existing course content-binding mechanism so a Course can use a MediaCourse as its content. Inspect how Course binds TinCan or quiz content today and follow the same pattern. If that is not clean, add a nullable FK on Course.

## Rules
- **Delete rules:**
  - A MediaItem that is used in any MediaCourse cannot be deleted. Return 409 `MEDIA_IN_USE` with the list `{courses:[{id,title}]}`.
  - A MediaCategory that still has items cannot be deleted. Return 409 `CATEGORY_NOT_EMPTY`.
- **Inactive media:** a MediaItem set to inactive keeps playing inside MediaCourses that already include it. It is hidden from the picker when building new courses.

### Backend gap follow-ups

- `POST /api/admin/media/items/upload` accepts the legacy ASCII `x-media-title`, a percent-encoded title in that header, or RFC 8187 UTF-8 `x-media-title*`; a literal `%` in a plain title is valid. Both forms strip C0/C1 control and bidi controls after decoding; malformed RFC 8187 values return coded `INVALID_TITLE`. MP4 duration is best-effort (`mvhd` v0/v1 from a bounded 8 MiB prefix), otherwise `durationSec` is null.
- `PUT /api/admin/media/items/:id` treats an omitted `categoryId`, `availableFrom`, or `availableUntil` as unchanged. Explicit null clears each nullable value.
- Item lists expose `usageCount`; media-course lists expose `totalDurationSec` and `learnerCount`. Instructors may read categories but only administrators may change them.
- Deleting a media course bound by a Course returns `409 MEDIA_COURSE_BOUND` with `courseIds`.
- **MP4 upload:**
  - Admin and instructor only.
  - The upload size is capped by `MEDIA_MAX_UPLOAD_MB` (default 1024). Check Content-Length and the file size before buffering, and stream to disk.
  - Verify the magic bytes: an ISO-BMFF `ftyp` box at offset 4, with brand mp42, isom, avc1, M4V or similar.
  - Store under `MEDIA_STORAGE_DIR` (default `storage/media`), never under `public/`.
  - Random file names.
  - `x-media-category-id`, when supplied, is a positive integer and an existing global media category. It is validated before the upload stream is written (`400 INVALID_CATEGORY_ID`, `404 CATEGORY_NOT_FOUND`). If a later database, transcript, or audit operation fails, the newly written file is removed.
- **Playback** (`GET /api/media/stream/[id]`):
  - Requires a session.
  - The learner must be enrolled in a course that uses this item via its MediaCourse, or be an admin or instructor.
  - Supports HTTP Range (206 and Content-Range), returns the correct Content-Type, and sends `Cache-Control: private`.
  - YouTube items are never streamed; the client embeds them by youtubeId.
- **Seek policy (server side):** progress beacons are posted to `POST /api/media/progress`, with `{mediaCourseId, mediaItemId, position, watchedDelta}`.
  - Under `NO_SKIP_UNWATCHED`, the server accepts `maxPositionSec` growth of at most `watchedDelta + 5s` per beacon, and clamps anything larger.
  - Mark an item completed when `maxPositionSec >= 0.95 * durationSec` (or the client-sent duration for YouTube, validated as positive).
  - The course is complete per completionMode. When the course completes, call the existing course-completion/certificate hook if one exists.
- **Transcripts:**
  - Creating a MediaItem enqueues a Transcript as QUEUED: source YOUTUBE for YouTube items, AI for MP4.
  - A worker function `processTranscriptQueue({limit})` picks QUEUED rows, sets PROCESSING, and fetches the transcript:
    - for YouTube, through the existing `youtube-transcript` usage in the repo, or the same library
    - for MP4, through a `transcribeWithGemini(filePath)` adapter behind an interface (GEMINI_API_KEY from env; never logged)
  - It stores segments, and sets DONE or FAILED with lastError. Retry is manual, and at most 3 attempts.
  - Trigger it from `POST /api/cron/transcripts`, protected by the existing cron secret mechanism in the repo (follow how other cron routes are protected).
  - Admins can PUT edited segments (validated: sorted, non-overlapping, start < end, text ≤ 500 chars), and POST retry on a FAILED row.

## API (route handlers under `src/app/api/admin/media/**`, plus the public ones listed)
- **Categories:** CRUD, plus reorder.
- **Media items:**
  - list with filters: q, categoryId, type, active, page (20 per page)
  - get, create (YouTube by URL or id), upload (MP4, multipart), update, toggle active, delete (with the rules above)
- **Transcripts:**
  - list with filters: status, source, q
  - get, update segments, retry
- **Media courses:**
  - CRUD
  - set items (an ordered array of mediaItemIds)
  - a picker list that excludes inactive items
- **Learner side:**
  - `GET /api/media/stream/[id]`
  - `POST /api/media/progress`
  - `GET /api/media-courses/[id]/player` returns the ordered items, progress, seekPolicy and transcript segments; it requires enrolment

**Auth:** reuse the repo's session and role helpers. Admins can do everything. Instructors may manage only media and courses they created, following the repo's existing instructor rules. Every validation error returns `{error:{code,message}}` with 400 / 403 / 404 / 409.

## Tests (Jest)
- validators: the YouTube id parser, MP4 magic bytes, segment validation, completion and seek clamp math
- delete rules
- range-header parsing
- the queue worker with mocked adapters
- authorization: a learner who is not enrolled gets 403 on stream
