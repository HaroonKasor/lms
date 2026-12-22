# Phase 3 questionnaire API contract

Questionnaires collect post-course learner feedback. All new endpoints use the
coded error shape from [api-errors.md](./api-errors.md):
`{"error":{"code":"...","message":"...","field":"..."}}`.

IDs are positive decimal integers. Timestamps are ISO 8601 strings. Text is
plain text; HTML is not accepted or rendered.

## Learner questionnaire

### `GET /api/courses/:id/questionnaire` — authenticated learner

The course ID is a positive integer. With `preview=1`, the caller must be an
ADMIN or the INSTRUCTOR who created the course. Preview returns the configured
questionnaire regardless of learner enrolment or completion and never changes
the learner's response state. Preview is read-only.

The normal response is:

```json
{
  "questionnaire": {
    "id": 7,
    "title": "แบบประเมินหลักสูตร Excel เพื่อการทำงาน",
    "sections": [
      {
        "id": 12,
        "title": "ประเมินคอร์ส",
        "questions": [
          {
            "id": 31,
            "type": "SCALE",
            "text": "เนื้อหาเข้าใจง่าย",
            "required": true,
            "scaleMinLabel": "น้อยที่สุด",
            "scaleMaxLabel": "มากที่สุด",
            "options": []
          },
          {
            "id": 32,
            "type": "CHOICE",
            "text": "คุณจะแนะนำคอร์สนี้ให้เพื่อนหรือไม่",
            "required": true,
            "scaleMinLabel": null,
            "scaleMaxLabel": null,
            "options": [
              {"id": 41, "label": "แนะนำแน่นอน"},
              {"id": 42, "label": "อาจจะแนะนำ"},
              {"id": 43, "label": "ไม่แนะนำ"}
            ]
          }
        ]
      }
    ]
  },
  "status": "AVAILABLE",
  "requiredForCertificate": true
}
```

`status` is one of `NOT_REQUIRED`, `AVAILABLE`, `ALREADY_ANSWERED`, or
`NOT_ELIGIBLE`. A course without an enabled, non-deleted questionnaire returns
`questionnaire: null`, `status: "NOT_REQUIRED"`, and
`requiredForCertificate: false`. A learner must have an enrolment for the
course with completion status `completed`; an in-progress learner is
`NOT_ELIGIBLE`. An already submitted response is `ALREADY_ANSWERED`.
`requiredForCertificate` reflects the bound questionnaire setting.

Errors: `401 UNAUTHORIZED` when no session exists; `400 INVALID_ID` (`id`);
`403 FORBIDDEN` for an invalid preview role; `404 COURSE_NOT_FOUND` for an
unknown course or a preview course the instructor does not own; `500
INTERNAL_ERROR`.

### `POST /api/courses/:id/questionnaire` — authenticated learner

The course ID is a positive integer. The JSON body contains at most 50 answers:

```json
{
  "answers": [
    {"questionId": 31, "scaleValue": 5},
    {"questionId": 32, "optionId": 41},
    {"questionId": 33, "textValue": "อยากมีโจทย์เพิ่มอีกเล็กน้อย"}
  ]
}
```

`answers` is required. Each question ID may occur once only. SCALE answers
require an integer `scaleValue` from 1 through 5 and no other value. CHOICE
answers require an `optionId` belonging to that question and no other value.
TEXT answers require `textValue`, trimmed before storage, with a maximum of
2,000 characters, and no other value. Empty optional text is stored as an
empty value only when the question is answered; required text must be
non-empty. Unknown question IDs are rejected. Every required question must be
answered.

On success:

```json
{"ok":true,"certificateReady":true}
```

`certificateReady` is true only when this submission caused a held certificate
to become available. Certificate issuing uses the existing course completion
service; this endpoint does not implement a second certificate path.

Errors: `401 UNAUTHORIZED`; `400 INVALID_ID`, `INVALID_JSON`,
`INVALID_ANSWERS` (`answers`), `INVALID_QUESTION` (`questionId`),
`DUPLICATE_QUESTION` (`questionId`), `INVALID_ANSWER_TYPE` (`questionId`),
`INVALID_SCALE_VALUE` (`scaleValue`), `INVALID_OPTION` (`optionId`),
`INVALID_TEXT` (`textValue`), `REQUIRED_UNANSWERED` (`field` is the first
missing question ID and the response also contains `missing:[question IDs]`);
`403 NOT_ELIGIBLE` when the learner is not enrolled or is not completed;
`409 ALREADY_ANSWERED` when a response already exists, including a concurrent
second submit; `429 RATE_LIMITED`; `500 INTERNAL_ERROR`.

The write limit is 20 questionnaire submissions per user per minute, using the
same server-side limiter as learner notes. The response and all answers are
created in one transaction. The unique questionnaire/course/user constraint is
the final race-safety guarantee.

## Admin questionnaire management

All admin endpoints require a session. ADMIN has full access. INSTRUCTOR can
list and read all questionnaires, but can create, replace, toggle, duplicate,
or delete only questionnaires whose `createdById` is that instructor. The
organization is the active default organization used by existing admin course
routes.

### `GET /api/admin/questionnaires` — ADMIN or INSTRUCTOR

Query fields: `q` is optional and, when present, is trimmed to 2–100
characters; `status` is optional `enabled|disabled`; `page` is an integer
greater than or equal to 1 (default 1); `pageSize` is an integer 1–50
(default 20). Deleted questionnaires are excluded.

```json
{
  "items": [
    {
      "id": 7,
      "title": "แบบประเมินหลักสูตร Excel เพื่อการทำงาน",
      "questionCount": 5,
      "courseCount": 2,
      "responseCount": 18,
      "enabled": true,
      "updatedAt": "2026-11-13T12:30:00.000Z"
    }
  ],
  "page": 1,
  "pageSize": 20,
  "total": 1
}
```

Errors: `401 UNAUTHORIZED`; `403 FORBIDDEN`; `400 INVALID_QUERY` (`q` or
`status`), `INVALID_PAGINATION` (`page` or `pageSize`); `500
INTERNAL_ERROR`.

### `POST /api/admin/questionnaires` — ADMIN or INSTRUCTOR

The body is the complete structure:

```json
{
  "title": "แบบประเมินหลักสูตร Excel เพื่อการทำงาน",
  "enabled": true,
  "requiredForCertificate": true,
  "sections": [
    {
      "title": "ประเมินคอร์ส",
      "questions": [
        {
          "type": "SCALE",
          "text": "เนื้อหาเข้าใจง่าย",
          "required": true,
          "scaleMinLabel": "น้อยที่สุด",
          "scaleMaxLabel": "มากที่สุด"
        },
        {
          "type": "CHOICE",
          "text": "คุณจะแนะนำคอร์สนี้ให้เพื่อนหรือไม่",
          "required": true,
          "options": [
            {"label": "แนะนำแน่นอน"},
            {"label": "อาจจะแนะนำ"},
            {"label": "ไม่แนะนำ"}
          ]
        }
      ]
    }
  ]
}
```

Limits: title 1–200 characters; 1–20 sections; section title 0–200; 1–50
questions total; question text 1–500; at most 50 questions per request;
SCALE labels 0–40; CHOICE options 2–10 with labels 1–200. Question types are
`SCALE`, `CHOICE`, and `TEXT`. The response is
`{"questionnaire":{...full structure...}}`.

Errors: `401 UNAUTHORIZED`; `403 FORBIDDEN`; `400 INVALID_JSON`,
`INVALID_TITLE`, `INVALID_STRUCTURE`, `TOO_FEW_SECTIONS`,
`TOO_MANY_SECTIONS`, `TOO_MANY_QUESTIONS`, `INVALID_QUESTION`,
`INVALID_OPTIONS`, `INVALID_SCALE_LABEL`, with `field` where applicable;
`500 INTERNAL_ERROR`. The mutation is audit-logged as `CREATE QUESTIONNAIRE`.

### Staff preview and scope

Instructors may access questionnaires they created or that are bound to one of their assigned courses; all course-bound checks run server-side. List rows include `courseIds`. `GET /api/admin/questionnaires/:id/preview` returns `{mode:"preview",questionnaire}` without requiring a course or learner enrolment, while retaining staff scope.

### `GET /api/admin/questionnaires/:id` — ADMIN or INSTRUCTOR

Returns `{"questionnaire":{...full structure...}}`, including IDs, order,
settings, sections, questions, and choice options. Deleted records return
`404 NOT_FOUND`.

Errors: `401 UNAUTHORIZED`; `403 FORBIDDEN`; `400 INVALID_ID`; `404
NOT_FOUND`; `500 INTERNAL_ERROR`.

### `PUT /api/admin/questionnaires/:id` — ADMIN or owning INSTRUCTOR

The body and limits are the same as POST, except existing section, question,
and option objects may include their IDs. Existing IDs are preserved. Objects
without IDs are created; omitted objects are removed only when they have no
answers. A question or option referenced by an answer is soft-deleted instead
of being physically removed, so historical snapshots and foreign keys remain
readable. The structure is replaced transactionally and returns the full
questionnaire.

Errors: `401 UNAUTHORIZED`; `403 FORBIDDEN`; `400 INVALID_ID` or any structure
validation code above; `404 NOT_FOUND`; `409 ITEM_HAS_ANSWERS` when an
attempted destructive edit cannot be represented safely; `500
INTERNAL_ERROR`. The mutation is audit-logged as `UPDATE QUESTIONNAIRE`.

### `PATCH /api/admin/questionnaires/:id` — ADMIN or owning INSTRUCTOR

Body: one or both boolean fields, `enabled` and `requiredForCertificate`.
Unknown fields are rejected. Returns
`{"questionnaire":{"id":7,"enabled":false,"requiredForCertificate":true}}`.

Errors: `401 UNAUTHORIZED`; `403 FORBIDDEN`; `400 INVALID_ID`,
`INVALID_PATCH`; `404 NOT_FOUND`; `500 INTERNAL_ERROR`. Each toggle is
audit-logged as `ENABLE QUESTIONNAIRE` or `UPDATE QUESTIONNAIRE`.

### `POST /api/admin/questionnaires/:id/duplicate` — ADMIN or owning INSTRUCTOR

Creates a disabled copy titled `สำเนา – <title>`, with copied structure and no
responses or course bindings. Returns `{"questionnaire":{...full structure...}}`.

Errors: `401 UNAUTHORIZED`; `403 FORBIDDEN`; `400 INVALID_ID`; `404
NOT_FOUND`; `500 INTERNAL_ERROR`. The mutation is audit-logged as `DUPLICATE
QUESTIONNAIRE`.

### `DELETE /api/admin/questionnaires/:id` — ADMIN or owning INSTRUCTOR

Soft-deletes the questionnaire, unbinds courses, and retains responses for
reports. Returns `{"ok":true,"responseCount":18}`. Deleted questionnaires are
hidden from list, read, and learner endpoints.

Errors: `401 UNAUTHORIZED`; `403 FORBIDDEN`; `400 INVALID_ID`; `404
NOT_FOUND`; `500 INTERNAL_ERROR`. The mutation is audit-logged as `DELETE
QUESTIONNAIRE`.

### `GET /api/admin/questionnaires/:id/results` — ADMIN or INSTRUCTOR

Optional query `courseId` is a positive integer. Results contain no learner
identity fields:

```json
{
  "questionnaireId": 7,
  "questions": [
    {
      "questionId": 31,
      "questionText": "เนื้อหาเข้าใจง่าย",
      "type": "SCALE",
      "counts": {"1": 0, "2": 1, "3": 2, "4": 5, "5": 10},
      "average": 4.25
    },
    {
      "questionId": 32,
      "questionText": "คุณจะแนะนำคอร์สนี้ให้เพื่อนหรือไม่",
      "type": "CHOICE",
      "counts": [
        {"optionId": 41, "label": "แนะนำแน่นอน", "count": 12},
        {"optionId": 42, "label": "อาจจะแนะนำ", "count": 4},
        {"optionId": 43, "label": "ไม่แนะนำ", "count": 2}
      ]
    },
    {
      "questionId": 33,
      "questionText": "สิ่งที่อยากให้ปรับปรุง",
      "type": "TEXT",
      "answers": [
        {"text": "เพิ่มโจทย์ฝึกหัด", "submittedAt": "2026-11-13T10:15:00.000Z"}
      ]
    }
  ]
}
```

TEXT returns at most the latest 50 answers. No learner names, emails,
passwords, hashes, tokens, or user objects are returned.

Errors: `401 UNAUTHORIZED`; `403 FORBIDDEN`; `400 INVALID_ID` or
`INVALID_COURSE_ID`; `404 NOT_FOUND`; `500 INTERNAL_ERROR`.

## Course binding

### `PUT /api/admin/courses/:id/questionnaire` — ADMIN or owning INSTRUCTOR

Body: `{"questionnaireId":7}` or `{"questionnaireId":null}`. A non-null ID
must identify an enabled, non-deleted questionnaire in the active organization.
The response is `{"courseId":12,"questionnaireId":7}`. Null removes the
binding and causes the course to have no questionnaire.

Errors: `401 UNAUTHORIZED`; `403 COURSE_FORBIDDEN`; `400 INVALID_ID`,
`INVALID_JSON`, `INVALID_QUESTIONNAIRE`; `404 COURSE_NOT_FOUND` or
`QUESTIONNAIRE_NOT_FOUND`; `500 INTERNAL_ERROR`. The mutation is audit-logged
as `UPDATE COURSE QUESTIONNAIRE`.

## Certificate gate

Eligibility is completed enrolment only. On completion, if the bound
questionnaire is enabled and `requiredForCertificate` is true, the existing
certificate request/issuing path does not issue a certificate until the
learner submits the questionnaire. The certificate list/download response
exposes reason code `QUESTIONNAIRE_REQUIRED` while it is held. A successful
questionnaire submission invokes the existing certificate service once; the
service and its uniqueness rules prevent duplicate certificates. Courses with
no questionnaire, a disabled questionnaire, or `requiredForCertificate=false`
retain the existing completion behaviour.

An already issued course certificate whose holder has not answered (legacy
completion paths, or the questionnaire attached later) is held too: the list
shows it as `pending`/`QUESTIONNAIRE_REQUIRED` and PDF/render-data answer
`409 QUESTIONNAIRE_REQUIRED` until the learner answers
(`phase2-learner.md`, decision 2026-11-14).

## Data compatibility

`Course.questionnaireId` is the new nullable foreign-key binding and supports
many courses using one questionnaire. The legacy nullable
`Course.questionnaireSurveyKey` remains untouched for old authoring data and
continues to be accepted/stored by the existing course-authoring API. It is
not automatically interpreted as a new questionnaire ID because it is a
legacy external survey key and may not be numeric. No local rows use it, so no
backfill script is needed.
