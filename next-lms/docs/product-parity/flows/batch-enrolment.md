# Batch enrolment flow

## Product flow

1. An authorised administrator enters the batch enrolment screen from learning management.
2. The screen collects a course/learner target set and sends one bounded batch request to the enrolment service.
3. The service returns the result to the page; the product’s edge handler refuses an empty set and caps the request at 5,000 user keys before forwarding it.
4. The operator reviews the result and returns to enrolment management as needed.

## States and actions

- No selected people: submit is blocked.
- Request in progress: prevent repeat submission.
- Request failure: display the failure from the service.
- Success: show the returned outcome; detailed per-row shape is service-owned.

## Rules and actors

The product boundary requires an administrative session. It does not reveal its underlying capacity, duplicate, prerequisite or status-update rules. GoSkillUp’s CSV preview/result flow is more transparent: it identifies empty, unknown, duplicate, ineligible, prerequisite-blocked and full-capacity rows. Preserve that transparency, but require the target course and round before file confirmation so allocation semantics are unambiguous.

