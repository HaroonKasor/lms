# Phase 7 Playwright UI end-to-end plan

## Shared execution rules

Run each journey at desktop `1440x900` and mobile `390x844`. Seed an isolated `demo-*` fixture; create each mutating actor as `qa-ui-<run>-*`. Assertions must include visible Thai/English error text, URL/state, and one API-visible durable outcome. Prefer stable `data-testid`; where absent, use accessible role/name temporarily and add the test id before automating.

## Learner: register to verified certificate

| Stage | Flow and assertion | Required selector / test id |
| --- | --- | --- |
| Register | `/register`: create `qa-ui-*`; success says verification is required, no account data leaks | `register-email`, `register-password`, `register-submit`, `auth-success` |
| Verify/login | follow test-mail link, then `/login`; verified learner reaches dashboard | `verify-status`, `login-email`, `login-password`, `login-submit`, `user-menu` |
| Enrol | catalogue → course detail → active auto-approved round; status becomes enrolled | `catalog-search`, `course-card-{id}`, `round-select-{id}`, `enrol-submit`, `enrol-status` |
| Learn | `/courses/:id/learn`/`play`; complete eligible content without client-side spoofing | `learning-section-{id}`, `player-ready`, `media-progress`, `mark-complete` |
| Quiz | start, answer, autosave, submit once; score/result shown, answer keys hidden before submit | `quiz-start`, `quiz-question-{id}`, `quiz-answer-{id}`, `quiz-save`, `quiz-submit`, `quiz-result` |
| Questionnaire | required response blocks certificate until valid submit | `questionnaire-question-{id}`, `questionnaire-submit`, `questionnaire-success` |
| Certificate | certificate list, PDF/download state, and public verify page show issued record | `certificate-card-{code}`, `certificate-download`, `verify-code`, `verify-submit`, `verify-result` |

At 390 px additionally assert the menu opens, the enrol/submit CTAs remain reachable without horizontal scrolling, quiz controls retain labels, and PDF/verify feedback is readable. At 1440 px assert sidebar/table alignment and full course metadata.

## Instructor: course to approved learner report

| Stage | Flow and assertion | Required selector / test id |
| --- | --- | --- |
| Create course | Instructor owner creates a valid draft then complete course; invalid publishing choices show field errors | `course-create`, `course-type`, `course-code`, `course-title-th`, `course-save-draft`, `course-save`, `field-error-{field}` |
| Create round | Adds active/public round, bounded registration/learning dates and approval setting | `round-create`, `round-code`, `round-approval`, `round-registration-start`, `round-submit` |
| Approve | Pending learner appears; owner approves; learner state changes and email/toast confirmation is shown | `round-learners`, `learner-row-{id}`, `enrollment-approve-{id}`, `enrollment-status-{id}` |
| Report | Owner opens only own course/round report and exports allowed view | `report-filter-course`, `report-filter-round`, `report-table`, `report-export-csv` |

At 390 px assert wizard/round fields do not clip and row actions are reachable; at 1440 px assert filters, paging, and export action. A second instructor must be unable to navigate or mutate the owner’s target in both viewports.

## Admin: users, import, groups, reports, export

| Stage | Flow and assertion | Required selector / test id |
| --- | --- | --- |
| Users | Find/create/edit a throwaway user; validation and audit-safe outcome shown | `admin-users-search`, `user-create`, `user-save`, `user-row-{id}` |
| Import | Download template; upload preview; show row errors; confirm once | `user-import-template`, `user-import-file`, `import-preview`, `import-row-{row}`, `import-confirm` |
| Groups | Create group, assign role/member, edit and verify membership | `group-create`, `group-name`, `group-members`, `group-save`, `group-row-{id}` |
| Reports/export | Filter report, paginate, export formula-safe CSV, view audit/consent | `admin-report-nav-{name}`, `report-filter`, `report-table`, `report-export-csv`, `audit-table`, `consent-table` |

At both widths assert admin navigation remains keyboard accessible and destructive controls require confirmation. Do not automate with production or `demo-*` accounts that cannot be safely changed.
