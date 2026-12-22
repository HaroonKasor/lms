# Atomic catalogue quality-pass report

Source inputs: route handlers in `src/app/api/**`, proxy rules in `src/proxy.js`, endpoint contracts in `docs/specs/*.md`, and local fixtures in `docs/DEV-SEED.md`.

Expected results follow the [ISTQB CTFL 4.0.1 syllabus](https://istqb-main-web-prod.s3.amazonaws.com/media/documents/ISTQB_CTFL_Syllabus_v4.0.1.pdf): each is an objectively checkable test oracle, with an HTTP status, error code/envelope where applicable, and an observable response or durable effect.

| Module | Removed | Added | Rewritten |
| --- | ---: | ---: | ---: |
| Admin courses | 28 | 0 | 100 |
| Admin users | 21 | 2 | 80 |
| Authentication | 10 | 4 | 21 |
| Books | 20 | 0 | 60 |
| Catalogue | 13 | 3 | 71 |
| Certificates | 1 | 0 | 21 |
| Enrolment | 7 | 1 | 34 |
| Help | 0 | 0 | 10 |
| Learner | 1 | 0 | 20 |
| Legacy | 3 | 0 | 8 |
| Lesson packages | 22 | 0 | 63 |
| Media admin | 30 | 0 | 108 |
| Media | 17 | 2 | 39 |
| Profile | 13 | 9 | 43 |
| Public | 11 | 2 | 120 |
| Questionnaire | 14 | 0 | 51 |
| Quizzes | 62 | 1 | 268 |
| Reports | 8 | 0 | 73 |
| Security | 0 | 0 | 5 |
| Templates | 7 | 0 | 27 |
| **Total** | **288** | **24** | **1222** |

Automated-by verification: existing non-`GAP` mappings were retained only as evidence references; the named source test files are present. The regenerated coverage queue counts only exact `GAP` cells.
