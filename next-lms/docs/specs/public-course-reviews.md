# Public course reviews

`GET /api/course-reviews/public` serves the marketing reviews page. The response is identical for anonymous and signed-in callers, with no session-derived fields. All data is scoped to the app's default organization.

| Query parameter | Accepted values | Default |
| --- | --- | --- |
| `page` | positive safe integer | `1` |
| `pageSize` | integer from 1 to 50 | `12` |
| `sort` | `newest`, `highest`, `lowest` | `newest` |
| `rating` | integer from 1 to 5 | all ratings |
| `courseId` | positive safe integer | all public courses |

Empty, duplicate or invalid values for these parameters produce `400 INVALID_QUERY` with the corresponding `error.field` and a Thai `error.message`. Unrecognized parameters have no effect. An inaccessible, missing or unreviewed course produces the same empty result. Pages beyond the end contain an empty `items` array.

```json
{
  "summary": { "average": 4.5, "count": 2, "distribution": { "1": 0, "2": 0, "3": 0, "4": 1, "5": 1 }, "courseCount": 1 },
  "items": [{ "id": 12, "rating": 5, "comment": "ดีมาก", "createdAt": "2026-12-01T00:00:00.000Z", "reviewer": { "name": "ผู้เรียน", "avatarUrl": null }, "course": { "id": 34, "title": "Example" } }],
  "page": 1,
  "pageSize": 1,
  "total": 2
}
```

The same `courseId` and `rating` filters apply to the summary, total and item list. `courseCount` counts distinct courses with at least one matching review. `average` is rounded to one decimal place and is zero when there are no reviews. The newest timestamp and descending review ID break rating ties. Review text is plain text (up to the existing 1,000-character write limit) and clients must render it as text.

The review model has `is_public` as its sole visibility field and deletes reviews physically. Only `is_public = true` reviews with valid ratings are eligible. The enclosing course must be published, public and undeleted, with an active category and a public catalogue round. Legacy courses need an open round. Authored courses also need active/public authoring policies and a round whose effective policy is active/public. The enrollment must belong to an active organization membership and its user must be active, undeleted and unpurged. Excluding inactive reviewers from both the list and aggregate prevents the publication of their comments and profile information after account suspension or deletion.

The learner-chosen profile display name is preferred, then profile first and last names, with a neutral fallback when absent. A Prisma allowlist limits the detail projection to review fields, course title/ID and profile display fields. The currently authenticated upload image endpoint cannot supply anonymous avatars, so only the known public static `/images/default-avatar.svg` is eligible; other stored values become `null`. The response never contains user IDs, usernames, email fields, upload storage paths or arbitrary external avatar URLs.

## Resource limits and errors

The existing per-IP limiter allows 120 requests per 10 minutes, returning `429 RATE_LIMITED` and `Retry-After` on exhaustion. The aggregate reads at most 10,001 narrow review rows. At more than 10,000 matches, it returns `503 REVIEW_SCAN_LIMIT` and asks the caller to narrow the filters, keeping successful counts exact. At most 50 full review projections are read with a bounded offset in the same repeatable-read transaction. The transaction timeout is five seconds. Database failures return `500 INTERNAL_ERROR` and logs contain only the error type and code.

Responses have `Cache-Control: no-store` so suspension, deletion and visibility changes take effect on the next request. The trusted reverse-proxy configuration remains necessary to prevent forged forwarding headers from bypassing IP limits. The in-process limiter follows the existing deployment model.

## Required public routing integration

In `src/proxy.js`, add `pathname === '/api/course-reviews/public'` to the `isGetOrHead` anonymous read-only condition in `isPublicApiRequest`. In `src/lib/rbac/routes.js`, add `{ p: '/api/course-reviews/public', m: GET, tag: 'public' },` before the existing `/api/course-reviews/**` session rule. Add GET coverage for every actor to the RBAC API golden matrix and proxy tests for anonymous GET/HEAD. The route handler itself has no session requirement; the current proxy will return 401 to anonymous callers until its allowlist is updated.

## References

- [OWASP API3:2023 Broken Object Property Level Authorization](https://api-security.owasp.org/editions/2023/en/0xa3-broken-object-property-level-authorization/)
- [OWASP API4:2023 Unrestricted Resource Consumption](https://api-security.owasp.org/editions/2023/en/0xa4-unrestricted-resource-consumption/)
- [Next.js Route Handlers](https://nextjs.org/docs/app/getting-started/route-handlers)
- [MDN Cache-Control](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Cache-Control)
