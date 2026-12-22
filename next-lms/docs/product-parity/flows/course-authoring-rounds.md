# Course authoring and round flow

## Product flow

1. Staff opens the learning section and selects courses. A list/search view is the entry point.
2. Create or edit opens the authoring view in place. The author supplies core course metadata, category and delivery configuration.
3. The author arranges curriculum sections and learning items, saves, and returns to the course list or moves to a related learner-management operation.
4. Assessment, questionnaire and certificate configuration are reached from neighbouring learning features rather than a separate course wizard step in the inspected product UI.

## States and actions

- List loading, no rows, request failure and successful save are handled in the course admin view.
- A missing or invalid curriculum item remains an authoring error; the product forwards exact validation to its course service.
- Leaving an edited view follows the product shell’s in-page-form routing pattern.

## Rules and actors

Product course and curriculum operations use protected proxy routes, so section lifecycle, publish gating and scheduling transitions cannot be proven from this repository. GoSkillUp has a stronger explicit round model: capacity, registration and learning windows, approvals, group restrictions and prerequisites. Treat a round as mandatory context before learner allocation, even if the product’s visible course screen starts at course level.

