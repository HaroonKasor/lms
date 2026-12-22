# QR enrolment flow

## Product flow

1. An authorised staff member creates an enrolment QR token from the administrative flow.
2. A signed-in learner presents the token to the enrolment endpoint.
3. If the token names a course rather than one section, the service can return a section-required outcome. The learner selects a permitted section and repeats confirmation.
4. On success, the learner is enrolled; invalid or expired token and service failures remain in the confirmation journey.

## States and actions

- Token absent/malformed: stop before service call.
- Not authenticated: redirect/deny before enrolment.
- Section choice required: show choices, retain the token and submit the selected section.
- Success: enter the resulting course/learning destination.
- Duplicate/failed: render the service response rather than treating it as success.

## Rules and actors

The product verifies the token and learner identity inside its LRS; validity period, capacity and eligibility details are not in the frontend. GoSkillUp additionally has signed course/round tokens, same-origin enforcement, rate limiting, idempotent repeat confirmation, date/capacity/group/prerequisite checks and distinct pending redirects. Keep these rules and add an explicit product-style section-selection state for non-round tokens.

