# Inventory used for parity analysis

## Company product

### Back-office sidebar: observed order

The inspected navigation source is `D:/product/lms/product_frontend_gitlab/components/admin/layout/AdminShell.jsx`. The following describes the displayed order in our own terms; two configured entries are currently hidden.

1. Operational home, then visual-banner administration.
2. People management: groups, then people.
3. Standalone content library.
4. Social/content management: content taxonomy, uploaded content, transcript operations, content collections.
5. Learning management: course taxonomy, courses, assessment-bank handoff, questionnaires, certificate templates, individual enrolment, batch enrolment, learner status, external-training records, manual assessment marking.
6. Course-approval work.
7. Competency: taxonomy and competency-item administration.
8. Career-path management.
9. Training-need management: needs, department mapping and summary.
10. Development-plan summary, then manager management.
11. Follow-up builder and follow-up approvals.
12. Gamification: leaderboard, point settings/adjustments, badges, reward inventory/taxonomy/report.
13. Communication: broadcast email and forum.
14. Reports: learner status, assessment score, attempts, learning aggregate, learning record, activity, completion, certificates, learner statistics, questionnaire, assessment-bank results, request tracking, follow-up reporting, statement viewer, audit log.
15. Hidden configuration: publication/article administration and a connection overview.

The shell derives visibility per leaf route, removes a parent with no available leaves, keeps the longest matching leaf active, and uses the same tree as a mobile drawer. The learning/report areas expose sub-groups on smaller screens without changing the desktop sequence.

### Learner-facing inventory

Product learner routes in `app/(app)/app/**` provide: a dashboard; my-learning collection; course catalogue/detail and learning player variants; section assessment and result/report journeys; questionnaires; profile/history; notifications/announcements; course request, training need, external training and follow-up flows; forums; social learning; career/development plans; leaderboard/rewards; team/supervisor views; and public-facing instructor/course/event content. Some flows have approval variants for managers/approvers.

Public routes also include catalogue/detail, instructor directory/detail, authentication/recovery, marketing information, events, blog/article, products, checkout and contact experiences. Commercial/public branches are catalogued as product-only where GoSkillUp does not have an equivalent.

### Instructor/staff inventory

The product uses route-level permission checks instead of a single staff role. Staff features include course/curriculum administration, the assessment-bank workspace, manual grading, learner/enrolment management, media/transcripts, template administration, reports, forums, communication and the additional people/development/gamification workflows above. The assessment-bank separately assigns a staff member capability codes and category restrictions. The source does not establish the complete LRS permission matrix or all instructor-vs-administrator distinctions, because many LMS handlers are proxies.

### Backend/service inventory

- LMS frontend API routes under `app/api/**` generally proxy enrolments, courses, groups, reports, certificate and player operations to an LRS.
- The available assessment-bank backend at `D:/product/testbank/product_testbank_backend/src/main/java/**` establishes its own question forms, generation validation, idempotency, archives, audit records, user capabilities and category grants.
- Specialist development/career/competency services are present beneath `D:/product/lms/` and are referenced through frontend routes. They were skimmed only to establish that these are product modules; their full rules were not inferred.

## GoSkillUp

### Admin navigation and pages

`next-lms/src/components/shells/adminNav.js` currently orders the back office as: dashboard; people/groups; media; courses; learner management; reports; AI/chat; e-publications; system. It gives administrators and instructors coarse visibility variants.

Page/API inventory under `next-lms/src/app/**` is grouped below rather than repeating each dynamic route:

- Public/auth: landing, catalogue/detail, paths, skills assessment, instructors, search, help, legal/support, contact, registration/sign-in/recovery/verification and certificate verification.
- Learner: dashboard, my learning/courses, course learn/play/quiz/questionnaire/complete/report/reviews, certificates, notes, notifications, profile/security/data, results and QR confirmation.
- Course administration: categories, courses, authoring/builder, rounds, enrolment, batch enrolment, learner status, questionnaire library/results, certificate templates/requests and question-bank/bank-backed quizzes.
- Media: categories, library items, media courses, stream/progress/player and transcript queue/retry.
- Reports/system: dashboard, learner/exam/attempt/certificate and AI reports, audit/cookie/LRS viewer, connection, contact-message administration and health/cron handlers.
- Extended modules: books/e-publications, content upload/resolve, course reviews, paths, assessments, chat, newsletter and xAPI.

### Contracts and plan inspected

The comparison also used every current Markdown spec in `next-lms/docs/specs/`: API errors; course authoring; media; question bank; reports; learner/player/questionnaire/account/reviews/notes/public contracts; user import; books and lesson packages; skills assessment; and design-gap notes. The implementation sequencing and owner decisions came from `.omc/plans/autopilot-impl.md`.

Notable GoSkillUp rules documented there include explicit authoring rounds, controlled user closure/trash/purge lifecycle, certificate verification, questionnaire-to-certificate gate, protected media progress, question-bank attempt snapshots, CSV result reporting, and proxy access matrix testing.

## Research boundary

No environment file was opened. The excluded API file was not opened. This inventory uses source behavior as the primary evidence and does not reproduce source, UI copy, assets or customer/company data.

