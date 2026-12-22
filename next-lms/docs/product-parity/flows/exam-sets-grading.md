# Exam sets and grading flow

## Product flow

1. Staff launches the assessment-bank workspace to generate/manage a question set, then binds or launches assessment work from the LMS learning area.
2. Learners enter an assessment launch screen, complete an attempt and are sent to a result/report state.
3. Staff opens the grading area. A queue can be viewed by learner or by question; selecting an item opens a marking workspace.
4. The marker assigns marks/feedback, saves or finalises as permitted, then returns to the queue. Leaving with unsaved changes is guarded.

## States and actions

- Queue loading, empty queue, fetch error and retry are distinct.
- A submission awaiting manual grading is not presented as final learner completion.
- The grading UI identifies save-in-progress, save failure and unsaved work before route changes.

## Rules and actors

Product assessment data is supplied by the assessment service through a protected LMS proxy, so release, reset and rubric business rules require service review. GoSkillUp bank-backed attempts already protect snapshots, attempt limits, time, review mode and enrolment. Map those rules into the product’s staff marking sequence rather than degrading them to client checks.

