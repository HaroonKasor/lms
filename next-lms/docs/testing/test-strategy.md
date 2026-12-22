# GoSkillUp functional test strategy

## Basis and conventions

Sources consulted before authoring: [ISO/IEC/IEEE 29119-3:2021](https://www.iso.org/standard/79429.html) (test-documentation templates), [IEEE 829-1998](https://people.eecs.ku.edu/~hossein/Teaching/Stds/829-1998.pdf) (case identifier, inputs, outputs, environment, procedure, dependencies), and the [ISTQB CTFL v4.0.1 syllabus](https://istqb-main-web-prod.s3.amazonaws.com/media/documents/ISTQB_CTFL_Syllabus_v4.0.1.pdf) (equivalence partitions, boundary values, decision tables, and state transitions). LMS-specific flows are derived from the repository specifications, seed, routes, pages, and current automation, not assumed product behaviour.

Each catalogue row is a reusable IEEE-style test case: its ID/title identify the item; Role and Preconditions describe environment/dependencies; Steps and Test data are procedure/input; Expected result is output. `Automated by` is evidence, not an execution result. Cases use equivalence partitions and boundary values for fields/ranges, decision tables for combinations (role, visibility, approval, eligibility), and state transitions for enrolment, attempts, certificates, imports, media, and account lifecycle.

## Test levels

| Level | Purpose | Primary evidence | Gate |
| --- | --- | --- | --- |
| Unit / route Jest | Validators, pure logic, component behaviour, route contracts, access and error cases | `**/*.test.js`, `*.test.jsx` | All tests pass in isolation and suite |
| API end-to-end | HTTP, database, mail/seed fixtures, concurrency, headers, permissions | `e2e/qa-phase0`, `e2e/qa-round2`, `e2e/qa-round3`, `scripts/smoke-api.mjs` | All applicable scripts pass against an isolated seeded environment |
| Playwright UI end-to-end | User-visible journeys, navigation, focus/errors, responsive layout | New Phase 7 specs described in `e2e-plan.md` | Run every P1 journey at 1440 px and 390 px |

## Roles and data

| Role | Meaning |
| --- | --- |
| Anonymous | No session |
| Learner | Active, verified learner with approved enrolment where required |
| Pending learner | Active learner whose approval-controlled enrolment is `pending` |
| Instructor owner | Instructor who created/owns the relevant course, media course, bank, or package |
| Other instructor | Instructor who does not own the target; used for IDOR/tenant checks |
| Admin | Privileged organization administrator |

Use the local `demo-*` seed only as stable read fixtures. Mutation and race cases create uniquely named `qa-*` users, courses, uploads, imports, and messages; clean them through normal product lifecycle where the script supports it. Never use production identities or copy credentials/tokens into test output.

## Entry and exit criteria

Entry: a deployable build; migrations applied; `demo-*` seed; isolated mail/storage; the target API/page available; role fixtures created; no known environment outage; and the test case’s prerequisite states set up. A test cannot begin if its prerequisite IDs or state are guessed.
Exit: every P1/P2 case has a recorded pass or an accepted defect; all unit/route Jest, applicable API QA scripts, smoke checks, and new Playwright P1 journeys pass; every API route is traceable; no open P1 or P2 defect; P3 exceptions are recorded with owner acceptance; security checklist cases pass; and the regression run is repeatable from the seed.

## Defect severity

| Severity | Definition | Release effect |
| --- | --- | --- |
| P1 / Critical | Security/privacy breach, unauthorized write/read, data loss/corruption, authentication failure, certificate integrity failure, or primary learning flow unavailable | Block release |
| P2 / Major | Important workflow wrong or unavailable with a reasonable workaround; incorrect business state/report | Fix before planned release unless owner explicitly accepts |
| P3 / Minor | Cosmetic, copy, layout, or low-impact edge case with a safe workaround | Track and schedule |

## Security completion checklist

The master catalogue includes test cases for: authentication; authorization and IDOR; input validation; SQL/XSS/CSV-formula injection; DoS and rate limits; secrets in responses/logs; SSRF/network isolation; error handling; audit entries; and dependency/configuration headers and cookies. Security cases use harmless inert payloads and test-only targets.
