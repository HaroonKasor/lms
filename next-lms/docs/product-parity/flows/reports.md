# Reports flow

## Product flow

1. Staff opens the reports accordion, whose leaves remain in a fixed order even when mobile chips group them by learning, assessment and system purpose.
2. They select an operational report such as learner status, assessment score, attempts, learning aggregate/detail/activity/completion, certificate, questionnaire, assessment-bank, system request, follow-up, statement or audit report.
3. Each report loads its filters and rows/charts, then supports drilldown or export where its service offers it.
4. The actor can change filters, recover from a failed request and return to the same report family without leaving the shell.

## States and actions

- Loading, no matching data, malformed filter, service failure and successful export are separate states.
- Reports never infer a successful export merely because a click occurred.

## Rules and actors

The product frontend forwards most filters/reports to its LRS. It does not disclose exact aggregation or export entitlement. GoSkillUp should create a shared server-side filter/scope layer, apply owner-course limits for instructors, and expose only reports whose source data and permissions are established.

