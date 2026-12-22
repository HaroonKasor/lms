# Phase 4 question bank

Contract-first spec for the GoSkillUp question bank, the exam builder (draw
rules), the learner attempt flow and item analysis. Errors use the coded form
of `api-errors.md` with Thai messages. Every query uses Prisma `select`
allowlists. Migration: `20261114020000_question_bank` (additive).

## 1. Study notes (clean room)

The owner allowed studying an existing question-bank product for behaviour
only. Nothing was copied: no code, text, data, names or assets. What such a
bank needs to do, in our own words:

- **Question types:** single-answer choice, true/false, fill-in-the-blank,
  matching, and open (essay) questions. Questions can carry a second-language
  text, rich text with images, and feedback shown after answering.
- **Structure:** questions live in categories, with an optional sub-topic
  under a category, and can be tagged with a learning outcome.
- **Difficulty:** easy, medium or hard. It starts from an author default and is
  later re-derived from real results (the share of learners who answered
  correctly).
- **Paper generation:** an author asks for N questions per category (optionally
  narrowed by sub-topic, type or outcome) with an easy/medium/hard percentage
  split.
  - The generator fills each difficulty, then tops up from any difficulty when
    stock is short. If there still aren't enough questions, it refuses with how
    many it found.
  - "Must include" questions go in first.
  - It prefers the least-used questions.
  - Questions marked as near-duplicates of each other never appear together.
  - Generation is idempotent per request key.
  - The result is a fixed, numbered paper with an answer order. It can be
    renamed, archived, exported to a spreadsheet, or printed to PDF.
- **Delivery:** a session copies the paper's questions (text and answer order)
  when it starts. It can shuffle questions and answers.
  - The session carries the duration, a warning time, the attempt number, the
    pass percentage, grade bands, and whether answers and feedback are shown
    afterwards.
  - Answers autosave until expiry. Submit is idempotent.
  - Choice questions are graded all-or-nothing: the set of picked options must
    equal the correct set.
  - The result (score, pass, grade band) is pushed back to the LMS.
- **Import:** spreadsheet or document upload, one category and one type per
  file, with a template per format. Validation fails the whole file on any
  error, and the upload is idempotent.
- **Editing:** questions can be activated, archived or bulk-archived. A
  question in use stays readable for the papers that already hold it. Usage
  counts are kept.
- **Permissions:** function permissions per user (generate, history,
  add/edit, import, print, outcomes, manage), plus a category allowlist per
  user. Admin actions are audit-logged.
- **Reports:** a summary of the bank and an audit report.

## 2. What we deliberately do differently

- **Draw per attempt.** Each attempt draws from rules (bank/category ×
  difficulty × count, plus fixed questions), not from one pre-generated paper.
  Each learner gets a different but equivalent set, and the attempt snapshot
  gives the same immutability a fixed paper gives. If an author wants one
  paper for everyone, they list the questions as fixed questions.
- **Uniform random draw, no least-used preference.** Preferring least-used
  questions makes the next draw predictable and gets weaker as stock grows.
  `usageCount` is still recorded for reporting.
- **Difficulty is explicit (easy / medium / hard).** Item analysis reports the
  measured correct rate next to it; authors change the label, nothing rewrites
  it silently.
- **Exclusion groups instead of pairwise "near" links.** A free-text
  `exclusionGroup`: at most one question per group per attempt. This is easier
  to author and to import.
- **Tags instead of a separate outcome table** this phase (free-text tags,
  ≤ 20 per question).
- **No essay type yet.** Every supported type is auto-graded. Manual grading
  needs a grader workflow and is out of scope. Legacy `short_answer`
  questions become `fill_blank`; legacy `essay` questions are skipped by the
  attempt flow.
- **CSV only, several types per file, with a dry-run report** (reusing the
  user-import CSV parser), instead of Word/Excel parsing. Export is the same
  CSV, so files round-trip.
- **Thai only** this round (no second-language stem).
- **Ownership instead of per-function permissions:** admins manage every bank;
  instructors manage only the banks they created and draw only from those.
- **Answer keys are a separate column** (`answer_key`). Learner selects never
  include it, and learners only see it after submit, and only when the quiz's
  `reviewMode` is `answers`.

## 3. Data model

| Model (table) | Purpose |
| --- | --- |
| `QuestionBank` (`question_banks`) | title, description, `status` active/archived, `createdById` (owner), org |
| `QuestionBankCategory` (`question_bank_categories`) | flat categories per bank, unique name per bank, `sortOrder` |
| `BankQuestion` (`bank_questions`) | `type`, `difficulty`, `stem`, `mediaUrl?`, `options`, `answerKey`, `explanation?`, `points`, `tags`, `exclusionGroup?`, `status`, `version`, `usageCount` |
| `QuizDrawRule` (`quiz_draw_rules`) | `quizId`, `bankId`, `categoryId?`, `difficulty?`, `count`, `orderNo` |
| `QuizFixedQuestion` (`quiz_fixed_questions`) | `quizId`, `bankQuestionId`, `orderNo` |
| `QuizAttemptQuestion` (`quiz_attempt_questions`) | per-attempt snapshot: `seq`, source ids, `questionVersion`, `type`, `stem`, `options` (presented order), `answerKey`, `explanation`, `points`, `response`, `isCorrect`, `pointsAwarded` |
| `Quiz` (+columns) | `shuffleQuestions`, `shuffleOptions`, `reviewMode` none/score/answers |
| `QuizAttempt` (+column) | `expiresAt` (server clock) |

### Question types and payloads

Option ids are short strings that stay stable across edits. Presentation
order is shuffled, ids are not.

| `type` | `options` | `answerKey` | learner `response` |
| --- | --- | --- | --- |
| `single_choice` | `[{id,text}]` 2–8 | `{"correct":["b"]}` (exactly 1) | `{"optionId":"b"}` |
| `multiple_choice` | `[{id,text}]` 2–8 | `{"correct":["a","c"]}` (≥ 1) | `{"optionIds":["a","c"]}` |
| `true_false` | none (ids `true`/`false`, shown as ถูก/ผิด) | `{"correct":["true"]}` | `{"optionId":"true"}` |
| `fill_blank` | none | `{"accepted":["VLOOKUP","vlookup()"]}` 1–10 | `{"text":"vlookup"}` |
| `matching` | `{"left":[{id,text}], "right":[{id,text}]}` 2–8 left, right ≥ left (extra right items are distractors) | `{"pairs":{"l1":"r2",…}}` (every left once, right ids unique) | `{"pairs":{"l1":"r2",…}}` |

Grading is per question and all-or-nothing:
- choice and true/false: the picked set equals the correct set;
- fill-blank: the trimmed answer, with spaces collapsed, NFC-normalised and
  case-insensitive, equals one accepted answer;
- matching: every pair is right. Each attempt's snapshot gives the right-hand
  items opaque random ids (`m` + 12 hex) and rewrites its key to them, so the
  learner payload cannot be read as `lN`→`rN` (security review M3). Learners
  answer with those ids; attempts snapshotted earlier keep their original ids.

The score is `earned points / total points × 100`, rounded to 2 decimals.
`passed` means `score ≥ passingScore`.

Limits:
- stem 1–4000 characters;
- option text 1–500;
- explanation ≤ 4000;
- points 0.5–100 (2 decimals);
- tags ≤ 20, each 1–40;
- `exclusionGroup` ≤ 64 of `A–Z a–z 0–9 _ -`;
- `mediaUrl` must be a site path starting `/` (no external URLs).

### Versioning and editing questions in use

- Any content change to `type`, `stem`, `mediaUrl`, `options`, `answerKey`,
  `explanation` or `points` increments `version`.
- Attempts keep their own snapshot, so edits never change a running or finished
  attempt.
- `DELETE` archives the question (`status: archived`). Archived questions are
  never drawn and cannot be fixed questions. Snapshots keep their text.
- A question used as a fixed question cannot be archived:
  `409 QUESTION_IN_USE`.

## 4. Exam builder

A quiz becomes bank-backed when it has at least one draw rule or fixed
question. Legacy quizzes (their own `QuizQuestion` rows) keep working
unchanged.

Draw, per attempt:
1. Take the fixed questions, in `orderNo` order.
2. Then each rule in `orderNo` order. Candidates are the active questions of
   the rule's bank (active banks only), in its category and difficulty when
   given.
3. Exclude questions already picked, and questions whose `exclusionGroup` is
   already used.
4. Shuffle with the attempt's RNG and take `count`. When a rule cannot be
   filled, the start fails with `409 INSUFFICIENT_QUESTIONS` (nothing is
   written).
5. When `shuffleQuestions` is on, the final list is shuffled. When
   `shuffleOptions` is on, choice options are shuffled. Matching right-hand
   items are always shuffled, so the pairing isn't given away.

Saving rules re-checks every rule against current stock (rules overlapping
the same pool are counted together) and refuses with `400
INSUFFICIENT_QUESTIONS` (field `rules`). Totals: at most 200 questions per
quiz, 20 rules and 100 fixed questions. Rules and fixed questions are locked
once the quiz has an attempt (`409 QUIZ_RULES_LOCKED`), like the EXAM
`examSetId` lock.

### EXAM courses

- An EXAM course's round `examConfig.examSetId` points at a `Quiz` id. A
  bank-backed quiz is a valid exam set, so `validateExamSetReferences` is
  unchanged.
- When the learner's enrolment round has `examConfig.examSetId` equal to the
  quiz, these override the quiz settings for that attempt:
  - `timeLimitMin` → time limit;
  - `passMark` → pass score;
  - `attempts` → maximum attempts;
  - `shuffleQuestions` → shuffle questions;
  - `shuffleAnswers` → shuffle options;
  - `showAnswers: true` → `reviewMode: answers`.
- `examCategoryKey` stays a free label. Admins can set it to the bank title
  for reporting; it isn't enforced.
- Existing `EXAM_*` codes are unchanged.

### Migration path for existing quizzes

There is nothing to convert. Legacy quizzes keep their `QuizQuestion` rows,
and the legacy `POST /api/quizzes {quizId, answers}` still grades them. The new
attempt flow also serves legacy quizzes: their rows are snapshotted as
`single_choice`, `multiple_choice` or `true_false` (option ids `"0"`, `"1"`, …),
`short_answer` becomes `fill_blank`, and `essay` is skipped. So the 3c UI can
use one flow for both kinds. To move a legacy quiz into a bank, export its
questions with the bank CSV template and import them.

## 5. Admin API (`/api/admin/question-bank/**`)

**Who:** admin or instructor (`proxy.js` allows instructors on this prefix).
Instructors see and change only the banks they created, and use only those
banks in their own courses' quizzes. Another owner's bank or question answers
404, so ids can't be probed. Every mutation writes an admin audit row (entity
`QUESTION_BANK`, `QUESTION_BANK_CATEGORY`, `BANK_QUESTION` or `QUIZ`). Writes
are rate-limited to 120 per user per 10 minutes (`RATE_LIMITED`).

### Banks

| Method and path | Body / query | Result |
| --- | --- | --- |
| `GET /banks` | `?status=active\|archived\|all&q&page&pageSize` (default active, page 1, size 20; literal title search) | `{items:[{id,title,description,status,ownerId,questionCount,categoryCount,updatedAt}],page,pageSize,total}` |
| `POST /banks` | `{title 1–200, description? ≤ 2000}` | `201 {bank}` |
| `GET /banks/:bankId` | | `{bank, categories:[{id,name,sortOrder,questionCount,byDifficulty:{easy,medium,hard}}]}` |
| `PATCH /banks/:bankId` | `{title?, description?, status?}` | `{bank}`; archiving a bank used by a draw rule → `409 BANK_IN_USE` |
| `DELETE /banks/:bankId` | | archives (same rule) → `{bank}` |

### Categories

| Method and path | Body | Result |
| --- | --- | --- |
| `POST /banks/:bankId/categories` | `{name 1–120, sortOrder? 0–9999}` | `201 {category}`; duplicate name → `409 CATEGORY_EXISTS` |
| `PATCH /banks/:bankId/categories/:categoryId` | `{name?, sortOrder?}` | `{category}` |
| `DELETE /banks/:bankId/categories/:categoryId` | | `{ok:true}`; with questions or draw rules → `409 CATEGORY_NOT_EMPTY` |

### Questions

| Method and path | Body / query | Result |
| --- | --- | --- |
| `GET /banks/:bankId/questions` | `?categoryId&type&difficulty&status&tag&q&page&pageSize` (pageSize ≤ 100) | `{items:[{id,categoryId,type,difficulty,stem(≤ 200),points,tags,status,version,usageCount,updatedAt}], page, pageSize, total}` (no answer keys in the list) |
| `POST /banks/:bankId/questions` | `{categoryId, type, difficulty?, stem, mediaUrl?, options?, answerKey, explanation?, points?, tags?, exclusionGroup?}` | `201 {question}` (full, with `answerKey`) |
| `GET /questions/:questionId` | | `{question, stats:{attempts, correctRate}}` |
| `PATCH /questions/:questionId` | any writable field, plus `status` | `{question}`; content changes bump `version`; `categoryId` must be in the same bank |
| `DELETE /questions/:questionId` | | archives → `{question}`; used as a fixed question → `409 QUESTION_IN_USE` |

Validation codes (all `400`, with `field`): `INVALID_TITLE`,
`INVALID_DESCRIPTION`, `INVALID_STATUS`, `INVALID_NAME`, `INVALID_SORT_ORDER`,
`INVALID_CATEGORY`, `INVALID_TYPE`, `INVALID_DIFFICULTY`, `INVALID_STEM`,
`INVALID_MEDIA_URL`, `INVALID_OPTIONS`, `INVALID_ANSWER_KEY`,
`INVALID_EXPLANATION`, `INVALID_POINTS`, `INVALID_TAGS`,
`INVALID_EXCLUSION_GROUP`, `INVALID_ID`, `INVALID_JSON`. Not found:
`BANK_NOT_FOUND`, `CATEGORY_NOT_FOUND`, `QUESTION_NOT_FOUND`,
`QUIZ_NOT_FOUND` (404).

### Import and export (CSV)

- `GET /banks/:bankId/import/template` returns a CSV with a header and one
  example row per type.
- `POST /banks/:bankId/import?dryRun=1` takes `multipart/form-data` with one
  `file` (`.csv`, UTF-8, ≤ 1 MiB, ≤ 1000 rows).
  - **Dry run** returns `200 {dryRun:true, totals:{rows,valid,errors,newCategories}, rows:[{line,status:"READY"|"ERROR",type,category,stem,messages:[{code,message,field?}]}], newCategories:[…]}`.
  - **Without `dryRun`**, the same validation runs. Any error gives `422 IMPORT_HAS_ERRORS` with the report, and nothing is written (all-or-nothing). Otherwise every row is created in one transaction: `200 {dryRun:false, imported:N, newCategories:[…]}`.
  - Unknown categories are created (listed in `newCategories`).
  - Errors: `FILE_TOO_LARGE` 413, `TOO_MANY_ROWS`, `INVALID_FILE`, `INVALID_ENCODING`, `MISSING_COLUMNS`, `EMPTY_FILE`, plus per-row codes from the question validator.
  - Formula-looking cells are accepted as text and exported with a `'` prefix.
  - Rate limit: 20 per user per 10 minutes.
- `GET /banks/:bankId/export` returns all active questions as the same CSV, so
  export → import round-trips.

CSV columns (header case-insensitive):
`category, type, difficulty, stem, option_a … option_h, answer, explanation, points, tags, exclusion_group`.
- `type`: `single_choice | multiple_choice | true_false | fill_blank | matching`.
- `answer` by type:
  - single choice: a letter (`B`);
  - multiple choice: letters joined with `|` (`A|C`);
  - true/false: `true`/`false` or `ถูก`/`ผิด`;
  - fill blank: accepted answers joined with `|`;
  - matching: empty.
- Matching options are written `left => right`. An option with an empty left
  side (`=> right`) is a distractor.
- `tags` are joined with `|`.

### Quizzes (exam builder)

| Method and path | Body | Result |
| --- | --- | --- |
| `POST /quizzes` | `{courseId, title, passingScore 0–100, timeLimitMin? 1–1440, maxAttempts? 1–100, status? draft\|published, shuffleQuestions?, shuffleOptions?, reviewMode?, fixedQuestionIds?, rules?}` | `201 {quiz}`; course must be manageable (`COURSE_FORBIDDEN`) and have a section (`SECTION_REQUIRED`) |
| `GET /quizzes/:quizId` | | `{quiz:{…settings, fixedQuestionIds, fixedQuestions:[{id,stem,type,difficulty}], rules:[{bankId,categoryId,difficulty,count,available}], questionCount, locked}}` (staff only; never answer keys) |
| `PATCH /quizzes/:quizId` | `{title?,passingScore?,timeLimitMin?,maxAttempts?,status?}` | `{quiz}`; same scalar validation as create |
| `DELETE /quizzes/:quizId` | | archives only with no attempts; otherwise `409 QUIZ_IN_USE` |
| `PUT /quizzes/:quizId/rules` | `{fixedQuestionIds, rules:[{bankId, categoryId?, difficulty?, count 1–200}], shuffleQuestions?, shuffleOptions?, reviewMode?}` | `{quiz}`; `409 QUIZ_RULES_LOCKED`, `400 INSUFFICIENT_QUESTIONS`, `400 INVALID_RULES` |
| `GET /quizzes/:quizId/analysis` | | item analysis (below) |
| `GET /banks/:bankId/analysis` | | the same, over every quiz that drew from the bank |

`GET /exam-sets?page&pageSize` returns `{items,page,pageSize,total}` and includes draft sets with no draw/fixed rules yet.

### Item analysis

Computed over submitted attempts only:

```json
{"attempts":42,"items":[{"bankQuestionId":7,"stem":"…","type":"single_choice","difficulty":"easy",
  "responses":40,"correctRate":0.85,"discrimination":0.31,"lowSample":false}]}
```

- `correctRate` is the share of attempts that got the question right.
- `discrimination` = correct rate in the top 27 % of attempts by score − correct
  rate in the bottom 27 %. It is `null` with fewer than 10 attempts.
- `lowSample` is true under 30 responses.
- Legacy questions (no bank id) are reported by snapshot stem with
  `bankQuestionId: null`.

## 6. Learner API (extends `/api/quizzes`)

`GET /api/quizzes?id=` is unchanged for legacy quizzes, which also get
`source: "legacy"`. For bank-backed quizzes it returns the summary with
`source: "bank"`, `questionCount`, `questions: []` (questions only come
through an attempt), `shuffleQuestions`, `shuffleOptions` and `reviewMode`. The
legacy `POST /api/quizzes {quizId, answers}` on a bank-backed quiz answers
`409 ATTEMPT_FLOW_REQUIRED`.

| Method and path | Body | Result |
| --- | --- | --- |
| `POST /api/quizzes/:quizId/attempts` | none | starts an attempt, or resumes the caller's open, unexpired one: `201`/`200 {attempt}` |
| `GET /api/quizzes/attempts/:attemptId` | | `{attempt}`; an expired, unsubmitted attempt is finalised first |
| `PUT /api/quizzes/attempts/:attemptId/answers` | `{answers:[{questionId, response}]}` (≤ 200) | autosave → `{saved:N, attempt:{…}}` |
| `POST /api/quizzes/attempts/:attemptId/submit` | `{answers?}` (same shape, saved first) | grades once (idempotent) → `{attempt}` with the result |

`attempt` while in progress:

```json
{"id":91,"quizId":12,"status":"in_progress","attemptNo":1,"startedAt":"…","expiresAt":"…","timeLimitMin":30,
 "questionCount":20,"questions":[{"id":501,"seq":1,"type":"single_choice","stem":"…","mediaUrl":null,"points":1,
   "options":[{"id":"c","text":"…"},{"id":"a","text":"…"}],"response":{"optionId":"a"}}]}
```

- Matching questions carry `matching:{left:[…], right:[…]}` instead of `options`.
- `true_false` options are `[{id:"true",text:"ถูก"},{id:"false",text:"ผิด"}]`.
- `fill_blank` has no options.
- No `answerKey`, `correct` or `explanation` appears before submit.

After submit, `status` is `"submitted"` and the attempt adds `result:{score, passed, correct, total, pointsEarned, pointsTotal, timedOut, attemptsUsed, attemptsLeft, certificate}`. Per question, it adds `isCorrect` when `reviewMode` is `score` or `answers`, and `correctAnswer` + `explanation` when `reviewMode` is `answers`.

**Rules:**
- The caller needs an active enrolment (`enrolled`, `in_progress` or
  `completed`) in the quiz's course: `403 ENROLLMENT_REQUIRED`. Staff can't
  start attempts.
- Draft and archived quizzes: `404 QUIZ_NOT_FOUND`.
- A quiz with no questions: `400 EMPTY_QUIZ`.
- Starting when attempts are used up: `409 ATTEMPTS_EXHAUSTED`.
- Draw shortfall: `409 INSUFFICIENT_QUESTIONS`.
- Saving after `expiresAt` + 30 s grace: `409 ATTEMPT_EXPIRED`. A late submit
  grades what was saved and sets `timedOut: true`.
- Saving or submitting a submitted attempt: `409 ATTEMPT_SUBMITTED` (submit
  itself just returns the stored result).
- Someone else's attempt: `404 ATTEMPT_NOT_FOUND`.
- Unknown question ids or a malformed `response`: `400 INVALID_ANSWERS`.
- Starts are rate-limited to 30 per user per 10 minutes.
- Passing runs the same completion side effects as the legacy submit: the
  enrolment is completed, path certificates, the course certificate in auto
  mode, and notifications.

### Additions 2026-11-14 (3c follow-up)

- `GET /api/quizzes?id=` (learner) now returns the **effective** limits for this learner (an EXAM round `examConfig` overrides the quiz): `passingScore`, `timeLimit`, `maxAttempts`, `reviewMode`, plus `attemptsUsed`, `attemptsLeft` (null = unlimited) and `openAttempt: {id, expiresAt} | null` (an unsubmitted attempt-flow attempt still inside its deadline + grace), so the UI can offer "ทำต่อ" without starting one.
- Legacy quizzes with letter option ids (`[{id:'a', text}]`) grade correctly in both flows: option ids are kept as stored (index ids `"0"…` only for plain-string choices) and the answer key may name an option id or an index (`normalizeLegacyChoices` in `src/lib/design-gaps/quiz.js`). The legacy `POST` accepts an index, an option id, or a list of either for `multiple_choice`.
- The legacy `POST /api/quizzes` ignores any client `startedAt` (server clock); it cannot enforce a time limit, the attempt flow can. It also applies the EXAM round's attempt limit and pass mark.
- Every completion path that issues a course certificate (enrollments PATCH, legacy quiz submit, attempt flow, xAPI) goes through the questionnaire gate (`issueLegacyAutoCertificate` / `requestCourseCertificate`, both via `isHeldForQuestionnaire`). A held certificate is reported as `certificate.status: "QUESTIONNAIRE_REQUIRED"` and no "certificate issued" notification is sent; answering the questionnaire releases it.
