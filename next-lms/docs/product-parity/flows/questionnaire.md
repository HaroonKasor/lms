# Learner questionnaire flow

## Product flow

1. A learner enters a questionnaire in the context of a course section, usually after the relevant learning step.
2. The screen loads the questions and current eligibility. The learner answers and submits once.
3. On success, the learner returns to the course/result path; on validation failure, unanswered/invalid fields remain identifiable.

## States and actions

- Loading, unavailable/not eligible, already answered, form validation error, submission in progress and success are distinct states.
- Submission must not be duplicated by repeated clicks.

## Rules and actors

The product’s service owns response eligibility and question formats. GoSkillUp makes the contract explicit: completed enrolment is required, each learner/course/questionnaire has one response, required questions must be answered, and a required questionnaire can hold a certificate. Preserve these rules and align the return path with the product section flow.

