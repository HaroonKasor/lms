# Spec: skills assessment (แบบทดสอบวัดระดับ), backend

The landing page offers "ทำแบบทดสอบ 5 นาที". A visitor answers about 10 questions, sees a level for each skill area, and gets a recommended learning path plus 3 courses. **Anyone can take the assessment and see the result. Saving the result requires login** (owner decision). Figma: page "1 · ผู้เรียน", section หน้าที่เชื่อมจากหน้าแรก, rows `446:14094` (intro, question, result, leave confirm, save-needs-login).

## Models (additive)
- **`Assessment`:** id, slug (unique), title, description, status `DRAFT|PUBLISHED|ARCHIVED`, estimatedMinutes, createdBy, timestamps.
- **`AssessmentSkill`:** id, assessmentId, name (1–60), sortOrder.
- **`AssessmentQuestion`:**
  - id, assessmentId, skillId
  - text (1–500)
  - type `SINGLE_CHOICE`. Leave room for more types later; do not build them now.
  - sortOrder, isActive
- **`AssessmentOption`:** id, questionId, text (1–200), points (INT 0–3), sortOrder.
- **`AssessmentLevelRule`:** id, assessmentId, skillId, level (`beginner|intermediate|advanced`, reusing the `courses_level` values), minPercent (0–100). The level is the highest rule whose minPercent ≤ the skill score %.
- **`AssessmentRecommendation`:**
  - id, assessmentId, skillId, level
  - learningPathId (nullable)
  - courseIds (JSON int array, max 3)
  - priority
- **`AssessmentResult`:**
  - id, assessmentId, userId
  - answers (JSON `[{questionId, optionId}]`)
  - skillScores (JSON `[{skillId, percent, level}]`)
  - recommendedPathId (nullable), recommendedCourseIds (JSON)
  - createdAt
  - Keep every result; the latest one counts.

## Scoring (server side only)
- **Never trust the client.** The question endpoint never sends `points`. Scoring always re-reads the options from the DB.
- **Per skill:** percent = sum(points of the chosen options) ÷ sum(max points per question) × 100, rounded. Skipped questions score 0 but count in the maximum.
- **Recommendation:** pick the skill with the LOWEST percent; tie-break by skill sortOrder. Use its rule-derived level and that `(skill, level)` recommendation. If none is found, fall back to the published paths with level `beginner`.
- **Validation:** the submission must reference only active questions and options of THIS assessment, with at most one answer per question. Return 400 `INVALID_ANSWERS` otherwise.

## API
**Public**
- `GET /api/assessments/[slug]`: the published assessment with its skills and active questions in order, and options without points. Otherwise 404.
- `POST /api/assessments/[slug]/score` with `{answers}`. It returns `{skillScores, recommendation: {path, courses}}` and does NOT save anything.
  - Rate-limit it per IP using the repo's existing rate limiter, e.g. 20 per 10 minutes.
  - Recommended courses must be published and public. Return the path and course summary fields that the result screen needs.

**Requires a session**
- `POST /api/assessments/[slug]/results` with `{answers}`: re-score and save. Returns the saved result. Logged out gets 401, so the UI shows the "save needs login" state.
- `GET /api/me/assessment-results`: the current user's results, newest first, at most 20.

**Admin**
- **Assessments, skills, questions, options, level rules and recommendations:** CRUD and reorder, plus `publish` and `archive`.
- **Publish validation:**
  - every skill has at least 3 active questions
  - every question has 2–6 options, with at least one at the maximum points
  - every skill has level rules covering 0% (a rule with minPercent 0)
  - every `(skill, level)` has a recommendation or relies on the fallback; report which pairs fall back as warnings
- **Editing a published assessment:** allowed. Existing results keep their stored scores.
- **Results report:** `GET /api/admin/assessments/[id]/results`, paginated, with level distribution per skill. Never expose answers together with user emails in bulk exports.

## Seed
A seed script, idempotent and dry-run by default with `--apply`, creates one example assessment "วัดระดับทักษะสำนักงาน":
- 3 skills: Excel, เอกสารและอีเมล, ความปลอดภัยข้อมูล
- 4 questions each, in Thai
- level rules at 0 / 40 / 75
- recommendations pointing to existing paths or courses when found by title, otherwise empty

## Tests (Jest)
- scoring math, including skipped answers and rounding
- level rule selection
- lowest-skill recommendation and the tie-break
- the fallback
- `INVALID_ANSWERS`: a foreign option, an inactive question, a duplicate answer
- points are never present in the public GET
- `score` saves nothing
- `results` requires a session and re-scores (client-sent scores are ignored)
- publish validation messages
- rate limit on `score`
