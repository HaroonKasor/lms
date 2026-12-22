# Question-bank flow

## Product flow

1. A permitted staff member enters the separate assessment-bank workspace from the learning area.
2. The workspace sidebar offers generated sets, random-set creation, question management, import, outcomes, user capability assignment, reports and print/history views.
3. In question management, the author filters a category/material/type/status, creates or edits a question, adds active answers, classifies difficulty/outcome, optionally marks it preferred for generation and links near-duplicate questions.
4. In random-set creation, the author chooses one or more category/material/type selections, an optional outcome per selection, a total per selection and a three-part difficulty allocation. Submission produces a saved set and a history record.
5. The history view opens/renames/enables/disables a generated set; imports and exports have their own error/result handling.

## States and actions

- No stock for a requested selection is a validation failure, not a partial set.
- The generator prioritises preferred questions, avoids questions already selected and excludes linked near-duplicates; it favours lower historical use.
- Active/archive toggles hide rather than erase questions/outcomes. A category cannot be archived while active children or questions depend on it.
- Repeating the same idempotency request returns the already-created set rather than another set.

## Rules and actors

The product supports five response forms: single/multiple selection, written response, fill-in, true/false and matching. It separates administrator-level workspace access from per-user capability and category grants. GoSkillUp should adopt the safeguards and workflow while retaining its own organisation/course scoping.

