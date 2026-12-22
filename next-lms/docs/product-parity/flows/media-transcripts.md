# Media and transcript flow

## Product flow

1. Staff opens the social/content-management accordion and chooses content category, content, transcript overview or content course.
2. The transcript overview loads aggregate counts and a filtered/paged video table. It polls while any job is queued or processing.
3. Staff filters by text, type and status; they can open a content item for editing.
4. Eligible rows can be selected. After confirmation, a bulk retry runs with limited concurrency and reports complete, partial or failed outcome.

## States and actions

- Jobs appear as ready, queued, processing, failed, no transcript or cancelled.
- Busy rows cannot be selected for retry.
- Loading shows table placeholders; empty, request failure and retry are explicit.
- Failure details are visible to staff in the operational table.

## Rules and actors

The product’s worker and provider constraints are not in the frontend. GoSkillUp lets admins see all records and instructors only their own; keep that scope, translate its transcript states consistently, and avoid returning provider diagnostics to learners.

