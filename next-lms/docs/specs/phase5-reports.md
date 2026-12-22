# Phase 5: reports, AI operations, and dashboard contract

All endpoints return JSON and use the standard coded error envelope:
`{ "error": { "code": "...", "message": "...", "field": "..." } }`.
Messages are Thai.  Routes are authenticated unless stated otherwise.  A learner
receives `403 FORBIDDEN`; an unauthenticated caller receives `401 UNAUTHORIZED`.

## Report collection

`GET /api/admin/reports/:name?page=1&pageSize=20&sort=...` returns:

```json
{ "items": [], "total": 0, "page": 1, "pageSize": 20, "facets": {} }
```

`page` is 1..100000 and `pageSize` is 1..100 (defaults 1 and 20). Invalid
pagination, filters or sort return `400 INVALID_REPORT_QUERY`.  All names accept
`courseId`, `roundId`, `groupId`, `dateFrom`, `dateTo`, `status`, and `q` where
applicable. Unknown filters are ignored for forward compatibility; a malformed
known value is rejected. Date ranges are inclusive Bangkok calendar dates.

Available reports:

| name | item data and extra filters |
| --- | --- |
| `learner-status` | learner/course enrolment, progress derived from `learning_progress`, status and completion; `sectionId` |
| `examination-score` | submitted legacy and question-bank quiz attempts, with score/pass data; `quizId` |
| `attempt-history` | each legacy and bank attempt, including snapshot question count; `quizId`, `userId` |
| `certificates` | course and learning-path certificates, including issued/held/revoked state; `pathId` |
| `lrs` | read-only xAPI statement metadata; `actorId`, `verb` |

Rows deliberately exclude learner email. `learner-status` exposes a learner name
and internal `learnerId` only. An administrator may request `includeEmail=1` on
that report (and only that report) for operational exports; instructors never
receive email, even if they send the parameter.

Administrators see the organisation. Instructors see only rows attached to
courses for which `CourseInstructor(userId, courseId)` exists. They receive no
path-only certificate, unrelated xAPI, or other-course row. Learners cannot use
these routes.

The old `/api/reports/{learner-status,examination-score,attempt-report,
certificate-report}` endpoints remain compatibility endpoints for the existing
screens. They are deprecated and use the same corrected data sources/scoping;
new screens must use `/api/admin/reports/*`.

## Exports

`GET /api/admin/reports/:name/export?format=csv` applies exactly the report
filters and permission scope. It streams UTF-8 CSV with BOM, quotes CSV cells,
and prefixes formula-leading values with an apostrophe. Maximum 50,000 data rows;
over-cap results return `413 REPORT_EXPORT_LIMIT`. Exports are rate limited per
actor (six/minute) and each successful export writes an audit row containing only
report name and row count. XLSX is not offered because no XLSX writer is already
installed; `format=xlsx` returns `400 EXPORT_FORMAT_UNSUPPORTED`.

## Dashboard

`GET /api/admin/dashboard?range=7d|30d|90d` returns:

```json
{
  "range": "30d",
  "kpis": { "activeLearners": 0, "enrolments": 0, "completions": 0,
    "certificates": 0, "averageScore": 0, "learningMinutes": 0 },
  "trend": [{ "date": "2026-11-14", "enrolments": 0, "completions": 0,
    "learningMinutes": 0 }],
  "topCourses": [{ "courseId": 1, "title": "...", "enrolments": 0,
    "completions": 0, "averageScore": 0 }]
}
```

The range defaults to `30d`; another value returns `400 INVALID_RANGE`.
Aggregates use enrolments, certificates, quiz attempts, and `learning_time_daily`.
An instructor's result is limited to their own courses; learning minutes are
credited only for learners enrolled in those courses.

## AI, audit, consent, and health

### Dashboard and audit follow-ups

- `GET /api/admin/dashboard?range=7d|30d|90d` returns `previousKpis` for the immediately preceding equal period, `pendingApprovals` (maximum five and instructor-scoped), and range-limited `topCourses`. `averageScore` and top-course `averageScore` are percentages; `averageScoreUnit` is `percent`.
- Learner-status accepts category/course/section filters, returns `lastActivityAt`, and applies the instructor's assigned-course scope to all result/filter data.
- `GET /api/admin/audit` accepts `from` and `until` as inclusive UTC `YYYY-MM-DD` bounds (maximum 366 days), returns a Thai `actionLabel`, and retains the stable machine `action` code.

The compatibility reads under `/api/reports/chat-analytics`, `/chat-kb`,
`/ai-feedback`, and `/ai-insight-weekly` use `{items,total,page,pageSize}` where
they list records. Chat analytics has aggregate volume, top intents/questions and
no-answer rate. It contains no learner identity or raw chat content. KB reads are
available to admins and instructors; feedback and weekly insight are admin-only.

`GET /api/admin/audit` and `GET /api/admin/cookie-consent-logs` are admin-only,
paged, filterable reads. Audit details are recursively redacted for secrets,
tokens, passwords, cookies, and authorization values. Consent listings omit IP,
user-agent, and email by default.

`GET /api/health` remains a public liveness route. `GET /api/admin/dashboard`
does not substitute for it. `GET /api/admin/health` is admin-only and returns
only boolean/status values for database, SMTP reachability, AI configuration,
Chromium availability, and storage writability; it never returns configuration,
paths, credentials, or provider keys.

## Proxy additions

Allow `ADMIN` and `INSTRUCTOR` for `/api/admin/reports/**` and
`/api/admin/dashboard`; retain administrator-only enforcement inside the routes
where stated above. Allow `ADMIN` only for `/api/admin/health`. Existing legacy
report and operations routes remain protected by their route guards.

