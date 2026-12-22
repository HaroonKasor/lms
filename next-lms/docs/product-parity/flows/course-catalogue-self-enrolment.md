# Catalogue and self-enrolment flow

## Product flow

1. A visitor or learner browses/searches the public course catalogue and opens a course detail view.
2. The detail page resolves available scheduled sections and directs a signed-in learner into registration (or checkout where the product offers paid delivery).
3. Self-enrolment submits a selected section identity to the service. A success state leads toward the learner’s course collection.

## States and actions

- Catalogue/detail loading, no matching course, sign-in requirement, no selectable section, enrolment conflict and registration success are different states.
- A course-level token may require an additional section choice before enrolment.

## Rules and actors

The product’s section eligibility rules are LRS-owned. GoSkillUp should make the equivalent round visible before confirmation and enforce its own registration windows, capacity, groups, prerequisites, duplicate and approval rules server-side.

