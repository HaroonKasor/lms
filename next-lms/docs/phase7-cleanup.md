# Phase 7: legacy cleanup inventory

Status: **read-only inventory, 2026-11-14.** Nothing was deleted or changed; the PM and owner decide per row.

- **Risk:** L = no runtime path uses it; M = reachable or used, but replaced; H = still on a live path, or data/legal impact.
- **Owner decision:** **Y** = needs the owner (product, content or legal); **N** = PM/engineering call.

## 0. How this was checked

1. **Import graph (knip-style reachability, no new dependency).** Knip "finds unused dependencies, exports and files" starting from "entry points based on the actual frameworks" (https://knip.dev). I did the same with my own throwaway Node script (scratchpad, not committed):
   - **Entries:** every Next.js file-routing entry under `src/app` (`page`, `layout`, `route`, `loading`, `error`, `not-found`, `template`, `default`; Next.js project structure, https://nextjs.org/docs/app/getting-started/project-structure), `src/proxy.js`, and `scripts/*` as CLI entries.
   - **Edges:** static `import`/`export … from`, `import()`, `require()` and `jest.mock()` with `@/…` or relative specifiers, resolved like Next/jest (`.js .jsx .mjs .cjs .ts .tsx`, `index.*`).
   - **Result:** 1,223 source files and 21 scripts; 367 route entries; **17 non-test files reachable from no entry** (§1).
2. **Name grep:** every candidate was also grepped by file name to catch string or dynamic references. Comments are noted as such.
3. **Routes:** inbound links are grepped from `src/components`, `src/app`, `src/lib`, `e2e` and `scripts` for each path. Next.js routing counts as usage.
4. **Exports:** a scan for named exports that no other file mentions.
5. **Data:** read-only `SELECT COUNT(*)` on the local dev database. Orphan files come from the existing dry-run scripts (`cleanup-phase6-files.mjs`, `cleanup-cover-orphans.mjs`).
6. **Dependencies (depcheck-style):** each `package.json` entry is compared with the import graph, config files and npm scripts. Licences are read from every installed `node_modules/**/package.json` (843 packages).

## 1. Unused files (nothing imports or routes to them)

| File | Lines | Evidence | Risk | Action | Owner |
|---|---|---|---|---|---|
| `src/components/pages/LandingPage.jsx` | 527 | Not imported. `src/app/page.js` uses `@/components/landing/LandingPage`. It holds 8 **Unsplash** image URLs, the only ones in `src/`. | L | Delete. This also removes an image-licence question for resale. | N |
| `src/components/layout/CookieConsentBanner.jsx` | 328 | Mentioned only in comments (`app/layout.js`, `shells/CookieConsent.jsx`, `cookieConsentStore.js`). `cookieConsentStore` keeps the same storage version, so existing consents stay valid. | L | Delete | N |
| `src/components/courses/UserCoursesView.jsx` | 812 | No importer (the old "my courses"); `/my-courses` replaced it. | L | Delete | N |
| `src/app/admin-dashboard/report/audit-log/screen.js` | 264 | In a routed folder, but not a routing file and not imported. The page renders `components/admin/reports/AuditLog`. | L | Delete | N |
| `src/app/admin-dashboard/report/cookie-consent/screen.js` | 327 | Same pattern (replaced by `ConsentLog`). | L | Delete | N |
| `src/app/admin-dashboard/report/lrs-viewer/screen.js` | 373 | Same pattern (replaced by `LrsReport`). | L | Delete | N |
| `src/components/admin/features/group/GroupFormScreen.jsx` | 180 | No importer (old group form on the old admin primitives). | L | Delete. The RBAC matrix will be new FE work from Figma. | N |
| `src/services/admin/{user,group,category}Service.js` + `src/mappers/admin/{user,group,category}Mapper.js` | 55+83+37+106+53+28 | The services import the mappers; nothing imports the services (old client service layer). | L | Delete the folders | N |
| `src/lib/admin/group/role-categories.js` | 58 | No importer | L | Delete | N |
| `src/components/instructor/Skeletons.jsx` | 24 | No importer | L | Delete | N |
| `src/lib/admin/flash.js` | 23 | No importer | L | Delete | N |
| `src/lib/users/errors.js` | 13 | No importer | L | Delete | N |
| `scripts/tmp-e2e-instructor-role.cjs` | — | A temporary e2e script, not wired to any npm script | L | Delete | N |

**Known candidates that turned out not to be dead:**

- **`src/components/ui/HomeFloatingChatbot.jsx` is LIVE:** `/help`, `/help/[category]`, `HomeCoursesView` (`/home-courses`), `ProductsPage` (`/products`). It goes only when those pages go (§2).
- **`src/app/dev/**` (4 pages: `certificate-3d`, `shells`, `shells/[shell]`, `ui`)** is routed but answers `notFound()` when `NODE_ENV === 'production'`. Risk L. Keep it as a developer showcase, or delete before handover. A buyer may not want dev routes in the code. **Owner Y** (part of the resale package).
- **`src/app/admin-dashboard/learn/course/legacy`** is routed with no inbound link and **no page guard**; the proxy admits instructors through the `learn/course` prefix. It is the only caller of the old shell besides chat-kb and content (§2). Risk L/M. Remove it, or 308 → `/admin-dashboard/learn/course`. N.

## 2. Legacy routes still reachable but superseded

| Route | Size | Who links to it | Replacement | Proposed action | Risk | Owner |
|---|---|---|---|---|---|---|
| **`/courses/[id]/learn`** (legacy client player) | 7,863-line `page.js`, plus `components/learning/*` (≈916), `lib/xapi.js` (254), old `Navbar` (1,071) | `course-detail/state.js`, `my-courses/rows.js`, `notes/NotesView.jsx`, `player/CompletionView.jsx`, `courses/[id]/complete`, `courses/[id]/play` (non-media redirect), `api/enroll/qr` | **None yet for section-based (non-media) courses.** `/courses/[id]/play` handles media courses only. It still serves video/YouTube (≈72 video refs), TinCan/xAPI iframes (83/25), quiz sections (39) and the section beacon (`/api/learning/sections/:id/progress`). Packages and books are reached through the player companions. | **Keep.** Build a section player in `components/player` (Figma), then **308 → `/courses/[id]/play`** and delete. Biggest single cleanup win. | H | Y (needs design) |
| **`/courses/[id]/report`** | 234 lines, English, old `Header` | `course-detail/EnrolCard.jsx`, `my-courses/rows.js` (`resultsHref`), `pages/MyLearning.jsx` | No per-course results page in Figma yet; `/training-results` covers all courses | Keep until designed, then 308 to the new page, or to `/training-results?course=:id` | M | Y |
| `/my-learning` | 8 + `MyLearning.jsx` 1,329 | Old `Navbar`, `IdleSessionGuard`, the legacy player, `/courses/[id]/report`, `UserCoursesView`, `api/enrollments` (redirect target) | `/my-courses` + `/dashboard` | **308 → `/my-courses`** once the legacy player and report stop linking to it; then delete `MyLearning.jsx` | M | N |
| `/learner-dashboard` | 11 + 35 | `IdleSessionGuard`, the proxy protected list | `/dashboard` | 308 → `/dashboard` | L | N |
| `/home-courses` | 5 + `HomeCoursesView` 369 | **`PublicFooter`** (live footer), old `Header`, `/features`, `/testimonials`, the old LandingPage | Public catalogue `/courses` | Repoint the footer link, then 308 → `/courses` | M | N |
| `/products`, `/features`, `/pricing`, `/roadmap`, `/testimonials` | 147 / 115 / 162 / 104 / 134 | `/products` ← old `Header`, `lib/chat-teaser.js`; `/pricing` ← old `Navbar`; the rest have **no links** | None (old marketing pages, no Figma) | Remove, or 308 → `/`. This is marketing content. | L | **Y** |
| `/lrs/l/section` | 20 (+ `loading.js`) | No links | — | Remove | L | N |
| TinCan / xAPI (parked): `/launch` (251), `/content/[...slug]`, `/admin-dashboard/content`, `/api/content/{upload,resolve}`, `/api/xapi/statements`, `src/lib/tincan/*` (852 in total), `scripts/migrate-tincan-storage.mjs` | — | `/launch` ← `admin-dashboard/content`, the proxy. The legacy player uses xAPI for TinCan sections. | Behind `TINCAN_ENABLED`. The key exists in `.env.local`; I did not read its value. The proxy answers 404 when it is off. | Keep parked while any course uses TinCan sections; otherwise remove with the legacy player | M | **Y** (is TinCan in the product?) |
| Old admin shell: `components/layout/AdminLmsDashboard.jsx` (835) + `admin/layout/AdminShell.jsx` + `admin/ui/AdminPrimitives.jsx` (380) | — | Kept alive only by `admin-dashboard/report/chat-kb/page.js` (**live**), `admin-dashboard/content` (TinCan) and `learn/course/legacy` | The new admin shell | Redesign chat-kb in the new shell (Figma), drop `learn/course/legacy`, then delete the shell | M | Y (chat-kb design) |
| `/api/reports/{attempt-report, certificate-report, examination-score, learner-status}` | — | **No caller.** The UI calls `/api/admin/reports/[name]` (`components/admin/reports/api.js`) | `/api/admin/reports/[name]` (+ export) | Remove. Regenerate the RBAC golden on purpose (§6). | L | N |
| `/api/groups/roles` | — | No caller (the old group form's role options) | `/api/admin/rbac/modules` | Remove | L | N |
| `/api/me/assessment-results` | — | No caller found | — | Confirm with the skills-assessment owner, then remove | L | N |
| `/api/auth/seed` | — | No caller. It returns 404 unless `ALLOW_AUTH_SEED=true` + `x-seed-token` | `scripts/seed-demo.mjs` | Remove before handover (a seed endpoint in shipped code) | L | N |
| *Not legacy:* `/api/cron/*` (external scheduler), `/api/me/upcoming`, `/api/admin/rbac/modules` (new, FE pending) | | | | Keep | | |

### `__map__` storage leftovers

**Rows** (`learning_assets` with `storage_path LIKE '__map__/%'`):

| Prefix | Rows |
|---|---|
| `user-groups` | 43 |
| `admin-group` | 3 |
| `course-auto-approve` | 1 |
| `course-settings` | 1 |
| `section-settings` | 1 |

**Code:**

- `user-group-membership-db.js` still **dual-writes** the `user-groups` map on every membership change.
- `GROUPS_SOURCE=map` switches reads back to it (rollback only; the default is `tables`).
- `compat-db.js` still **reads** the course auto-approve, settings and section maps. `findSectionEnrollment` uses `getCourseCompatMaps`, so this is a **live read**.

**Scripts:** `migrate-groups-to-tables.mjs`, `rollback-groups-to-map.mjs` and `backfill-course-design-gaps.mjs` are one-off.

**Action:**

1. Move the three course/section map values into columns (backfill, dry run first).
2. Drop the dual-write, `GROUPS_SOURCE` and the two group scripts.
3. Delete the rows.

**Risk:** M (live read path). **Owner:** N.

## 3. Dead code inside live files

| Item | Evidence | Risk | Action | Owner |
|---|---|---|---|---|
| `GROUPS_SOURCE` flag + `writeMap` dual-write | Default `tables`; not set in `.env.example` or `.env.local`; `map` exists only for rollback | L | Remove after one stable release on tables (see `__map__` above) | N |
| `TINCAN_ENABLED` / `NEXT_PUBLIC_TINCAN_ENABLED` | Off by default (proxy 404 in the golden matrix); 6 + 1 files | M | Keep or remove with the TinCan decision (§2) | Y |
| Chat multi-provider code (`api/chat/route.js`, 1,054 lines; `chat-media.js`, `course-finder.js`) | OpenRouter, Groq and Gemini branches. None of `OPENROUTER_API_KEY`, `GROQ_API_KEY` or `GEMINI_API_KEY` is set in `.env.example` or `.env.local` (key names checked, values not read), so the providers are off locally | M | The owner picks one provider; remove the others' branches | **Y** |
| npm scripts pointing at **missing files** | `test:security` → `scripts/security-check.cjs`, `test:load` → `scripts/load-test.cjs`, `migrate:json-db` → `scripts/migrate-json-to-mysql.cjs` | L | Remove the three script entries | N |
| One-off scripts | `purge-leftover-qa-users.mjs` (2 named users), `backfill-course-design-gaps.mjs`, `migrate-tincan-storage.mjs`, the group migrate/rollback | L | Delete after their one-off use (or move to `scripts/archive/`) | N |
| Named exports no other file references | **231** (top files: `question-bank/service.js` 11, `catalog/query.js` 7, `learning/section-progress.js` 5). Almost all are constants or helpers used inside their own module, so the `export` is just unneeded. The only large dead bodies are the whole files in §1. | L | Ignore; optionally tidy while editing those files | N |
| `RBAC_SHADOW`, `MAINTENANCE_MODE` | Intentional switches (off by default) | — | Keep | — |

## 4. Data leftovers (local dev database, read-only counts)

| Data | Count | Notes |
|---|---|---|
| `qa-*` users | **426** (407 live, 19 trashed, 0 purged) | All QA rounds |
| smoke / timing users (`smoke-*`, `r5t*`, `r5probe*`) | **98** (52 live) | `smoke-verify-*` registrations are never trashed by the smoke script (now Codex's file) |
| `demo-*` users | 13 | **Never touch** |
| QA courses (`course_code LIKE 'QA-%'`) | **58** (ids 305–393; none in 46–54) | |
| QA rounds | 71 | |
| Enrolments in QA courses | 80 | |
| Sections in QA courses | 42 | Sections have no DELETE API |
| Certificates from QA enrolments | 1 | Cascades with the enrolment |
| QA books | 51 (44 live) | Some are bound (`BOOK_IN_USE`) |
| QA / FE-test lesson packages (`QA*`, `fu *`) | 27 (24 live) | Published or bound ones are refused (`PACKAGE_PUBLISHED`, `PACKAGE_IN_USE`) |
| QA quizzes | 12 | |
| QA questionnaires | 21 (4 live) | Plus **12 responses**. FK RESTRICT on `questionnaire_responses.course_id` blocks course delete (`COURSE_HAS_RESPONSES`) |
| QA media items / media courses | 13 / 7 | |
| QA question banks | 4 | |
| QA `learning_assets` rows | 3 | |
| Orphan files in the book store | **8 files, 8.6 MB** | `cleanup-phase6-files.mjs` dry run, entries older than 1 h |
| Orphan course covers | **9** | `cleanup-cover-orphans.mjs` dry run |

**What QA could not delete through the API:**

- courses and rounds with non-cancelled enrolments (`COURSE_HAS_ENROLMENTS` / `ROUND_HAS_ENROLMENTS`);
- courses with questionnaire answers (`COURSE_HAS_RESPONSES`, FK RESTRICT);
- bound books (`BOOK_IN_USE`) and bound or published packages (`PACKAGE_IN_USE` / `PACKAGE_PUBLISHED`);
- sections (no DELETE endpoint);
- users only reach the trash; a purge needs `purge-now` or the 30-day purge cron.

**Proposed SAFE script: `scripts/cleanup-qa-data.mjs`** (not written; for the PM's go-ahead):

1. **Dry run by default.** `--apply` writes. It prints per-table counts before and after, and the ids it would touch.
2. **Local only.** Refuse `NODE_ENV=production` and any database host other than `localhost`/`127.0.0.1`, like `seed-demo.mjs`.
3. **Explicit allowlist, never patterns alone:**
   - users `username LIKE 'qa-%' OR 'smoke-%'` and `NOT LIKE 'demo-%'`;
   - courses `course_code LIKE 'QA-%'`, `id NOT BETWEEN 46 AND 54`, `id <> 252` (the seeded exam course);
   - books, packages, quizzes, questionnaires, media and banks only when their title starts with `QA` **and** they are not referenced by a protected course or seed (the seed-books titles `บทเรียนเริ่มต้น` and `คู่มือเริ่มต้น…` are excluded by name).
4. **Order, per course in one transaction:**
   1. questionnaire responses (RESTRICT) of that course;
   2. enrolments (cascade: progress, attempts, certificates);
   3. the course (cascade: sections, rounds, packages, bindings).

   Then the QA books, packages, quizzes, questionnaires and media rows; then files via `cleanup-phase6-files.mjs --apply` and `cleanup-cover-orphans.mjs --apply`.
5. **Users:** through the admin API (`DELETE /api/users`, then `POST /api/admin/users/:id/purge-now`), so the audit and the RBAC membership guard apply. No direct SQL on users.
6. **Idempotent,** with an `--only=users|courses|content|files` switch. It writes its own audit summary.

**Risk:** H (deletes data); the dry run and allowlist mitigate it. **Owner:** N for local; **Y** before running against any shared or staging database.

## 5. Dependencies

### Unused or misplaced

| Package | Section | Evidence | Action | Risk |
|---|---|---|---|---|
| `mysql2` | dependencies | No importer in `src/`, `scripts/` or `e2e/`; the app uses `mariadb` via `@prisma/adapter-mariadb` | Remove | L |
| `autocannon` | devDependencies | No importer; its only user would be `test:load`, whose file is missing | Remove (with the `test:load` entry) | L |
| `jest-config` | devDependencies | Not imported or referenced; `jest` brings its own | Remove | L |
| `prisma` (CLI) | **dependencies** | Needed for `generate`/`migrate` only; it pulls in `@prisma/studio-core` → `elkjs` (EPL-2.0) | Move to devDependencies if the Docker build installs dev deps for `prisma generate` | L |
| `@prisma/client` | dependencies | No direct import, but the generated client (`src/generated/prisma-v2`, 88 files) uses it | Keep | — |
| `babel-plugin-react-compiler` | devDependencies | `next.config.ts` `reactCompiler: true` | Keep | — |

Every other dependency is imported by live code. For example:

- `three` + `@react-three/fiber` → `Certificate3D` on the landing page;
- `pdfjs-dist` → the book reader;
- `playwright-core` → the certificate PDF renderer;
- `adm-zip` → TinCan zip validation (goes if TinCan goes).

### Licences, for resale of the source (owner Y)

**All 843 installed packages:**

| Licence | Count |
|---|---|
| MIT | 701 |
| ISC | 67 |
| Apache-2.0 | 54 |
| BSD-3/2 | 37 |
| BlueOak | 6 |
| others | small counts, below |

**Notable ones:**

| Package | Licence | Where | Meaning for resale |
|---|---|---|---|
| `mariadb` 3.5.4 | **LGPL-2.1-or-later** | **Runtime** (Prisma adapter + scripts) | Commercial use is allowed. Ship its licence text, keep it a separate, replaceable npm module (it is), and publish any changes you make to it (none) |
| `sharp` binaries (`@img/sharp-*`, libvips) | Apache-2.0 + **LGPL-3.0** | Runtime, via `next` image optimisation | Same LGPL conditions; unmodified npm binaries |
| `lightningcss` | MPL-2.0 | Build (Tailwind) | File-level copyleft only if modified; not shipped as source |
| `axe-core` | MPL-2.0 | Dev (eslint jsx-a11y) | Dev only |
| `elkjs` | EPL-2.0 | Dev tooling via `prisma` → Prisma Studio | None if `prisma` moves to devDependencies |
| `caniuse-lite` | CC-BY-4.0 | Build | Attribution in notices |
| `argparse` | Python-2.0 | Dev | Permissive |

**Gaps:**

- `package.json` has **no `license` field** (`"private": true`), and there is **no `LICENSE` file**. The owner must choose a licence or EULA for the sale.
- Generate a `THIRD_PARTY_NOTICES` file from `node_modules` at release (licence texts for LGPL, MPL, EPL and CC-BY).

**Fonts and images:**

- `src/app/fonts/thsarabunnew*.ttf` (TH Sarabun New): **verify its licence** before resale.
- Anuphan and Geist Mono come through `next/font/google` (OFL).
- The only Unsplash images are in the dead `components/pages/LandingPage.jsx` (§1).

## 6. Notes for whoever does the cleanup

- **Removing any API route or admin page changes the RBAC golden baselines** (`src/lib/rbac/__fixtures__/golden.json`, `pages-golden.json`). Regenerate them on purpose (`UPDATE_RBAC_GOLDEN=1`), and remove the matching catalogue entries in `src/lib/rbac/routes.js` / `pages.js`. The inventory tests fail otherwise, by design.
- **Redirects:** use 308 (permanent, method-preserving) in `next.config` `redirects()` for page routes; remove API routes outright (no redirect).
- **Suggested order:**
  1. §1 dead files and §5 unused packages: no runtime change.
  2. The API routes with no caller.
  3. The `__map__` backfill.
  4. The page redirects once the links are repointed.
  5. After the section player and report designs exist: the legacy player, report, TinCan and the old shell.

| # | Owner decisions needed |
|---|---|
| 1 | Marketing pages (`/products`, `/features`, `/pricing`, `/roadmap`, `/testimonials`): remove or redirect? |
| 2 | Is TinCan/xAPI part of the product? (Decides `/launch`, `/content`, `lib/tincan`, `adm-zip` and part of the legacy player.) |
| 3 | Which chat AI provider stays (OpenRouter, Groq or Gemini)? |
| 4 | Designs for the section player, the per-course results page and the chat-KB admin page (prerequisites for the largest deletions). |
| 5 | Ship or drop `/dev/**`; the licence/EULA for the sale; the TH Sarabun New font licence. |
| 6 | Run the QA data cleanup against any shared database. |
