# Learner quiz flow

## Product flow

1. A learner reaches an assessment launch route from a course section.
2. The assessment service supplies the permitted attempt. The learner answers, submits or reaches the end condition.
3. The result route presents outcome information; a report route is available for applicable assessment history.
4. Staff marking, where needed, occurs later in the administrative grading workspace rather than in the learner route.

## States and actions

- Loading/launch failure, no eligible attempt, active attempt, submitted result and result-load failure are separate.
- The learner cannot use a result view as an answer-key substitute during a protected attempt.

## Rules and actors

Product timing, retake, pass and release rules are held by the assessment service. GoSkillUp already creates server-side attempt snapshots and applies limits, expiry, review mode and enrolment checks. Maintain those as authoritative and add the product’s launch → result → report navigation.

