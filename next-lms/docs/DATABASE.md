# Database baseline

The Prisma schema is maintained at `prisma/schema.prisma`; generated client output remains at `src/generated/prisma-v2`.

## Existing production database

Do not run `migrate reset` against an existing environment. First take and verify a database backup.
Deploy the application version containing the schema and the `0_init` migration, then record the
already-existing schema as applied:

```sh
npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema prisma/schema.prisma --exit-code
npx prisma migrate resolve --schema prisma/schema.prisma --applied 0_init
```

This command does not execute the baseline SQL. It tells Prisma that the existing production schema is
the baseline. Apply only subsequent migrations with the normal production migration workflow.

## New database

Use the normal Prisma migration deployment workflow. `npm run prisma:generate` regenerates the
checked-in client. `npm run db:baseline` prints the required production-baseline command as a
deliberate reminder; it does not connect to a database.

## Foundation changes

- Course-authoring migration: apply `20261103100000_course_authoring` after the skills-assessment migration. It adds nullable authoring policy columns to courses and rounds, copied round learning dates on enrolments, and the certificate approval-request table. It has no drops, destructive alters, or enum rewrites.
- The migration was generated offline with `npx prisma migrate diff --from-schema prisma/schema.pre-course-authoring.prisma --to-schema prisma/schema.prisma --script`. The snapshot is the immediately preceding schema and is retained only for that offline diff.
- `ROUND_QR_TTL_HOURS` sets the signed round enrolment-link lifetime. It defaults to 168 hours, is clamped to 1–8760 hours, and changing it affects only newly generated links.
- Decisions: authoring status, visibility, approval, and certificate policy are nullable for legacy-course compatibility. New authored courses require explicit choices except step-one drafts, which are always inactive and hidden. Rounds inherit a missing policy from their course. Enrolment checks are ordered so learners get the first actionable failure; approval copies the round learning dates to the enrolment, preventing later round edits from changing approved learners. Certificate decisions are round-governed; EXAM courses never create a certificate request or certificate. Rich text is sanitised on the server with pinned `sanitize-html` before persistence.
- Skills-assessment migration: apply `20261102140000_skills_assessment` after the design-gaps migration.
  It adds assessments, skills, questions, options, level rules, recommendations, and immutable learner
  result records. It was generated offline with `npx prisma migrate diff --from-schema
  prisma/schema.pre-skills-assessment.prisma --to-schema prisma/schema.prisma --script`; it only creates
  tables, indexes, and foreign keys, with no drops or destructive alterations.
- Seed the Thai example assessment with `node scripts/seed-skills-assessment.mjs`. This is dry-run by
  default and makes no database connection; use `node scripts/seed-skills-assessment.mjs --apply` only
  after a verified backup. Re-running `--apply` updates the same rows rather than creating duplicates.
- Decisions: public assessment scoring is always derived from DB option points; public payloads never
  contain points. Results are saved only for authenticated users, retain their original answers and scores,
  and the newest result is the current one. Missing skill-level recommendations use a published beginner
  learning path fallback. Course recommendations are filtered to published public courses at read time.
- Design-gap migration: apply `20261102130000_design_gaps` after the media migration. It adds nullable
  redesign content/profile/path fields, round registration/capacity fields, quiz-attempt timing/limits,
  explicit enrollment states, and nullable certificate-path linkage. The only `MODIFY` operations widen
  `certificates.enrollment_id` to nullable and append enum values; there are no drops or narrowing changes.
- The migration was generated offline with `npx prisma migrate diff --from-schema
  prisma/schema.pre-design-gaps.prisma --to-schema prisma/schema.prisma --script`, then checked in at
  `prisma/migrations/20261102130000_design_gaps/migration.sql`. The prior schema snapshot is used only
  as the offline diff source.
- Backfill legacy course descriptions from `__map__/course-settings/*` only after a verified backup:
  `node scripts/backfill-course-design-gaps.mjs` previews without connecting; append `--apply` to write
  only blank `courses.description` values. The script reads normal runtime DB configuration only when
  applying.
- Decisions: new course fields are nullable/defaulted to retain old-course compatibility; reads prefer
  `courses.description` and only use legacy map detail as a fallback. Round capacity reserves `enrolled`,
  `in_progress`, and `pending` states. Cancelling clears progress, quiz attempts, media progress, and
  xAPI registrations transactionally but intentionally retains issued certificates. Path certificates
  retain an enrollment anchor for learner ownership and the existing verification flow.
- Mailer dependency: Nodemailer is pinned to `10.3.1`; the SMTP/Resend wrapper API is unchanged and
  transport use is covered by a mocked-transport unit test.
- Media library migration: apply `20261102120000_media_library` after `0_init` with the normal production
  migration workflow. It adds media categories, items, transcripts, media courses/items/progress, and the
  nullable `courses.media_course_id` content binding; it contains no drops or destructive alterations.
- `MEDIA_STORAGE_DIR` controls private MP4 storage and defaults to `storage/media`; it is intentionally
  outside `public/` and must be writable by the app. `MEDIA_MAX_UPLOAD_MB` defaults to `1024` and caps
  streamed MP4 requests. `GEMINI_API_KEY` is read only by the server-side transcript adapter; never
  expose or log it.
- Decisions: MP4 uploads stream either `video/mp4` request bodies or the first `video/mp4` multipart file
  part, without buffering payload bytes; request headers currently carry title/category metadata. The
  existing course completion route owns certificate issuance, so media completion marks the bound
  enrollment complete and leaves certificate policy centralized there.
- Recovered the Prisma schema and added the offline MySQL `0_init` baseline migration.
- TinCan remains disabled by default. It can only be enabled when both `TINCAN_ENABLED=true` and
  `TINCAN_CONTENT_ORIGIN` are set; the server warns when the first is set without the second. The
  `NEXT_PUBLIC_*` menu flag is compiled at build time, so changing it requires a rebuild.
- Packages now live in server-only `storage/tincan` (or `TINCAN_STORAGE_DIR`), never `public/`, and
  `/content` authorizes and serves them with a restrictive sandbox and response headers. Run
  `node scripts/migrate-tincan-storage.mjs` to preview moving legacy `public/content/*`; use `--apply`
  only after backup verification.
- ZIP validation rejects unsafe names, encrypted or unsupported entries, bogus declared sizes, and
  oversized expansion. Extraction uses bounded raw DEFLATE and never saves an uploaded `package.zip`.
- Current same-origin delivery deliberately retains `sandbox` without `allow-same-origin`; therefore
  browser-side TinCan tracking will not work if enabled. Production enablement requires a separate
  cookie-less content origin, a narrowly scoped launch token, and a `postMessage` bridge that validates
  origin, token, content ID, learner identity, and message schema before the application records progress.
  That architecture is documented here but intentionally not implemented by this parked feature.
