# Learner status flow

## Product flow

1. Staff opens learner status from the learning management accordion.
2. The screen loads learner/course progress rows and lets the operator narrow the data or perform setup/bulk actions supported by the service.
3. The operator reviews progress/status and returns to enrolment or reporting for follow-up.

## States and actions

- Loading, empty, failed and refreshed states remain within the operational list.
- A bulk request is distinct from simply changing a visible row; the UI waits for the service result.

## Rules and actors

The product exposes protected status, setup and bulk endpoints, but status vocabulary and allowable edits are LRS-owned. GoSkillUp should derive progress from server facts, preserve documented enrolment transitions and prohibit a client from directly manufacturing completion.

