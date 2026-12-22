# Results, certificate verification and xAPI flow

## Product flow

1. After a course assessment, a learner reaches a result/report route scoped to the relevant section.
2. Staff reaches learning statements from a system report leaf and uses the viewer as an operational/reporting tool.
3. The product keeps learner result presentation separate from raw statement administration.

## States and rules

Product result and statement rules are supplied by its services. GoSkillUp should keep public certificate verification minimal and rate-limited, retain staff-only LRS access, and present no-result, denied, loading and failure states independently. A result view must not reveal protected assessment answers outside the configured review policy.

