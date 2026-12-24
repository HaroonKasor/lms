# Local demo seed

`node scripts/seed-demo.mjs` creates idempotent, local-only demo data in the MySQL database configured by `DATABASE_URL` in `.env.local`. It refuses `NODE_ENV=production` and any database host other than `127.0.0.1` or `localhost`.

These accounts are for a local development database. Set DEMO_PASSWORD in the operator environment before seeding. Do not use them in any deployed environment. The seed reads `DEMO_PASSWORD` from the environment and bypasses the register/reset policy: the seed writes the hash directly, and every re-run resets the hash of every `demo-*` account.

| Account | Username | Password |
| --- | --- | --- |
| Admin | `demo-admin` | `DEMO_PASSWORD` |
| Instructor | `demo-instructor` | `DEMO_PASSWORD` |
| Learner | `demo-learner` | `DEMO_PASSWORD` |
| Second learner | `demo-learner-2` | `DEMO_PASSWORD` |
| Review learner | `demo-reviewer` | `DEMO_PASSWORD` |

QA and smoke scripts read their required credentials from the environment. Use the
current seeded password for `DEMO_PASSWORD`. Set distinct, policy-compliant values
for `QA_PASSWORD`, `QA_CHANGED_PASSWORD`, `QA_SECOND_PASSWORD`, and
`QA_OTHER_PASSWORD` wherever the script header requires them. Set
`QA_WRONG_PASSWORD` to a value that differs from the account passwords being tested.


The script reports the generated course IDs after each run. Use those IDs in `/courses/<id>` when checking Figma B1.3 states:

| Course code | Figma state | Signed-in user |
| --- | --- | --- |
| `DEMO-GS-OPEN` | Open, not enrolled | Any demo learner (or anonymous) |
| `DEMO-PDPA-APPROVAL` | Approval required / pending request | `demo-learner` |
| `DEMO-SAFETY-FULL` | Round full | `demo-learner` |
| `DEMO-EXCEL-CLOSED` | Enrolment closed | Any demo learner |
| `DEMO-EXCEL-LEARNING` | Enrolled and in progress | `demo-learner` |
| `DEMO-SHEETS-FUTURE` | Learning has not opened | Any demo learner |
| `DEMO-EXCEL-EXPIRED` | Learning window expired | `demo-learner` |
| `DEMO-PDPA-COMPLETE` | Completed with certificate and reviews | `demo-learner` |
| `DEMO-MEDIA-PRESENT` | Media player, watched media and Thai transcript | `demo-learner` |
| `DEMO-MEDIA-PRESENT` | Player refused: request still pending (`403 FORBIDDEN`) | `demo-reviewer` |
| `DEMO-MEDIA-PRESENT` | Player refused: learning not open yet (`403 LEARN_WINDOW_NOT_STARTED`) | `demo-reviewer-2` |
| `DEMO-MEDIA-PRESENT` | Player refused: learning window over (`403 LEARN_WINDOW_EXPIRED`) | `demo-reviewer-3` |

The YouTube section assets carry `durationSec: 1344` (the video's real length), which the legacy section beacon (`POST /api/learning/sections/:id/progress`) credits watch time against.

It also creates Thai categories, valid sections with YouTube-backed lessons, course rounds, an instructor profile, notifications in read and unread states, three public reviews, a quiz with passed/failed/exhausted attempts, a four-course learning path with certificate data, and the existing office-skills assessment. The script uses fixed course/round codes and upserts so it can safely be run repeatedly against the local database.

## Local email verification

Start the optional local mail catcher with `docker compose --profile dev up -d mailpit` from the repository root. Set `SMTP_HOST=127.0.0.1`, `SMTP_PORT=1025`, `SMTP_SECURE=false`, and a local `SMTP_FROM` in your local environment. Mailpit has no SMTP authentication and its inbox is at <http://localhost:8025>. It is in the `dev` compose profile, so normal production compose behaviour is unchanged.

The seed marks demo accounts as email-verified. Register a new account to test the verification flow; use Mailpit to open the emailed link. The help-centre seed creates 5 Thai learner categories, 20 articles, and sample contact messages, including a PDPA request example.
