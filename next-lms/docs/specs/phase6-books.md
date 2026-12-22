# Phase 6 — books API contract

All errors have `{ error: { code, message } }` and Thai messages. IDs and pages in JSON are numbers, not numeric strings.

## Learner endpoints

* `GET /api/books?query=&category=&page=1&limit=20` returns `{items, page, limit, total}`. The shelf includes published, non-deleted `public_learners` books and enrolled `course_only` books. `hidden` is never listed.
* `GET /api/books/:id` returns `{book, progress, bookmarks, toc:[]}` when the learner can read it. `toc` is always empty in v1: PDF outlines are not parsed.
* `GET /api/books/:id/file` supports one RFC 7233 byte range. It returns `200` or `206`, `Content-Disposition: inline`, `X-Content-Type-Options: nosniff`, `Cache-Control: private`, and never exposes a filesystem path.
* `PUT /api/books/:id/progress` accepts exactly `{page:number}` (1 through `pageCount`) and returns `{progress}`. It is rate limited to 20 writes/minute/user/book.
* `POST /api/books/:id/bookmarks` accepts `{page:number,note?:string}` (note <= 200 chars), returning `{bookmark}`. `DELETE /api/books/:id/bookmarks/:page` returns 204. A user may save at most 100 bookmarks per book.

Access: administrators and the creating instructor may read any non-deleted book; learners may read published public books, or published course-only books when their active enrolment is for a bound course. Hidden books are administrative/owner only.

## Admin endpoints

`/api/admin/books` supports list (`GET`) and create (`POST` JSON). `/api/admin/books/:id` supports `GET`, `PATCH`, and soft-delete (`DELETE`). `POST /api/admin/books/:id/publish` returns `{book, checklist}`; `POST /api/admin/books/:id/hide` hides it. `PUT /api/admin/books/:id/courses` accepts `{courseIds:number[]}`. `POST /api/admin/books/:id/upload` is multipart with `pdf` and optional `cover`.

Admins manage all books; instructors only rows where `createdById` is theirs. Every mutation writes an audit record. Uploads are private: PDFs must begin `%PDF-`, be <= `BOOK_MAX_PDF_MB` (100 default), and are counted by bounded server-side byte inspection. The heuristic rejects common `/Encrypt` trailers and caps pages at `BOOK_MAX_PAGES` (2,000 default); it does not interpret PDF JavaScript or render pages. Covers are PNG/JPEG/WebP magic-validated and <= `BOOK_MAX_COVER_MB` (5 default). Multipart bytes are streamed to temporary files by a bounded boundary parser; individual and aggregate limits return 413 while receiving the body, and files are atomically promoted only after validation. Cover response types are rechecked from magic bytes, not metadata.

## Required proxy rule

Add `/api/admin/books` and `/api/admin/books/**` to the instructor-admin allow-prefix list; route code enforces own-only authorization.

## QA round 3 changes (2026-11-14)

- **Server-only file fields (N4):** `pdfPath`, `pageCount` and `coverPath` in a create/update body → `400 FIELD_SERVER_ONLY`. `POST /api/admin/books` creates a **draft without a file**; the PDF and cover come only from `POST /api/admin/books/:id/upload` (validated: PDF magic, page count, encryption, size). Publishing a book without an uploaded PDF → `409 PDF_REQUIRED`.
- **No storage names (N4):** every book payload is an allowlist (`id, title, author, description, category, pageCount, visibility, status, createdById, createdAt, updatedAt, hasPdf, coverUrl`); `pdfPath`/`coverPath` are never returned.
- **course_only access (N5):** a learner reads a course_only book only with an enrolment the player would accept (approved, inside the learning window). Pending/rejected/outside the window → no access (list and `GET`).
- **Encryption check (N12):** `/Encrypt` is searched in **every byte** of the upload (bounded by the upload size limit), including `#xx`-escaped names such as `/Encr#79pt`. The encryption dictionary is referenced from the trailer (or, for PDF 1.5+, the cross-reference stream dictionary), and each incremental-update trailer repeats it, so a tail-only scan could miss an earlier revision. Sources: ISO 32000-2 clause 7 (pdf-issues.pdfa.org/32000-2-2020/clause07.html); qpdf "Object and Cross-Reference Streams" (qpdf.readthedocs.io).
- Bad ids (`/api/admin/books/abc/...`) are `404`, never `500` (N10).
## Batch 2 bookmark response

`GET /api/books/:id` returns every bookmark with `createdAt` and `chapterTitle` when the book is bound to a course section. The title is null when no outline section is available.

The book seed creates separate lesson-package and book sections and reuses both stable bindings on repeat runs; no section may carry both `lessonPackageId` and `bookId`.

## Phase 6 backend gaps (2026-11-14)

- **Admin payload.** `GET`, `POST` and `PATCH /api/admin/books[/:id]` return `mapAdminBook`: the allowlist above plus:
  - `fileSize` (bytes, or null);
  - `originalFileName` (sanitised, or null; display only);
  - `courseIds`;
  - `language`.

  The upload response adds `fileSize` and `originalFileName`. Storage names are still never returned.
- **Original file name.** Taken from the multipart `filename*=UTF-8''…` or `filename="…"` (UTF-8 bytes) and sanitised: no path, no control, bidi-override or invisible format characters (they can spoof the extension), whitespace collapsed, at most 200 characters with the extension kept. Books uploaded earlier have `originalFileName: null`; their `fileSize` was backfilled by `scripts/phase6-data-fixes.mjs --apply`.
- **`language`** (Figma "ภาษา"): optional `th` | `en` | `null`; anything else → `400 INVALID_LANGUAGE`.
- **`DELETE /api/admin/books/:id/cover`:** clears the cover and removes the file (best effort; the cleanup job catches leftovers). It returns `204`, or `404 COVER_NOT_FOUND` when the book has no cover.
- **`DELETE /api/admin/books/:id`:** refused while the book is bound to a course, directly (`book_courses`) or through a section: `409 BOOK_IN_USE` with `courseIds`.
- **`PATCH` with `status: "published"`:** follows the publish rule: no PDF → `409 PDF_REQUIRED`.
- **Learner companions API, disk cleanup and instructor access:** see `phase6-lesson-packages.md` "Phase 6 backend gaps".
