# Phase 2 course reviews

## `GET /api/course-reviews?courseId=&page=&pageSize=&sort=`

Publicly lists reviews for a public catalogue course. Visibility uses the same
`isPublicCourse` predicate as the catalogue. A non-public or unknown course
returns coded `404 NOT_FOUND`.

`sort` is `newest` (default), `highest`, or `lowest`. `page` defaults to 1
and `pageSize` defaults to 10 and is limited to 1–50.

```json
{
  "summary": {"average": 4.5, "count": 2, "distribution": {"1": 0, "2": 0, "3": 0, "4": 1, "5": 1}},
  "items": [{"id": 1, "rating": 5, "comment": "ดี", "createdAt": "...", "updatedAt": "...", "reviewer": {"name": "ผู้เรียน", "avatarUrl": null}}],
  "page": 1, "pageSize": 10, "total": 1, "mine": null
}
```

Only public, non-deleted reviews are listed. The current user's review is
returned in `mine` when a valid session exists and is excluded from `items`.
Reviewer output contains only a public display name and avatar URL.

## `POST /api/course-reviews`

Requires a session and a completed enrollment for the course. The body is
`{courseId, rating, comment}`; rating is an integer from 1 to 5 and comment is
trimmed to a maximum of 1,000 characters. A duplicate review returns
`409 ALREADY_REVIEWED`; an incomplete enrollment returns `403 NOT_ELIGIBLE`.
Writes are limited to 20 per user per minute.

## `PATCH /api/course-reviews/:id` and `DELETE /api/course-reviews/:id`

Only the author may edit or delete a review; another user's review is exposed
as `404 NOT_FOUND`. Patch accepts rating and/or comment and returns `updatedAt`.
Delete returns `204`. Reviews are hard-deleted because the existing schema has
no deletion status or timestamp; this also permits a new review afterwards.
Both operations use the 20 writes-per-user-per-minute limit.

The database's existing unique completed enrollment constraint enforces one
review per learner/course in combination with the completion gate; create
maps a concurrent uniqueness conflict to `409 ALREADY_REVIEWED`.
## Public star filtering

`GET /api/course-reviews?courseId=<id>&rating=1..5` accepts an optional exact
integer star filter. Values outside 1 through 5, including decimals and text,
return `INVALID_RATING_FILTER`.
