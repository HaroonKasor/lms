# Learner course-player flow

## Product flow

1. A learner launches a course from my learning, catalogue detail or a dashboard continuation action.
2. The product resolves the course/section and opens either its established content player or its newer learning bridge.
3. The learner uses the lesson navigation to move through the permitted content, returns to the learning list when finished, and sees a report/result route after assessment-related work.
4. The player retains a distinct unavailable/error state instead of exposing raw content URLs.

## States and actions

- Route/section unavailable, loading content, launch failure and active lesson are distinct.
- Navigation reflects the resolved curriculum; learner actions update progress through service calls.
- The learner may exit through the designed bridge rather than losing context abruptly.

## Rules and actors

The product delegates player authorization/completion to the LRS. GoSkillUp must retain active-enrolment, learning-window, media availability, resume and anti-skip enforcement on the server. Show pending approval, before/after window, prerequisite and rewatch branches in the same entry flow.

