# Account, notifications and help flow

## Product flow

1. A learner opens profile from the signed-in app shell, where overview, edit and history views are available.
2. Notification requests populate the learner’s in-app state; announcement flows can mark individual/all entries read.
3. Public help/FAQ content is reachable separately from learner account controls.

## States and actions

- Profile loading, edit validation, save failure and saved state stay on the profile surface.
- Notification loading, empty list, unread/read and request failure are distinct.

## Rules and actors

The product’s account and notification service rules are not available. GoSkillUp’s password/session invalidation, data export, voluntary closure and admin recovery lifecycle are intentional stronger rules. Keep them, and align only navigation/state feedback unless the service contract is inspected.

