# GoSkillUp atomic functional test catalogue

## Research basis, scope, and execution rules

This catalogue follows [IEEE 829](https://people.eecs.ku.edu/~hossein/Teaching/Stds/829-1998.pdf), [ISO/IEC/IEEE 29119-3](https://www.iso.org/standard/79429.html), and [ISTQB CTFL 4.0.1](https://istqb-main-web-prod.s3.amazonaws.com/media/documents/ISTQB_CTFL_Syllabus_v4.0.1.pdf). Public LMS flow examples were consulted through [Moodle QA testing](https://moodledev.io/general/development/process/qa_testing) and adapted only where this repository defines behaviour.

Every row is one independently runnable case with a specific, observable oracle: one role/precondition, one input condition, and one expected result. `BVA`, `EP`, `DT`, and `ST` are separate rows rather than bundled tables. Use immutable `demo-*` fixtures for reads and unique `qa-*` records for mutations. A denial must disclose no target data; coded errors contain no stack trace, token, password, secret, or unescaped user input.

Columns retain the Phase 7 convention: **ID**, **Title**, **Priority**, **Role**, **Preconditions**, **Steps**, **Test data**, **Expected result**, **Type**, and **Automated by**. `GAP` means the test suite was grepped and no exact assertion was found. A non-GAP mapping names the exact test file and test title verified against the condition. This applies the ISTQB CTFL guidance that expected results are test oracles: they must be specified in advance and be objectively checkable.

## Module index and routes covered

| Module | Atomic cases | GAP rows |
| --- | ---: | ---: |
| [Admin courses](cases/admin-courses.md) | 100 | 100 |
| [Admin users](cases/admin-users.md) | 82 | 82 |
| [Authentication](cases/authentication.md) | 25 | 25 |
| [Books](cases/books.md) | 60 | 60 |
| [Catalogue](cases/catalogue.md) | 73 | 73 |
| [Certificates](cases/certificates.md) | 21 | 21 |
| [Enrolment](cases/enrolment.md) | 35 | 33 |
| [Help](cases/help.md) | 10 | 10 |
| [Learner](cases/learner.md) | 20 | 20 |
| [Legacy](cases/legacy.md) | 8 | 8 |
| [Lesson packages](cases/lesson-packages.md) | 63 | 63 |
| [Media admin](cases/media-admin.md) | 108 | 108 |
| [Media](cases/media.md) | 41 | 41 |
| [Profile](cases/profile.md) | 52 | 52 |
| [Public](cases/public.md) | 122 | 122 |
| [Questionnaire](cases/questionnaire.md) | 51 | 51 |
| [Quizzes](cases/quizzes.md) | 269 | 266 |
| [Reports](cases/reports.md) | 73 | 73 |
| [Security](cases/security.md) | 5 | 5 |
| [Templates](cases/templates.md) | 27 | 27 |
| **Total** | **1245** | **1240** |

## Routes-covered table

| Coverage item | Count | Evidence |
| --- | ---: | --- |
| Atomic catalogue cases | 1245 | Every retained row has a handler/spec-backed, verifiable expected result. |
| Outstanding automation gaps | 1240 | Rows whose mapping is exactly `GAP`. |

## Automation verification

`rg` was used against `src/**/*.test.{js,jsx,ts,tsx}` before assigning each non-GAP mapping. Every non-`GAP` mapping was rechecked against its named test file and title; `GAP` remains deliberate, not inferred coverage. See [coverage-gaps.md](coverage-gaps.md) for the implementation queue.

