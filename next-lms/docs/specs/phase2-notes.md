# Phase 2 learner notes API

All endpoints require an authenticated learner session. Notes are private to the
current learner; note IDs owned by another learner are treated as not found.
Errors use the coded shape from [api-errors.md](./api-errors.md):
`{"error":{"code":"...","message":"...","field":"..."}}`.

## `GET /api/notes` — learner, own notes only

Query fields:

- `courseId`: optional positive integer.
- `q`: optional string, trimmed to 2–100 characters; case-insensitive
  contains search on note body.
- `page`: optional integer >= 1, default `1`.
- `pageSize`: optional integer 1–50, default `20`. Values above 50 are rejected.

Notes are sorted by `updatedAt` descending and deleted notes are excluded.

```json
{
  "items": [
    {
      "id": 41,
      "courseId": 12,
      "courseTitle": "การออกแบบ UX สำหรับงานดิจิทัล",
      "sectionId": 8,
      "sectionTitle": "จิตวิทยาของสี",
      "mediaItemId": null,
      "positionSeconds": 94,
      "body": "สีน้ำเงินเข้มช่วยสร้างความรู้สึกน่าเชื่อถือ",
      "createdAt": "2026-11-13T10:15:00.000Z",
      "updatedAt": "2026-11-13T10:20:00.000Z"
    }
  ],
  "page": 1,
  "pageSize": 20,
  "total": 1,
  "groups": [
    {
      "courseId": 12,
      "courseTitle": "การออกแบบ UX สำหรับงานดิจิทัล",
      "count": 1
    }
  ]
}
```

Errors: `401 UNAUTHORIZED`; `400 INVALID_ID` (`courseId`),
`INVALID_QUERY` (`q`), `INVALID_PAGINATION` (`page` or `pageSize`);
`500 INTERNAL_ERROR`.

## `POST /api/notes` — learner, create an own note

JSON body fields:

- `courseId`: required positive integer.
- `sectionId`: optional positive integer.
- `mediaItemId`: optional positive integer. Every note in a response carries `mediaItemId` (number or `null`) so the
  player can jump to the right clip (added 2026-11-14).
- `positionSeconds`: optional integer 0–86,400, or `null`.
- `body`: required string, trimmed to 1–5,000 plain-text characters.

The learner must have an `enrolled`, `in_progress`, or `completed` enrolment
for the course. Supplied section and media item IDs must belong to the course.

```json
{
  "item": {
    "id": 41,
    "courseId": 12,
    "courseTitle": "การออกแบบ UX สำหรับงานดิจิทัล",
    "sectionId": 8,
    "sectionTitle": "จิตวิทยาของสี",
    "mediaItemId": null,
    "positionSeconds": 94,
    "body": "สีน้ำเงินเข้มช่วยสร้างความรู้สึกน่าเชื่อถือ",
    "createdAt": "2026-11-13T10:15:00.000Z",
    "updatedAt": "2026-11-13T10:15:00.000Z"
  }
}
```

Errors: `401 UNAUTHORIZED`; `400 INVALID_JSON`, `INVALID_ID` (an ID),
`INVALID_BODY` (`body`), `INVALID_POSITION` (`positionSeconds`),
`INVALID_SECTION` (`sectionId`), `INVALID_MEDIA_ITEM` (`mediaItemId`);
`403 NOT_ENROLLED`; `429 RATE_LIMITED`; `500 INTERNAL_ERROR`.

## `PATCH /api/notes/:id` — learner, update an own note

The path `id` is a positive integer. The JSON body may contain `body` and/or
`positionSeconds`, with the same limits as `POST`; at least one supported field
must be supplied. Unknown JSON keys are ignored.

```json
{
  "item": {
    "id": 41,
    "courseId": 12,
    "courseTitle": "การออกแบบ UX สำหรับงานดิจิทัล",
    "sectionId": 8,
    "sectionTitle": "จิตวิทยาของสี",
    "mediaItemId": null,
    "positionSeconds": 120,
    "body": "อัปเดต: ควรใช้สีน้ำเงินเข้มกับปุ่มหลัก",
    "createdAt": "2026-11-13T10:15:00.000Z",
    "updatedAt": "2026-11-13T10:25:00.000Z"
  }
}
```

Errors: `401 UNAUTHORIZED`; `400 INVALID_JSON`, `INVALID_ID` (`id`),
`INVALID_BODY` (`body`), `INVALID_POSITION` (`positionSeconds`),
`INVALID_UPDATE`; `404 NOT_FOUND`; `429 RATE_LIMITED`;
`500 INTERNAL_ERROR`.

## `DELETE /api/notes/:id` — learner, soft-delete an own note

The path `id` is a positive integer. A successful deletion returns `204` with
no response body and sets `deletedAt`; subsequent deletion is not found.

Errors: `401 UNAUTHORIZED`; `400 INVALID_ID` (`id`); `404 NOT_FOUND`;
`429 RATE_LIMITED`; `500 INTERNAL_ERROR`.

## Common error responses

`UNAUTHORIZED` is HTTP 401 with `"message":"ต้องเข้าสู่ระบบก่อนใช้งาน"`.
`NOT_FOUND` is HTTP 404 with `"message":"ไม่พบโน้ตที่ระบุ"`.
`NOT_ENROLLED` is HTTP 403 with `"message":"คุณยังไม่ได้ลงทะเบียนหลักสูตรนี้"`.
`RATE_LIMITED` is HTTP 429 with a `Retry-After` header and
`"message":"ทำรายการบ่อยเกินไป กรุณาลองใหม่ภายหลัง"`.
`INTERNAL_ERROR` is HTTP 500 with `"message":"เกิดข้อผิดพลาดภายในระบบ"`.
All other errors are HTTP 400 unless stated above and identify the correcting
field where applicable.
